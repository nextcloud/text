<!--
  - SPDX-FileCopyrightText: 2019 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<div
		id="editor-container"
		ref="el"
		data-text-el="editor-container"
		class="text-editor"
		tabindex="-1">
		<SkeletonLoading v-if="showLoadingSkeleton" />
		<CollisionResolveDialog
			v-if="isResolvingConflict"
			:otherVersion="otherVersion"
			:readerSource="indexedDbConflictContent ? 'local' : 'server'"
			@resolved="resolved()" />
		<EditorWrapper
			v-if="displayed"
			:isResolvingConflict="isResolvingConflict"
			:contentLoaded="contentLoaded"
			@readOnlyToggled="readOnlyToggled">
			<MainContainer v-if="contentLoaded">
				<!-- Readonly -->
				<template v-if="readOnly || (openReadOnlyEnabled && !editMode)">
					<slot name="readonlyBar">
						<ReadonlyBar
							:isHidden="hideMenu"
							:openReadOnly="openReadOnlyEnabled && !readOnly">
							<SessionStatus
								:document="document"
								:dirty="dirty"
								:syncError="syncError"
								:hasConnectionIssue="displayConnectionIssue" />
							<slot name="header" />
						</ReadonlyBar>
					</slot>
				</template>
				<!-- Rich Menu -->
				<template v-else>
					<MenuBar
						v-if="renderMenus"
						v-model:loaded="menubarLoaded"
						:isHidden="hideMenu"
						:openReadOnly="openReadOnlyEnabled">
						<SessionStatus
							:document="document"
							:dirty="dirty"
							:syncError="syncError"
							:hasConnectionIssue="displayConnectionIssue" />
						<slot name="header" />
					</MenuBar>
					<div v-else class="menubar-placeholder" />
				</template>
				<ContentContainer
					v-show="contentLoaded"
					ref="contentWrapper"
					:readOnly="!editMode" />
				<SuggestionsBar
					v-if="isRichEditor && contentLoaded && !isRichWorkspace" />
			</MainContainer>
			<Component
				:is="isRichEditor ? 'RichTextReader' : 'PlainTextReader'"
				v-if="isResolvingConflict"
				:content="otherVersion" />
		</EditorWrapper>
		<DocumentStatus
			:idle="idle"
			:lock="lock"
			:syncError="syncError"
			:hasConnectionIssue="displayConnectionIssue"
			:hasIndexedDbConflict="!!indexedDbConflictContent"
			@reconnect="reconnect" />
	</div>
</template>

