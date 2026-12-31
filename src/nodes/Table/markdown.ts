/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Node } from '@tiptap/pm/model'
import type { MarkdownSerializerState } from 'prosemirror-markdown'

import { createMarkdownSerializer } from '../../extensions/Markdown.js'

type Cell = {
	md: string
	lines: string[]
	nodeTypes: Set<string>
	align: string
}

type Row = {
	node: Node
	header: boolean
	cells: Cell[]
	length: number
}

// Allowed node types for center/right alignment. Cells with any other node type have
// enforced left alignment to not break markdown parsing.
const alignNodeTypes = new Set(['text', 'paragraph', 'image'])

// Block node types that may span only a single line.
const singleLineBlockNodeTypes = new Set([
	'blockquote',
	'bulletList',
	'heading',
	'orderedList',
	'taskList',
])

/**
 * Pad all cells in a row to same height, width and content alignment.
 * Also make sure that cells with block node contents span at least two lines.
 *
 * @param row - Table row to normalize
 * @param columnWidths - Array of column widths
 */
function normalizeCells(row: Row, columnWidths: number[]): Cell[] {
	const hasSingleLineBlockNode = row.cells.some((cell) => {
		return cell.lines.length === 1
			&& [...cell.nodeTypes].some((type) => singleLineBlockNodeTypes.has(type))
	})
	const rowLength = Math.max(row.length, hasSingleLineBlockNode ? 2 : 0)
	const isMultilineRow = rowLength > 1

	return row.cells.map((cell, cellIdx) => {
		const width = columnWidths[cellIdx]
		// Multiline rows are parsed as block markdown, where >= 4 leading spaces
		// start an indented code block, so enforce left alignment across the row.
		const enforceLeftAlign = isMultilineRow
			|| [...cell.nodeTypes].some((type) => !alignNodeTypes.has(type))

		const lines = cell.lines.map((line) => {
			if (enforceLeftAlign) {
				return line.padEnd(width)
			}

			// Pad according to alignment
			if (cell.align === 'center') {
				const spaces = Math.max(width - line.length, 0)
				const spacesStart = line.length + Math.floor(spaces / 2)
				return line.padStart(spacesStart).padEnd(width)
			} else if (cell.align === 'right') {
				return line.padStart(width)
			} else {
				return line.padEnd(width)
			}
		})

		// Normalize cells to have the same number of lines
		if (lines.length < rowLength) {
			const emptyLine = ' '.repeat(width)
			while (lines.length < rowLength) {
				lines.push(emptyLine)
			}
		}

		return {
			...cell,
			lines,
		}
	})
}

/**
 * Serialize a table row to markdown line by line
 *
 * @param state - Markdown serializer state
 * @param row - Table row to serialize
 * @param columnWidths - Array of column widths
 */
function rowToMarkdown(
	state: MarkdownSerializerState,
	row: Row,
	columnWidths: number[],
) {
	const normalizedCells = normalizeCells(row, columnWidths)
	const rowLength = normalizedCells[0]?.lines.length ?? 0

	// Write row line by line
	for (let lineIdx = 0; lineIdx < rowLength; lineIdx++) {
		state.write('| ')
		normalizedCells.forEach((cell, cellIdx) => {
			state.write(cell.lines[lineIdx])
			if (cellIdx < normalizedCells.length - 1) {
				state.write(' | ')
			} else {
				state.write(' |')
			}
		})

		// If this is a multiline row and not the last line, add '\'
		if (lineIdx < rowLength - 1) {
			state.write(' \\')
		}
		state.write('\n')
	}
}

/**
 * Serialize a table header row to markdown
 *
 * @param state - Markdown serializer state
 * @param row - Table header row to serialize
 * @param columnWidths - Array of column widths
 */
function headerRowToMarkdown(
	state: MarkdownSerializerState,
	row: Row,
	columnWidths: number[],
) {
	rowToMarkdown(state, row, columnWidths)

	// Write horizontal separator line
	// No space padding next to pipes in horizontal separator
	state.write('|')
	row.cells.forEach((cell, cellIdx) => {
		// Separator alignment
		const separatorWidth = columnWidths[cellIdx] + 2
		const separator = cell.align === 'center'
			? ':' + state.repeat('-', separatorWidth - 2) + ':'
			: cell.align === 'right'
				? state.repeat('-', separatorWidth - 1) + ':'
				: state.repeat('-', separatorWidth)
		state.write(separator)
		state.write('|')
	})

	state.write('\n')
}

/**
 * Serialize a table to markdown
 *
 * @param state - Markdown serializer state
 * @param node - Table node to serialize
 */
function tableToMarkdown(state: MarkdownSerializerState, node: Node) {
	const serializer = createMarkdownSerializer(node.type.schema)
	const rows = node.content.content.map((row): Row => {
		return {
			node: row,
			header: row.type.name === 'tableHeadRow',
			cells: [],
			length: 0,
		}
	})

	// Get markdown for all cells and max line width + length
	const columnWidths: number[] = []
	rows.forEach((row) => {
		const cellNodes = row.node.content.content
		cellNodes.forEach((node, cellIdx) => {
			columnWidths[cellIdx] = columnWidths[cellIdx] ?? 0

			// Serialize cell content with all child nodes and split lines.
			// Cells with inline content (header cells) are serialized by their own toMarkdown().
			const md = serializer.serialize(node.inlineContent
				? node.type.schema.topNodeType.create(null, node)
				: node)
			const nodeTypes = new Set<string>()
			node.descendants((descendant) => {
				nodeTypes.add(descendant.type.name)
			})
			const lines = md
				.split(/\r?\n/)
				// Escape pipe character
				.map((line) => line.replace(/\|/g, '\\$&'))

			row.length = Math.max(row.length, lines.length)
			let lineLength = 0
			for (const line of lines) {
				if (line.length > lineLength) {
					lineLength = line.length
				}
			}
			columnWidths[cellIdx] = Math.max(columnWidths[cellIdx], lineLength)
			const align = node.attrs?.align ?? ''
			row.cells.push({ md, lines, nodeTypes, align })
		})
	})

	// Render header row
	const headerRow = rows.find((r) => r.header)
	if (!headerRow) {
		// Cannot serialize table without header
		return
	}
	headerRowToMarkdown(state, headerRow, columnWidths)

	// Render body rows
	rows.filter((r) => !r.header).forEach((row) => {
		rowToMarkdown(state, row, columnWidths)
	})

	state.closeBlock(node)
}

export { tableToMarkdown }
