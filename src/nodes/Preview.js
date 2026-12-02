/**
 * SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { getMarkRange, getNodeType, isNodeActive, Node } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import PreviewView from './PreviewView.vue'
import { DISPLAY_TITLES } from './../helpers/attachmentDisplay.ts'
import { domHref, isLinkToSelfWithHash, parseHref } from './../helpers/links.js'

export default Node.create({
	name: 'preview',

	group: 'block',

	content: 'text?',

	atom: true,

	marks: 'link',

	isolating: true,

	addOptions() {
		return {
			isEmbedded: false,
			relativePath: null,
		}
	},

	addAttributes() {
		return {
			href: { parseHTML: parseHref },
			title: { parseHTML: (el) => el.getAttribute('title') },
		}
	},

	parseHTML() {
		return DISPLAY_TITLES.map((title) => ({
			tag: `a[title="${title}"]`,
			priority: 1001,
		}))
	},

	renderHTML({ node }) {
		return [
			'a',
			{
				...node.attrs,
				href: domHref(node, this.options.relativePath),
				rel: 'noopener noreferrer nofollow',
			},
			0,
		]
	},

	addNodeView() {
		return VueNodeViewRenderer(PreviewView)
	},

	toMarkdown: (state, node) => {
		state.write('[')
		state.text(node.textContent, false)
		state.write(`](${node.attrs.href} (${node.attrs.title}))`)
		state.closeBlock(node)
	},

	addCommands() {
		return {
			/**
			 * Turn a paragraph that contains a single link
			 * into a preview.
			 *
			 * @param {string} title - the display mode, `preview` or `card`
			 */
			setPreview:
				(title = 'preview') => ({ state, chain }) => {
					if (!previewPossible(state)) {
						return false
					}

					const { $from } = state.selection

					if (!hasOtherContent($from.parent)) {
						// Parent node contains only a link
						return chain()
							.setNode(
								this.name,
								previewAttributesFromSelection(state, title),
							)
							.run()
					}

					// Allow splitting parent node only if paragraph or heading
					if (
						$from.parent.type.name !== 'paragraph'
						&& $from.parent.type.name !== 'heading'
					) {
						return false
					}

					const previewAttrs = previewAttributesFromSelection(state, title)

					// Link is surrounded by other text
					const range = getMarkRange($from, state.schema.marks.link)
					if (!range) {
						return false
					}

					const hasContentBefore = range.from > $from.start()
					const hasContentAfter = range.to < $from.end()

					let c = chain()

					if (hasContentAfter) {
						c = c.setTextSelection(range.to).splitBlock()
					}
					if (hasContentBefore) {
						c = c.setTextSelection(range.from).splitBlock()
					} else {
						c = c.setTextSelection($from.before() + 1)
					}

					return c.setNode(this.name, previewAttrs).run()
				},

			/**
			 * Turn a preview back into a paragraph with a link.
			 *
			 */
			unsetPreview:
				() => ({ state, chain }) => {
					if (!isActive(this.name, this.attributes, state)) {
						return false
					}
					const { $from } = state.selection
					const { href } = $from.parent.attrs
					const from = $from.start()
					const to = $from.end()
					const link = { type: 'link', attrs: { href } }
					const c = chain().setNode('paragraph')
					return (from === to
						? c.insertContentAt(from, { type: 'text', text: href, marks: [link] })
						: c.setTextSelection({ from, to }).setMark('link', { href }).setTextSelection(from)
					).run()
				},

			/**
			 * Insert a preview for given link.
			 *
			 * @param {string} link - the link URL
			 * @param {string|null} title - the link title (optional)
			 */
			insertPreview:
				(link, title = '') => ({ chain }) => {
					title = title.trim() || link
					return chain()
						.insertContent({
							type: 'preview',
							attrs: { href: link, title: 'preview' },
							content: [
								{
									type: 'text',
									marks: [
										{
											type: 'link',
											attrs: { href: link },
										},
									],
									text: title,
								},
							],
						})
						.run()
				},
		}
	},
})

/**
 * Get link at cursor
 *
 * @param {object} state the editor state
 */
function getLinkAtCursor(state) {
	const { $from } = state.selection
	const range = getMarkRange($from, state.schema.marks.link)
	if (!range) {
		return null
	}
	return state.doc.resolve(range.from).nodeAfter
}

/**
 * Attributes for a preview from link in the current selection
 *
 * @param {object} state the edior state
 * @param {string} title the display mode
 * @return {object}
 */
function previewAttributesFromSelection(state, title) {
	const linkNode = getLinkAtCursor(state)
	const href = extractHref(linkNode)
	return { href, title }
}

/**
 * Is the active node one of typeOrName with the given attributes
 *
 * @param {object|string} typeOrName type or name of the preview node type
 * @param {object} attributes attributes of the node
 * @param {object} state current editor state
 * @return {boolean}
 */
function isActive(typeOrName, attributes, state) {
	const type = getNodeType(typeOrName, state.schema)
	return isNodeActive(state, type, attributes)
}

/**
 * Is it possible to convert the currently selected node into a preview?
 *
 * @param {object} state current editor state
 * @param {object} state.selection current selection
 * @return {boolean}
 */
function previewPossible(state) {
	const linkNode = getLinkAtCursor(state)
	const href = extractHref(linkNode)
	if (!href || isLinkToSelfWithHash(href)) {
		return false
	}
	return true
}

/**
 * Does the node contain more content than the first child
 *
 * @param {object} node node to inspect
 * @return {boolean}
 */
function hasOtherContent(node) {
	return (
		node.childCount > 2
		|| (node.childCount === 2 && node.lastChild.textContent.trim())
	)
}

/**
 * Get the link href of the given node
 *
 * @param {object} node to inspect
 * @return {string} The href of the link mark of the node
 */
function extractHref(node) {
	if (!node) {
		return undefined
	}
	const link = node.marks.find((mark) => mark.type.name === 'link')
	return link?.attrs.href
}