<script>
import { getCurrentUser } from '@nextcloud/auth'
import { showWarning } from '@nextcloud/dialogs'
import { emit, subscribe, unsubscribe } from '@nextcloud/event-bus'
import { File } from '@nextcloud/files'
import { loadState } from '@nextcloud/initial-state'
import { generateRemoteUrl } from '@nextcloud/router'
import { Collaboration } from '@tiptap/extension-collaboration'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { useElementSize } from '@vueuse/core'
import { defineAsyncComponent, defineComponent, inject, provide, ref, shallowRef, watch } from 'vue'
import { Awareness } from 'y-protocols/awareness.js'
import { Doc, encodeStateVector, logUpdate } from 'yjs'
import CollisionResolveDialog from './CollisionResolveDialog.vue'
import ContentContainer from './Editor/ContentContainer.vue'
import DocumentStatus from './Editor/DocumentStatus.vue'
import EditorWrapper from './Editor/EditorWrapper.vue'
import MainContainer from './Editor/MainContainer.vue'
import SessionStatus from './Editor/SessionStatus.vue'
import MenuBar from './Menu/MenuBar.vue'
import ReadonlyBar from './Menu/ReadonlyBar.vue'
import SkeletonLoading from './SkeletonLoading.vue'
import SuggestionsBar from './SuggestionsBar.vue'
import { provideConnection } from '../composables/useConnection.ts'
import { useDelayedFlag } from '../composables/useDelayedFlag.ts'
import { provideEditor } from '../composables/useEditor.ts'
import { provideEditorFlags } from '../composables/useEditorFlags.ts'
import { provideEditorHeadings } from '../composables/useEditorHeadings.ts'
import { useEditorMethods } from '../composables/useEditorMethods.ts'
import { provideEditorWidth } from '../composables/useEditorWidth.ts'
import { provideFileProps } from '../composables/useFileProps.ts'
import { useIndexedDbProvider } from '../composables/useIndexedDbProvider.ts'
import { useOpenLinkHandler } from '../composables/useOpenLinkHandler.ts'
import { provideSaveService } from '../composables/useSaveService.ts'
import { provideSyncService } from '../composables/useSyncService.ts'
import { useSyntaxHighlighting } from '../composables/useSyntaxHighlighting.ts'
import Autofocus from '../extensions/Autofocus.ts'
import { CollaborationCaret } from '../extensions/index.js'
import { encodeArrayBuffer } from '../helpers/base64.ts'
import { exposeForDebugging, removeFromDebugging } from '../helpers/debug.ts'
import { logger } from '../helpers/logger.ts'
import { setInitialYjsState } from '../helpers/setInitialYjsState.ts'
import { SCHEMA_VERSION, SCHEMA_VERSION_MISMATCH } from '../schemaVersion.ts'
import { IDLE_TIMEOUT } from '../services/SyncService.ts'
import { fetchNode } from '../services/WebdavClient.ts'
import { ERROR_TYPE } from '../types/ErrorType.ts'
import {
	createPlainEditor,
	createRichEditor,
	serializePlainText,
} from './../EditorFactory.ts'
import { createMarkdownSerializer } from './../extensions/Markdown.js'
import markdownit from './../markdownit/index.ts'
import isMobile from './../mixins/isMobile.js'
import AttachmentResolver from './../services/AttachmentResolver.js'
import createSyncServiceProvider from './../services/SyncServiceProvider.js'
import {
	ATTACHMENT_RESOLVER,
	EDITOR_UPLOAD,
	HOOK_FILE_WRITTEN,
	HOOK_MENTION_SEARCH,
	IS_MOBILE,
} from './Editor.provider.ts'

