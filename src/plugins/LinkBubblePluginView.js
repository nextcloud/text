/**
 * SPDX-FileCopyrightText: 2023 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { VueRenderer } from '@tiptap/vue-3'
import tippy from 'tippy.js'
import LinkBubbleView from '../components/Link/LinkBubbleView.vue'
import { domHref } from '../helpers/links.js'
import { resolveRelativeLink } from '../helpers/relativeLinks.ts'

class LinkBubblePluginView {
	#component = null
	#editor = null

	constructor({ view, options, plugin }) {
		this.options = options
		this.view = view
		this.plugin = plugin
		this.#editor = this.options.editor
	}

	addEventListeners() {
		this.view.dom.addEventListener('dragstart', this.closeOnExternalEvents)
		document.addEventListener('mousedown', this.closeOnExternalEvents)
		document.addEventListener('scroll', this.closeOnExternalEvents, {
			capture: true,
		})
	}

	removeEventListeners() {
		this.view.dom.removeEventListener('dragstart', this.closeOnExternalEvents)
		document.removeEventListener('mousedown', this.closeOnExternalEvents)
		document.removeEventListener('scroll', this.closeOnExternalEvents, {
			capture: true,
		})
	}

	closeOnExternalEvents = (event) => {
		// Only hide when targetting something outside of the popup
		if (this.tippy?.popper?.contains(event.target)) {
			return
		}

		// Cypress fires unexpected scroll events, which breaks testing the link bubble
		if (window.Cypress && event.type === 'scroll') {
			return
		}

		this.#editor.commands.hideLinkBubble()
	}

	createTooltip() {
		const editorElement = this.options.editor.options.element
		const editorIsAttached = !!editorElement.parentElement

		if (this.tippy || !editorIsAttached) {
			return
		}

		this.#component ||= new VueRenderer(LinkBubbleView, {
			parent: this.options.editor.contentComponent,
			props: {
				editor: this.options.editor,
				href: null,
				editHref: null,
				nodeStart: null,
				focusInput: false,
			},
			editor: this.options.editor,
		})

		this.tippy = tippy(editorElement, {
			duration: 100,
			getReferenceClientRect: null,
			content: this.#component.element,
			interactive: true,
			trigger: 'manual',
			placement: 'bottom',
			hideOnClick: 'toggle',
		})
	}

	#timer = null

	update(view) {
		const { active, focusInput } = this.plugin.getState(view.state)
		if (view.composing) {
			return
		}
		this.createTooltip()
		clearTimeout(this.#timer)
		if (active?.mark) {
			this.#timer = setTimeout(() => {
				this.updateTooltip(view, active, focusInput)
			}, 100)
		} else {
			this.removeEventListeners()
			this.#timer = setTimeout(() => {
				this.tippy?.hide()
			}, 100)
		}
	}

	updateTooltip(view, { mark, nodeStart }, focusInput = false) {
		let referenceEl
		try {
			referenceEl = view.nodeDOM(nodeStart)
		} catch {
			// Prevent throwing error at rerouting in `openLink()`
			return
		}
		if (Object.prototype.toString.call(referenceEl) === '[object Text]') {
			referenceEl = referenceEl.parentElement
		}

		this.#component?.updateProps({
			href: domHref(mark, this.options.relativePath),
			// Edit relative links as written, not as the URL that opens them
			editHref: resolveRelativeLink(mark.attrs.href, this.options.relativePath)
				? mark.attrs.href
				: domHref(mark, this.options.relativePath),
			nodeStart,
			focusInput,
		})

		const clientRect = referenceEl?.getBoundingClientRect()
		if (clientRect) {
			this.tippy?.setProps({
				getReferenceClientRect: () => clientRect,
			})
		}

		this.tippy?.show()
		this.addEventListeners()
	}

	destroy() {
		clearTimeout(this.#timer)
		this.tippy?.destroy()
	}
}

export default LinkBubblePluginView
