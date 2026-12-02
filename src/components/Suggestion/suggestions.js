/**
 * SPDX-FileCopyrightText: 2022 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { VueRenderer } from '@tiptap/vue-3'
import tippy from 'tippy.js'

export default ({
	listComponent,
	items,
	command,
}) => ({
	items,
	command,
	decorationClass: 'suggestion-query',
	render: () => {
		let component
		let popup

		return {
			onStart: (props) => {
				component = new VueRenderer(listComponent, {
					editor: props.editor,
					props: {
						...props,
						onSelect: () => popup.length > 0 && popup[0].hide(),
					},
				})

				if (!props.clientRect) {
					return
				}

				popup = tippy('body', {
					getReferenceClientRect: props.clientRect,
					appendTo: () => document.body,
					content: component.element,
					showOnCreate: true,
					interactive: true,
					trigger: 'manual',
					placement: 'bottom-start',
					// The list inside describes itself, and the reference element is the body
					role: '',
					aria: { content: null, expanded: false },
				})
			},

			onUpdate(props) {
				component.updateProps(props)

				if (!props.clientRect || !popup) {
					return
				}

				popup[0].setProps({
					getReferenceClientRect: props.clientRect,
				})
			},

			onKeyDown(props) {
				if (props.event.key === 'Escape') {
					// Prevent Viewer from closing as well
					props.event.stopPropagation()

					if (popup) {
						popup[0].hide()
						popup[0].destroy()
						component.destroy()
						popup = null
					}

					return true
				}

				if (!popup) {
					return
				}

				return component.ref?.onKeyDown?.(props)
			},

			onExit() {
				if (!popup) {
					return
				}
				popup[0].destroy()
				component.destroy()
			},
		}
	},
})