export default defineComponent({
	name: 'CollaborativeEditor',
	components: {
		CollisionResolveDialog,
		SkeletonLoading,
		DocumentStatus,
		EditorWrapper,
		MainContainer,
		ReadonlyBar,
		ContentContainer,
		MenuBar,
		RichTextReader: defineAsyncComponent(() => import('./RichTextReader.vue')),
		PlainTextReader: defineAsyncComponent(() => import('./PlainTextReader.vue')),
		SessionStatus,
		SuggestionsBar,
	},

	mixins: [isMobile],

	provide() {
		const val = {}

		// providers aren't naturally reactive
		// using getters we can always provide the
		// actual values without being reactive
		Object.defineProperties(val, {
			[IS_MOBILE]: {
				get: () => this.isMobile,
			},
		})

		return val
	},

	inject: {
		isEmbedded: { default: false },
		fileWritten: { from: HOOK_FILE_WRITTEN, default: null },
	},

	props: {
		richWorkspace: {
			type: Boolean,
			default: false,
		},

		initialSession: {
			type: Object,
			default: null,
		},

		relativePath: {
			type: String,
			default: '',
		},

		context: {
			type: Object,
			required: true,
		},

		active: {
			type: Boolean,
			default: false,
		},

		autofocus: {
			type: Boolean,
			default: false,
		},

		shareToken: {
			type: String,
			default: null,
		},

		mime: {
			type: String,
			default: null,
		},

		hideMenu: {
			type: Boolean,
			default: false,
		},

		// used in useEditorFlags

		isDirectEditing: {
			type: Boolean,
			default: false,
		},

		noLazyImages: {
			type: Boolean,
			default: false,
		},
	},

	emits: [
		'blur',
		'create:content',
		'focus',
		'ready',
		'reload',
		'push:forbidden',
		'syncService:error',
		'syncService:idle',
		'syncService:save',
		'syncService:sync',
		'update:content',
		'update:loaded',
	],

	setup(props) {
		const el = ref(null)
		const { width } = useElementSize(el)
		watch(width, (value) => {
			const maxWidth = Math.floor(value) - 36
			el.value.style.setProperty('--widget-full-width', `${maxWidth}px`)
		})
		const ydoc = new Doc()
		const embeddingDrained = ref(false)
		const awareness = new Awareness(ydoc)
		const {
			clearIndexedDb,
			dirty,
			getBaseVersionEtag,
			setBaseVersionEtag,
			setDirty,
			whenSynced,
		} = useIndexedDbProvider(props, ydoc)

		const hasConnectionIssue = ref(false)
		const offlineReadonlyDelay = loadState(
			'text',
			'offline_readonly_delay',
			5 * 60,
		)
		const { delayed: displayConnectionIssue } = useDelayedFlag(
			hasConnectionIssue,
			offlineReadonlyDelay * 1000,
		)
		const { isPublic, isRichEditor, isRichWorkspace, hasTableOfContents }
			= provideEditorFlags(props)
		const { language, lowlightLoaded } = useSyntaxHighlighting(
			isRichEditor,
			props,
		)
		const { connection, openConnection, openData } = provideConnection(
			props,
			getBaseVersionEtag,
			setBaseVersionEtag,
		)
		const { syncService } = provideSyncService(connection, openConnection)
		const extensions = [
			Autofocus.configure({ context: props.context }),
			Collaboration.configure({ document: ydoc }),
			CollaborationCaret.configure({ provider: { awareness } }),
		]
		const mentionSearch = inject(HOOK_MENTION_SEARCH, undefined)
		const { openLinkHandler } = useOpenLinkHandler()
		const editor = isRichEditor
			? createRichEditor({
					connection,
					relativePath: props.relativePath,
					extensions,
					isEmbedded: props.isEmbedded,
					mentionSearch,
					openLink: openLinkHandler.openLink,
					noLazyImages: props.noLazyImages,
				})
			: createPlainEditor({ language, extensions })
		provideEditor(editor)

		const { applyEditorWidth } = provideEditorWidth(hasTableOfContents)
		applyEditorWidth()

		provideEditorHeadings(editor)

		const { setEditable: applyEditable, updateUser } = useEditorMethods(editor)
		const setEditable = (value) => applyEditable(value && !embeddingDrained.value)

		const serialize = isRichEditor
			? () => createMarkdownSerializer(editor.schema).serialize(editor.state.doc)
			: () => serializePlainText(editor.state.doc)

		const { document, saveService } = provideSaveService(
			connection,
			editor,
			syncService,
			serialize,
			ydoc,
			setDirty,
		)

		const syncProvider = shallowRef(null)

		const editorReady = new Promise((resolve) => {
			editor.on('create', () => resolve())
		})

		provideFileProps(props)

		const attachmentResolver = shallowRef(null)
		provide(ATTACHMENT_RESOLVER, attachmentResolver)
		provide(EDITOR_UPLOAD, true)

		return {
			attachmentResolver,
			awareness,
			clearIndexedDb,
			connection,
			openData,
			dirty,
			document,
			editor,
			editorReady,
			embeddingDrained,
			el,
			getBaseVersionEtag,
			hasConnectionIssue,
			isPublic,
			isRichEditor,
			isRichWorkspace,
			language,
			lowlightLoaded,
			displayConnectionIssue,
			saveService,
			serialize,
			setEditable,
			syncProvider,
			syncService,
			updateUser,
			whenSynced,
			width,
			ydoc,
		}
	},

	data() {
		return {
			IDLE_TIMEOUT,

			fileNode: null,
			fileDeletedCheck: null,

			idle: false,
			contentLoaded: false,
			syncError: null,
			readOnly: true,
			lock: null,
			openReadOnlyEnabled: OCA.Text.OpenReadOnlyEnabled,
			editMode: true,
			menubarLoaded: false,
			draggedOver: false,

			contentWrapper: null,
			indexedDbConflictContent: '',
		}
	},

	computed: {
		isResolvingConflict() {
			return this.hasSyncCollision && !this.readOnly
		},

		hasSyncCollision() {
			return (
				Boolean(this.indexedDbConflictContent)
				|| (this.syncError
					&& this.syncError.type === ERROR_TYPE.SAVE_COLLISION)
			)
		},

		otherVersion() {
			return this.indexedDbConflictContent || this.syncError.data.outsideChange
		},

		hasDocumentParameters() {
			return this.context || this.shareToken || this.initialSession
		},

		hasOutdatedDocument() {
			return (
				this.syncError
				&& this.syncError.type === ERROR_TYPE.LOAD_ERROR
				&& this.syncError.data.status === 412
			)
		},

		hasOutdatedSchema() {
			return this.hasOutdatedDocument
				&& this.syncError.data.data?.reason === SCHEMA_VERSION_MISMATCH
		},

		currentDirectory() {
			return this.relativePath
				? this.relativePath.split('/').slice(0, -1).join('/')
				: '/'
		},

		displayed() {
			return (this.active && (this.connection || this.idle)) || this.syncError
		},

		showLoadingSkeleton() {
			return (!this.contentLoaded || !this.displayed) && !this.syncError
		},

		renderRichEditorMenus() {
			return (
				this.contentLoaded
				&& this.isRichEditor
				&& !this.syncError
				&& !this.readOnly
			)
		},

		renderMenus() {
			return this.contentLoaded && !this.syncError
		},

		imagePath() {
			return this.relativePath.split('/').slice(0, -1).join('/')
		},

		indexedDbConflictKey() {
			return `text-indexeddb-conflict-${this.context.type}-${this.context.id}`
		},
	},

	watch: {
		displayed() {
			this.$nextTick(() => {
				this.contentWrapper = this.$refs.contentWrapper
			})
		},

		displayConnectionIssue(val) {
			if (val) {
				this.$emit('syncService:error')
			}
			this.setEditable(!val && this.editMode) // TODO: can we remove this now with indexed DB?
		},

		async hasOutdatedDocument(val) {
			if (!val) {
				return
			}
			logger.debug('Document is outdated')

			if (this.dirty) {
				const conflictData = {
					hasConflict: true,
					indexedDbContent: this.serialize(),
					timestamp: Date.now(),
				}
				localStorage.setItem(
					this.indexedDbConflictKey,
					JSON.stringify(conflictData),
				)
				logger.debug('Stored conflict to localStorage', this.context)
			}

			logger.debug('Clearing the outdated cache and connecting without it.')
			await this.clearIndexedDb()
			if (this.hasOutdatedSchema) {
				// Reconnecting with the same editor code would fail again, only reloading the page helps.
				logger.warn('Editor schema version differs from the server', {
					schemaVersion: SCHEMA_VERSION,
					serverSchemaVersion: this.syncError.data.data.schemaVersion,
				})
				this.editMode = false
				this.setEditable(false)
				return
			}
			if (!this._isBeingDestroyed) {
				this.$emit('reload')
			}
		},
	},

	async mounted() {
		if (!this.richWorkspace) {
			/* If the editor is shown in the viewer we need to hide the content,
			   if richt workspace is used we **must** not hide the content */
			window.addEventListener('beforeprint', this.preparePrinting)
			window.addEventListener('afterprint', this.preparePrinting)
		}
		subscribe('text:keyboard:save', this.onKeyboardSave)
		subscribe('files:node:deleted', this.onFileDeleted)
		window.addEventListener('pagehide', this.onPageHide)
		this.$emit('update:loaded', true)
		exposeForDebugging(this)

		await this.whenSynced
		this.checkIndexedDbConflict()
	},

	created() {
		// The following can be useful for debugging ydoc updates
		this.ydoc.on('update', function(update, origin, doc, tr) {
			if (window.OCA.Text.logYjsUpdates) {
				logger.debug('ydoc update', {
					update,
					origin,
					doc,
					tr,
					content: doc.getXmlFragment('default').toJSON(),
				})
				logUpdate(update)
			}
		})
		if (this.active && this.hasDocumentParameters) {
			this.initSession()
			this.listenEditorEvents()
		}
	},

	async beforeUnmount() {
		this._isBeingDestroyed = true
		logger.debug('beforeUnmount')
		if (!this.richWorkspace) {
			window.removeEventListener('beforeprint', this.preparePrinting)
			window.removeEventListener('afterprint', this.preparePrinting)
		}
		unsubscribe('text:keyboard:save', this.onKeyboardSave)
		unsubscribe('files:node:deleted', this.onFileDeleted)
		window.removeEventListener('pagehide', this.onPageHide)
		await this.fileDeletedCheck
		const timeout = new Promise((resolve) => setTimeout(resolve, 2000))
		await Promise.any([timeout, this.saveWhenDirty()])
		await this.close()
		removeFromDebugging(this)
	},

	methods: {
		initSession() {
			this.listenSyncServiceEvents()
			this.syncProvider = createSyncServiceProvider({
				ydoc: this.ydoc,
				syncService: this.syncService,
				context: this.context,
				initialSession: this.initialSession,
				disableBc: true,
				awareness: this.awareness,
				baseVersionEtag: this.getBaseVersionEtag(),
			})
		},

		listenEditorEvents() {
			this.editor.on('focus', this.onFocus)
			this.editor.on('blur', this.onBlur)
			this.editor.on('create', this.onCreate)
			this.editor.on('update', this.onUpdate)
		},

		unlistenEditorEvents() {
			this.editor.off('focus', this.onFocus)
			this.editor.off('blur', this.onBlur)
			this.editor.off('create', this.onCreate)
			this.editor.off('update', this.onUpdate)
		},

		listenSyncServiceEvents() {
			const bus = this.syncService.bus
			bus.on('opened', this.onOpened)
			bus.on('change', this.onChange)
			bus.on('sync', this.onSync)
			bus.on('error', this.onError)
			bus.on('stateChange', this.onStateChange)
			bus.on('idle', this.onIdle)
			bus.on('permissionChange', this.onPermissionChange)
			bus.on('lock', this.onLock)
			this.saveService.bus.on('error', this.onError)
			this.saveService.bus.on('save', this.onSave)
		},

		unlistenSyncServiceEvents() {
			const bus = this.syncService.bus
			bus.off('opened', this.onOpened)
			bus.off('change', this.onChange)
			bus.off('sync', this.onSync)
			bus.off('error', this.onError)
			bus.off('stateChange', this.onStateChange)
			bus.off('idle', this.onIdle)
			bus.off('permissionChange', this.onPermissionChange)
			bus.off('lock', this.onLock)
			this.saveService.bus.off('error', this.onError)
			this.saveService.bus.off('save', this.onSave)
		},

		reconnect() {
			this.contentLoaded = false
			this.hasConnectionIssue = false
			this.disconnect().then(() => {
				this.initSession()
			})
			this.idle = false
		},

		onOpened({ session, content, documentState, readOnly, lock }) {
			this.readOnly = readOnly
			this.lock = lock ?? null
			this.editMode = !readOnly && !this.openReadOnlyEnabled
			this.hasConnectionIssue = false

			this.setEditable(this.editMode)
			this.attachmentResolver = new AttachmentResolver({
				session,
				user: getCurrentUser(),
				shareToken: this.shareToken,
				currentDirectory: this.currentDirectory,
			})
			if (session.userId && this.relativePath?.length && this.context.type === 'file') {
				const node = new File({
					id: this.context.id,
					root: `/files/${session.userId}`,
					source: generateRemoteUrl(`dav/files/${session.userId}${this.relativePath}`),

					mime: this.mime,
				})
				fetchNode(node)
					.then((n) => {
						this.fileNode = n
					})
					.catch((err) => logger.warn('Failed to fetch node', { err }))
			}
			// apply the document content after syntax highlights are loaded
			this.lowlightLoaded.then(() => {
				this.syncService.startSync()
				if (!documentState) {
					logger.debug('loading initial content', {
						content,
						isRichEditor: this.isRichEditor,
					})
					// Every client generates the same initial state from the file content.
					// Mark it as received from the server so it is neither pushed nor saved.
					// The first local change pushes it along, as the provider sends
					// everything the server does not have yet.
					setInitialYjsState(this.ydoc, content, {
						isRichEditor: this.isRichEditor,
						origin: this.syncProvider,
					})
				}
			})
			// Save and push unsaved changes from offline editing session.
			Promise.all([this.whenSynced, this.editorReady]).then(() => {
				if (this.dirty) {
					this.syncProvider.sendUpdateFromDoc('offline', this.ydoc)
					this.saveService.autosave()
				}
			})
			this.updateUser(session)
		},

		onChange() {
			this.syncError = null
			this.setEditable(this.editMode)
		},

		onCreate() {
			const proseMirrorMarkdown = this.serialize()
			this.$emit('create:content', {
				markdown: proseMirrorMarkdown,
			})
		},

		onUpdate({ editor, transaction }) {
			if (window.OCA.Text.logEditorUpdates) {
				this.debugContent(editor)
			}
			const serialize = this.serialize
			const origin = transaction.getMeta(ySyncPluginKey)
			this.$emit('update:content', {
				get markdown() {
					return serialize()
				},
				local: transaction.docChanged && (!origin?.isChangeOrigin || !!origin?.isUndoRedoOperation),
			})
		},

		updateConnectionIssue() {
			this.hasConnectionIssue
				= this.syncService.backend?.fetcher === 0
					|| !this.syncProvider?.wsconnected
					|| this.syncService.pushError > 0
		},

		onSync() {
			this.updateConnectionIssue()
			if (this.syncService.pushError > 0) {
				// successfully received steps - so let's try and also push
				this.syncService.sendStepsNow()
					.then(() => this.updateConnectionIssue())
					.catch((err) => logger.error(err))
			}
			this.$nextTick(() => {
				this.$emit('syncService:sync')
			})
		},

		onError({ type, data }) {
			if (type === ERROR_TYPE.LOAD_ERROR) {
				this.syncError = {
					type,
					data,
				}
			}

			if (
				type === ERROR_TYPE.SAVE_COLLISION
				&& (!this.syncError
					|| this.syncError.type !== ERROR_TYPE.SAVE_COLLISION)
			) {
				this.contentLoaded = true
				this.syncError = {
					type,
					data,
				}
			}
			if (
				type === ERROR_TYPE.CONNECTION_FAILED
				|| type === ERROR_TYPE.SOURCE_NOT_FOUND
			) {
				this.hasConnectionIssue = true
			}

			if (type === ERROR_TYPE.PUSH_FORBIDDEN) {
				// Server rejected the session. Behave like an idle disconnect:
				// read-only editor with a permanent status card offering to reconnect.
				this.idle = true
				this.hasConnectionIssue = false
				this.readOnly = true
				this.editMode = false
				this.setEditable(this.editMode)
				this.$emit('push:forbidden')
				return
			}

			this.$emit('ready')
		},

		onStateChange(state) {
			if (state.initialLoading && !this.contentLoaded) {
				this.contentLoaded = true
				if (this.autofocus && !this.readOnly) {
					this.$nextTick(() => {
						this.editor.commands.autofocus()
					})
				}
				this.$emit('ready')
			}
		},

		onIdle() {
			this.syncService.close()
			this.idle = true
			this.readOnly = true
			this.editMode = false
			this.setEditable(this.editMode)

			this.$nextTick(() => {
				this.$emit('syncService:idle')
			})
		},

		onSave() {
			if (this.fileNode) {
				// Cheap file update for Files app while the editor is still open
				this.fileNode.mtime = new Date()
				this.fileNode.size = new Blob([this.serialize()]).size
				this.fileWritten?.(this.fileNode)
				emit('files:node:updated', this.fileNode)
			}
			this.$nextTick(() => {
				this.$emit('syncService:save')
			})
		},

		onPermissionChange({ readOnly, lock }) {
			// A lock by someone else is shown in the document status instead
			const causedByLock = lock !== null || this.lock !== null
			this.lock = lock
			this.readOnly = readOnly
			this.editMode = !readOnly && !this.openReadOnlyEnabled
			this.setEditable(this.editMode)
			if (!readOnly) {
				// Changes rejected while the file was locked are still waiting to be pushed
				this.syncService.sendRemainingSteps()
			}
			if (causedByLock) {
				return
			}
			if (readOnly) {
				showWarning(t(
					'text',
					'Your editing permissions have been revoked. The document is now read-only.',
				))
			} else {
				showWarning(t('text', 'You now have edit permissions for this document.'))
			}
		},

		onLock({ lock }) {
			this.lock = lock
		},

		onFocus() {
			this.$emit('focus')
		},

		onBlur({ event }) {
			this.$emit('blur', event)
		},

		onFileDeleted(node) {
			// Files also emits this for moved files, so ask the server whether the session went with the file
			if (this.context.type === 'file' && Number(node?.fileid) === Number(this.context.id)) {
				this.fileDeletedCheck = this.syncService.invalidateSessionIfRemoved()
			}
		},

		onKeyboardSave() {
			this.saveService.save()
		},

		/** @return {import('../types/EmbeddingState.ts').EmbeddingState} */
		exportState() {
			if (!this.contentLoaded || !this.openData) {
				throw new Error('Text session is not ready')
			}
			const data = this.saveService.getSaveData()
			return { format: 1, context: { type: this.context.type, id: this.context.id }, baseVersionEtag: this.openData.document.baseVersionEtag, version: data.version, markdown: data.autosaveContent, documentState: data.documentState, stateVector: encodeArrayBuffer(encodeStateVector(this.ydoc)) }
		},

		async drain() {
			this.embeddingDrained = true
			this.setEditable(false)
			this.saveService.clearAutosave()
			await this.syncService.drain()
			return this.exportState()
		},

		async save() {
			return await this.saveService.save()
		},

		async saveWhenDirty() {
			if (this.dirty && !this.hasOutdatedDocument && !this.hasSyncCollision) {
				await this.save()
			}
		},

		async disconnect() {
			logger.debug('disconnecting')
			await this.syncService.close()
			this.unlistenSyncServiceEvents()
			this.syncProvider?.destroy()
			// disallow editing while still showing the content
			this.readOnly = true
		},

		async close() {
			logger.debug('closing')
			await this.syncService
				.sendRemainingSteps()
				.catch((err) => logger.warn('Failed to send remaining steps', { err }))
			logger.debug('sent remaining steps')
			await this.disconnect().catch((err) => logger.warn('Failed to disconnect', { err }))
			if (this.editor) {
				try {
					this.unlistenEditorEvents()
					this.editor.destroy()
				} catch (error) {
					logger.warn('Failed to destroy editor', { error })
				}
			}
			// Also close the IndexedDB connection and stop the awareness interval
			this.ydoc.destroy()

			// Update the file in Files with the latest size, mtime, the lock state
			if (this.fileNode) {
				const updatedNode = await fetchNode(this.fileNode)
					.catch((err) => logger.warn('Failed to fetch node', { err }))
				if (updatedNode) {
					emit('files:node:updated', updatedNode)
				}
			}
		},

		/** @param {Event} event The passed event */
		preparePrinting(event) {
			const content = document.getElementById('content-vue')
			// Hide Content behind modal, but never the container holding the editor
			if (!content || content.contains(this.$el)) {
				return
			}
			content.style.display = event.type === 'beforeprint' ? 'none' : ''
		},

		/**
		 * Helper method to debug serialization of content between markdown and HTML
		 *
		 * @param {object} editor The Tiptap editor
		 */
		debugContent(editor) {
			// markdown, serialized from editor state by prosemirror-markdown
			const proseMirrorMarkdown = this.serialize()
			// HTML, serialized from markdown by markdown-it
			const markdownItHtml = markdownit.render(proseMirrorMarkdown)
			// HTML, as rendered in the browser by Tiptap
			const tiptapHtml = editor.getHTML()

			logger.debug('editor update', {
				proseMirrorMarkdown,
				markdownItHtml,
				tiptapHtml,
			})
		},

		/**
		 * Helper method to debug yjs issues
		 */
		debugData() {
			const yjsData = {
				context: this.context,
				filePath: this.relativePath,
				clientId: this.ydoc.clientID,
				pendingStructs: this.ydoc.store.pendingStructs,
				pendingStructsRemote: this.syncProvider?.remote.store.pendingStructs,
				clientVectors: [],
				documentState: this.saveService.getDocumentState(),
			}
			for (const client of this.ydoc.store.clients.values()) {
				yjsData.clientVectors.push(client.at(-1).id)
			}

			return yjsData
		},

		readOnlyToggled() {
			if (this.editMode) {
				this.saveService.save()
			}
			this.editMode = !this.editMode
			this.setEditable(this.editMode)
		},

		applyCommand(fn) {
			this.editor.commands.command(fn)
		},

		/**
		 * Save unsaved changes and close the session when the page goes away, e.g. the browser tab is closed.
		 * Saving and closing are one request, so they cannot race.
		 * Pages kept in the back-forward cache may be restored, so their session stays open.
		 *
		 * @param {PageTransitionEvent} event of the page going away
		 */
		onPageHide(event) {
			const sent = this.dirty && this.saveService.saveViaSendBeacon({ close: !event.persisted })
			if (!sent && !event.persisted) {
				this.syncService.closeViaSendBeacon()
			}
		},

		checkIndexedDbConflict() {
			// Only check if we're not already showing a conflict (e.g. when server API reported one)
			if (this.hasSyncCollision) {
				return
			}

			const conflictDataStr = localStorage.getItem(this.indexedDbConflictKey)

			if (conflictDataStr) {
				try {
					const conflictData = JSON.parse(conflictDataStr)
					if (conflictData.hasConflict && conflictData.indexedDbContent) {
						this.indexedDbConflictContent = conflictData.indexedDbContent
					}
				} catch (e) {
					logger.warn('Failed to parse persisted conflict data', { e })
					localStorage.removeItem(this.indexedDbConflictKey)
				}
			}
		},

		resolved() {
			localStorage.removeItem(this.indexedDbConflictKey)
			this.indexedDbConflictContent = ''
		},
	},
})
</script>

<style scoped lang="scss">
.modal-container .text-editor {
	top: 0;
	height: calc(100vh - var(--header-height));
}

.text-editor {
	display: flex;
	flex-direction: column;
	width: 100%;
	max-width: 100%;
	height: 100%;
	left: 0;
	margin: 0 auto;
	position: relative;
	background-color: var(--color-main-background);
}

.text-editor .text-editor__wrapper.has-conflicts {
	// Make space for document status and conflict resolving dialog
	height: calc(100% - 48px - 54px);
	overflow-y: auto;
}

#body-public {
	height: auto;
}

#files-public-content {
	.text-editor {
		top: 0;
		width: 100%;

		.text-editor__main {
			overflow: auto;
			z-index: 20;
		}

		.has-conflicts .text-editor__main {
			padding-top: 0;
		}
	}
}

.menubar-placeholder {
	position: fixed;
	position: -webkit-sticky;
	position: sticky;
	top: 0;
	opacity: 0;
	visibility: hidden;
	height: var(
		--default-clickable-area
	); // important for mobile so that the buttons are always inside the container
	border-bottom: 1px solid var(--color-border);
	padding-block: var(--default-grid-baseline);
}

.menubar-placeholder--with-slot {
	opacity: unset;
	visibility: unset;

	z-index: 50;
	max-width: var(--text-editor-max-width);
	margin: auto;
	width: 100%;
	background-color: var(--color-main-background);
}
</style>

<style lang="scss">
@use './../css/style';
@use './../css/print';
@use './../css/prosemirror';

.text-editor__wrapper {
	// relative position for the alignment of the menububble
	.text-editor__main {
		&.draggedOver {
			background-color: var(--color-primary-element-light);
		}
	}
}

.text-editor__wrapper.has-conflicts > .editor {
	width: 50%;
}

.text-editor__wrapper.has-conflicts > .editor__content-wrapper {
	width: 50%;

	#read-only-editor {
		margin: 0 auto;
		// Add height of the menubar as padding-top
		padding-top: calc(
			var(--default-clickable-area) + 2 * var(--default-grid-baseline)
		);
		overflow: initial;
	}
}

@keyframes spin {
	0% {
		transform: rotate(0deg);
	}

	100% {
		transform: rotate(360deg);
	}
}

/* Give a remote user a caret */
.collaboration-carets__caret {
	position: relative;
	margin-left: -1px;
	margin-right: -1px;
	border-left: 1px solid #0d0d0d;
	border-right: 1px solid #0d0d0d;
	word-break: normal;
	pointer-events: none;
}

/* Render the username above the caret */
.collaboration-carets__label {
	position: absolute;
	top: -1.4em;
	left: -1px;
	max-width: 80px;
	font-size: 12px;
	font-style: normal;
	font-weight: 600;
	line-height: normal;
	user-select: none;
	color: #0d0d0d;
	padding: 0.1rem 0.3rem;
	border-radius: 3px 3px 3px 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	opacity: 0;

	&.collaboration-carets__label__active {
		opacity: 1;
	}

	&:not(.collaboration-carets__label__active) {
		transition: opacity 0.2s 5s;
	}
}
</style>
