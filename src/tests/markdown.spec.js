/*!
 * SPDX-FileCopyrightText: 2019-2024 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { typesAvailable } from '../markdownit/callouts.ts'
import markdownit from '../markdownit/index.ts'
import testEditor from './testHelpers/testEditor.js'

const test = testEditor

/*
 * This file is for various markdown tests, mainly testing if input and output stays the same.
 *
 * Please add test belonging to some Node or Mark to the corresponding file in './nodes/` or `./marks/`
 */

describe('Markdown though editor', () => {
	test('headlines', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('# Test')).toBe('# Test')
		expect(markdownThroughEditor('## Test')).toBe('## Test')
		expect(markdownThroughEditor('### Test')).toBe('### Test')
		expect(markdownThroughEditor('#### Test')).toBe('#### Test')
		expect(markdownThroughEditor('##### Test')).toBe('##### Test')
		expect(markdownThroughEditor('# Item \\#')).toBe('# Item \\#')
		expect(markdownThroughEditor('# \\#')).toBe('# \\#')
		expect(markdownThroughEditor('# C#')).toBe('# C#')
	})
	test('hard breaks', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('hard  \nbreak')).toBe('hard  \nbreak')
		expect(markdownThroughEditor('hard\\\nbreak')).toBe('hard\\\nbreak')
		expect(markdownThroughEditor('mixed\\\nhard  \nbreak')).toBe('mixed\\\nhard  \nbreak')
		expect(markdownThroughEditor('hard<br>break')).toBe('hard<br />break')
		expect(markdownThroughEditor('hard<br />break')).toBe('hard<br />break')
		expect(markdownThroughEditor('soft\nbreak')).toBe('soft\nbreak')
	})
	test('inline format', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('**Test**')).toBe('**Test**')
		expect(markdownThroughEditor('__Test__')).toBe('__Test__')
		expect(markdownThroughEditor('_Test_')).toBe('*Test*')
		expect(markdownThroughEditor('~~Test~~')).toBe('~~Test~~')
		expect(markdownThroughEditor('Have an `inline code` element')).toBe('Have an `inline code` element')
	})
	test('images with data: URI survive a round-trip (#9108)', ({ markdownThroughEditor }) => {
		const dataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
		// standalone image (block level, wrapped in a figure)
		expect(markdownThroughEditor(`![pixel](${dataUri})`)).toBe(`![pixel](${dataUri})`)
		// inline image inside a paragraph
		expect(markdownThroughEditor(`Before ![pixel](${dataUri}) after`)).toBe(`Before ![pixel](${dataUri}) after`)
	})
	test('a non image data: URI does not become an image node (#9108)', ({ markdownThroughEditor }) => {
		// allowBase64 on its own admits any mime type. The parse rules narrow it to
		// data:image/, so the syntax stays literal text instead of turning into an
		// image whose src could never render. The user's characters are kept either
		// way, which is the point of #9108.
		const htmlUri = 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='
		expect(markdownThroughEditor(`![x](${htmlUri})`)).toBe(`![x](${htmlUri})`)
		expect(markdownThroughEditor(`Before ![x](${htmlUri}) after`)).toBe(`Before ![x](${htmlUri}) after`)
	})
	test('ul', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('+ foo\n+ bar')).toBe('+ foo\n+ bar')
		expect(markdownThroughEditor('* foo\n* bar')).toBe('* foo\n* bar')
		expect(markdownThroughEditor('- foo\n- bar')).toBe('- foo\n- bar')
		expect(markdownThroughEditor('- foo\n\n- bar')).toBe('- foo\n- bar')
		expect(markdownThroughEditor('- foo\n\n\n- bar')).toBe('- foo\n- bar')
		expect(markdownThroughEditor('- foo\n  - bar')).toBe('- foo\n  - bar')
		expect(markdownThroughEditor('- foo\n  - bar\n- baz')).toBe('- foo\n  - bar\n- baz')
		expect(markdownThroughEditor('- foo  \n  bar  \n  baz')).toBe('- foo  \n  bar  \n  baz')
	})
	test('ul - no suprious linebreak in nested lists (#8775)', ({ editor }) => {
		const source = '- foo\n   - bar\n- baz'
		editor.commands.setContent(markdownit.render(source))
		// Walk the doc: no hardBreak node should exist in outer list item's paragraph
		let hasHardBreak = false
		editor.state.doc.descendants((node) => {
			if (node.type.name === 'hardBreak') {
				hasHardBreak = true
			}
		})
		expect(hasHardBreak).toBe(false)
	})
	test('ol', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('1. foo\n2. bar')).toBe('1. foo\n2. bar')
		expect(markdownThroughEditor('0. foo\n1. bar')).toBe('0. foo\n1. bar')
		// regression test for #4828
		expect(markdownThroughEditor('42. foo\n43. bar')).toBe('42. foo\n43. bar')
		// for now we enforce sequential order in ordered lists
		expect(markdownThroughEditor('2. foo\n19. bar\n2. baz')).toBe('2. foo\n3. bar\n4. baz')
	})
	test('paragraph', ({ markdownThroughEditor }) => {
		// Test whitespace characters are untouched
		expect(markdownThroughEditor('foo\nbar\n\nfoobar\nfoo\tbar')).toBe('foo\nbar\n\nfoobar\nfoo\tbar')
	})
	test('links', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('[test](foo)')).toBe('[test](foo)')
		expect(markdownThroughEditor('[test](foo "bar")')).toBe('[test](foo "bar")')
		// Issue #2703
		const test2703 = '[bar\\\\]\n\n[bar\\\\]: /uri\n'
		const test2703ReferenceFirst = '[bar\\\\]: /uri\n\n[bar\\\\]\n'
		expect(markdownThroughEditor(test2703)).toBe(test2703)
		expect(markdownThroughEditor(test2703ReferenceFirst)).toBe(test2703)
		// Issue #4900
		expect(markdownThroughEditor('[`code`](foo)')).toBe('[`code`](foo)')
		expect(markdownThroughEditor('[text with `code` inside](foo)')).toBe('[text with `code` inside](foo)')
		// Purely numeric targets must stay strings (issue #9519)
		expect(markdownThroughEditor('[test](12345678901234)')).toBe('[test](12345678901234)')
		// Wiki-style links (issue #4795)
		expect(markdownThroughEditor('[[WikiLink]]')).toBe('[[WikiLink]]')
		expect(markdownThroughEditor('text [[wikiLink]] more')).toBe('text [[wikiLink]] more')
		expect(markdownThroughEditor('[[12345678901234|test]]')).toBe('[[12345678901234|test]]')
		// Reference-style links (issue #5820)
		const referenceShortcutTest
			= 'Test with [Case-Sensitive Reference] in it.\n\n[Case-Sensitive Reference]: https://example.org/\n'
		expect(markdownThroughEditor(referenceShortcutTest)).toBe(referenceShortcutTest)
		const referenceCollapsedTest = 'Test with [label][] in it.\n\n[label]: https://example.org/\n'
		expect(markdownThroughEditor(referenceCollapsedTest)).toBe(referenceCollapsedTest)
		const referenceFullTest = 'Test with [display text][label] in it.\n\n[label]: https://example.org/ "title"\n'
		expect(markdownThroughEditor(referenceFullTest)).toBe(referenceFullTest)
		// References moved to the end of the document
		expect(markdownThroughEditor('Test with [reference] in it.\n\n[reference]: /url\n\nsome extra paragraph\n'))
			.toBe('Test with [reference] in it.\n\nsome extra paragraph\n\n[reference]: /url\n')
	})
	test('images', ({ markdownThroughEditor }) => {
		// Inline images
		expect(markdownThroughEditor('text ![test](foo) moretext')).toBe('text ![test](foo) moretext')
		// regression introduced in #3282. See issue #3428.
		expect(markdownThroughEditor('![test](foo)')).toBe('![test](foo)')
		expect(markdownThroughEditor('Hello\n\n![test](foo)')).toBe('Hello\n\n![test](foo)')
		// Wiki-style image links (issue #4795)
		expect(markdownThroughEditor('![[wiki style image.png]]')).toBe('![[wiki style image.png]]')
		expect(markdownThroughEditor('text ![[wiki style image.png]] more')).toBe('text ![[wiki style image.png]] more')
		expect(markdownThroughEditor('Hello\n\n![[wiki style image.png]]')).toBe('Hello\n\n![[wiki style image.png]]')
		// Attachment display modes are stored in the title
		expect(markdownThroughEditor('![test](.attachments.1/file.pdf "preview")')).toBe('![test](.attachments.1/file.pdf "preview")')
		expect(markdownThroughEditor('![test](.attachments.1/image.png "card")')).toBe('![test](.attachments.1/image.png "card")')
	})
	test('special characters', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('"\';&.-#><')).toBe('"\';&.-#><')
	})
	test('code block', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('```\n<?php echo "Hello World";\n```')).toBe('```\n<?php echo "Hello World";\n```')
		// Issue #3328
		expect(markdownThroughEditor('```python\nprint("Hello World")\n```')).toBe('```python\nprint("Hello World")\n```')
		// Issue #3739
		expect(markdownThroughEditor('```\n```')).toBe('```\n```')
	})
	test('markdown untouched', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('## Test \\')).toBe('## Test \\')
		expect(markdownThroughEditor('- [ [asd](sdf)')).toBe('- [ [asd](sdf)')
	})

	test('horizontal rule', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('foo\n\n---\n\nfoobar')).toBe('foo\n\n---\n\nfoobar')
		expect(markdownThroughEditor('***\n\n- [ ] task\n\n***')).toBe('***\n\n- [ ] task\n\n***')
		expect(markdownThroughEditor('___\n\n- [ ] task\n\n___')).toBe('___\n\n- [ ] task\n\n___')
	})

	test('table', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('| a | b |\n|---|---|\n| 1 | 2 |\n')
	})

	test('escaping', ({ markdownThroughEditor }) => {
		const test
			= '(Asdf [asdf asdf](asdf asdf) asdf asdf asdf asdf asdf asdf asdf asdf asdf)\n'
				+ '\n'
				+ '* [asdf asdf asdf/asdf](Asdf Asdf)\n'
				+ '* asdf asdf asdf [a--f asdf asdf](a--f Asdf Asdf)\n'
				+ '* [Asdf asdf asdf asdf asdf asdf](Asdf asdf)'
		expect(markdownThroughEditor(test)).toBe(test)
		expect(markdownThroughEditor('This is a [test] for escaping')).toBe('This is a [test] for escaping')
		expect(markdownThroughEditor('This is a [test for escaping')).toBe('This is a [test for escaping')
	})

	test('escaping block syntax at line start', ({ markdownThroughEditor }) => {
		for (const markdown of ['\\+', '\\-', '1\\.', '1\\)', '\\+ a', '1\\) a']) {
			expect(markdownThroughEditor(markdown)).toBe(markdown)
		}
	})

	test('escaping block syntax after line breaks', ({ markdownThroughEditor }) => {
		for (const markdown of ['a\n\\-', 'a\n\\--', 'a\n\\=', 'a\n\\==', 'a\n\\# b', 'a\n\\> b', 'a\n\\+ b', 'a\n1\\. b', 'a  \n\\- b', 'a\\\n\\> b']) {
			expect(markdownThroughEditor(markdown)).toBe(markdown)
		}
		// no escaping where the syntax has no meaning
		for (const markdown of ['a\n-b', 'a\n=b', 'a\n#b', 'a\n+b', 'a\n+', 'a\n1)', 'a\n2. b']) {
			expect(markdownThroughEditor(markdown)).toBe(markdown)
		}
	})

	test('escaping footnote syntax', ({ markdownThroughEditor }) => {
		for (const markdown of ['\\^[n]', 'a \\^[b](https://example.org)', 'a^b', '[\\^a](https://example.org)', '[^1]\\: a\n\n[^1]: n', '[^1]\\(a)\n\n[^1]: n']) {
			expect(markdownThroughEditor(markdown)).toBe(markdown)
		}
		// footnote references must not turn into a definition or a link
		for (const [markdown, expected] of [['^[n]: a', '[^0]\\: a\n\n[^0]: n'], ['^[n](a)', '[^0]\\(a)\n\n[^0]: n']]) {
			const once = markdownThroughEditor(markdown)
			expect(once).toBe(expected)
			expect(markdownThroughEditor(once)).toBe(once)
		}
	})

	test('escaping underscores', ({ markdownThroughEditor }) => {
		for (const markdown of ['snake_case', 'a__b', '__a\\_\\_(__ b', '\\_a\\_', 'a\\_']) {
			expect(markdownThroughEditor(markdown)).toBe(markdown)
		}
	})

	test('list item starting with dashes is not front matter', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('- -- a')).toBe('- \\-- a')
		expect(markdownThroughEditor('- \\-- a')).toBe('- \\-- a')
		expect(markdownThroughEditor('---\na: b\n---\n\ntext')).toBe('---\na: b\n---\n\ntext')
	})

	test('table with escaped pipe in code', ({ markdownThroughEditor }) => {
		const markdown = '| a      |\n|--------|\n| `x\\|y` |\n'
		expect(markdownThroughEditor(markdown)).toBe(markdown)
	})

	test('code block keeps trailing blank lines', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('```\nx\n\n```')).toBe('```\nx\n\n```')
		expect(markdownThroughEditor('```\nx\n\n\n```')).toBe('```\nx\n\n\n```')
		expect(markdownThroughEditor('- a\n\n  ```\n  x\n  \n  ```')).toBe('- a\n\n  ```\n  x\n  \n  ```')
		expect(markdownThroughEditor('```\n```')).toBe('```\n```')
	})

	test('empty task item', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('- [ ] ')).toBe('- [ ] ')
		expect(markdownThroughEditor('- [x]\n- [ ] b')).toBe('- [x] \n- [ ] b')
		expect(markdownThroughEditor('- [ ]\n  - b')).toBe('- [ ] \n  - b')
		expect(markdownThroughEditor('- [x] \n  - [ ] n')).toBe('- [x] \n  - [ ] n')
		expect(markdownThroughEditor('- [ ] \n\n  > q')).toBe('- [ ] \n\n  > q')
	})

	test('callouts', ({ markdownThroughEditor }) => {
		typesAvailable.forEach((type) => {
			const entry = `::: ${type}\n!${type}!\n\njust do it\n\n:::`
			expect(markdownThroughEditor(entry)).toBe(entry)
		})
	})

	test('preview with url only', ({ markdownThroughEditor }) => {
		const entry = '[https://example.org](https://example.org (preview))'
		expect(markdownThroughEditor(entry)).toBe(entry)
	})

	test('preview with text', ({ markdownThroughEditor }) => {
		const entry = '[some other text](https://example.org (preview))'
		expect(markdownThroughEditor(entry)).toBe(entry)
	})

	test('front matter', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('---\nhello: world\n---')).toBe('---\nhello: world\n---')
		expect(markdownThroughEditor('---\n---')).toBe('---\n---')
		expect(markdownThroughEditor('---\nhello: world\n\n---')).toBe('---\nhello: world\n\n---')
		expect(markdownThroughEditor('---\nhello: world\n\n\n---\n\ntext')).toBe('---\nhello: world\n\n\n---\n\ntext')
	})

	test('mentions', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('@[username](mention://user/id)')).toBe('@[username](mention://user/id)')
		expect(markdownThroughEditor('pretext @[username](mention://user/id) posttext')).toBe('pretext @[username](mention://user/id) posttext')
	})

	test('details', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('<details>\n<summary>**summary**</summary>\n* list\n\n</details>\n')).toBe('<details>\n<summary>**summary**</summary>\n* list\n\n</details>\n')
		expect(markdownThroughEditor('<details open>\n<summary>summary</summary>\ncontent\n\n</details>\n')).toBe('<details open>\n<summary>summary</summary>\ncontent\n\n</details>\n')
	})

	test('nested details', ({ markdownThroughEditor }) => {
		expect(markdownThroughEditor('<details>\n<summary>summary</summary>\n* list\n\n<details>\n<summary>summary</summary>\ncontent\n\n</details>\n\n</details>\n')).toBe('<details>\n<summary>summary</summary>\n* list\n\n<details>\n<summary>summary</summary>\ncontent\n\n</details>\n\n</details>\n')
	})
})

describe('Markdown serializer from html', () => {
	test('ul', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<ul data-bullet="*"><li>1</li><li>2</li></ul>')).toBe('* 1\n* 2')
		expect(markdownThroughEditorHtml('<ul data-bullet="-"><li>1</li><li>2</li></ul>')).toBe('- 1\n- 2')
	})
	test('paragraph', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<p>hello</p><p>world</p>')).toBe('hello\n\nworld')
	})
	test('empty paragraphs', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<p>hello</p><p></p><p>world</p>')).toBe('hello\n\nworld')
		expect(markdownThroughEditorHtml('<p>hello</p><p></p><p></p>')).toBe('hello')
		expect(markdownThroughEditorHtml('<ul><li><p>a</p><p></p></li></ul>')).toBe('- a')
		expect(markdownThroughEditorHtml('<blockquote><p>a</p><p></p></blockquote>')).toBe('> a')
	})
	test('hard line breaks', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<p>hard<br />break</p>')).toBe('hard  \nbreak')
		expect(markdownThroughEditorHtml('<p>hard<br>break</p>')).toBe('hard  \nbreak')
		expect(markdownThroughEditorHtml('<p>soft\nbreak</p>')).toBe('soft\nbreak')
	})
	test('links', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<a href="foo">test</a>')).toBe('[test](foo)')
	})
	test('images', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<img src="image" alt="description" />')).toBe('![description](image)')
		expect(markdownThroughEditorHtml('<p><img src="image" alt="description" /></p>')).toBe('![description](image)')
		expect(markdownThroughEditorHtml('<p>text<img src="image" alt="description" />moretext</p>')).toBe('text![description](image)moretext')
	})

	test('callouts', ({ markdownThroughEditorHtml }) => {
		typesAvailable.forEach((type) => {
			expect(markdownThroughEditorHtml(`<div data-callout="${type}" class="callout callout-${type}"><p>!${type}!</p>just do it<p></p></div>`)).toBe(`::: ${type}\n!${type}!\n\njust do it\n\n:::`)
			expect(markdownThroughEditorHtml(`<p class="callout ${type}">!${type}!</p>`)).toBe(`::: ${type}\n!${type}!\n\n:::`)
		})
	})
	test('callouts with handbook classes', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<p class="callout warning">!warning!</p>')).toBe('::: warn\n!warning!\n\n:::')
	})

	test('table', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<table><tbody><tr><th>greetings</th></tr><tr><td>hello</td></tr></tbody></table>')).toBe('| greetings |\n|-----------|\n| hello     |\n')
	})

	test('table cell escaping', ({ markdownThroughEditorHtml }) => {
		// while '|' has no special meaning in commonmark is has to be escaped for GFM tables
		expect(markdownThroughEditorHtml('<table><tr><th>greetings</th></tr><tr><td>hello | hallo</td></tr></table>')).toBe('| greetings      |\n|----------------|\n| hello \\| hallo |\n')
	})

	test('table pastes (#2708)', ({ editor, serializeMarkdown }) => {
		// emulate a paste by using insert content
		editor.commands.insertContent('<table><tbody><tr><th>greetings</th></tr><tr><td>hello</td></tr></tbody></table>')
		// while '|' has no special meaning in commonmark is has to be escaped for GFM tables
		expect(serializeMarkdown()).toBe('| greetings |\n|-----------|\n| hello     |\n')
	})

	test('front matter', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<pre id="frontmatter"><code>some: value</code></pre><h1>Heading</h1>')).toBe('---\nsome: value\n---\n\n# Heading')
		// Test --- within front matter is allowed
		expect(markdownThroughEditorHtml('<pre id="frontmatter"><code>---</code></pre><h1>Heading</h1>')).toBe('----\n---\n----\n\n# Heading')
	})

	test('mentions', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<span class="mention" data-label="username" data-type="user" data-id="id">username</span>')).toBe('@[username](mention://user/id)')
		expect(markdownThroughEditorHtml('<span class="mention" data-label="whitespace user" data-type="user" data-id="whitespace user">whitespace user</span>')).toBe('@[whitespace user](mention://user/whitespace%20user)')
		expect(markdownThroughEditorHtml('pretext <span class="mention" data-label="username" data-type="user" data-id="id">username</span> posttext')).toBe('pretext @[username](mention://user/id) posttext')
	})

	test('details', ({ markdownThroughEditorHtml }) => {
		expect(markdownThroughEditorHtml('<details><summary><strong>summary</strong></summary><pre>code</pre></details>')).toBe('<details>\n<summary>**summary**</summary>\n```\ncode\n```\n\n</details>\n')
	})

	test('math (content following math stays, #8654)', ({ markdownThroughEditor }) => {
		const mathAndContent
			= 'Content above\n\n$$\n\\sum_{i=1}^n i = \\frac{n(n+1)}{2}\n$$\n\nContent below'
		expect(markdownThroughEditor(mathAndContent)).toBe(mathAndContent)
	})
})

describe('Trailing nodes', () => {
	test('No extra transaction is added after loading', ({ editor, serializeMarkdown }) => {
		const source = '# My heading\n\n* test\n* test2'
		editor.commands.setContent(markdownit.render(source))

		const jsonBefore = editor.getJSON()

		// Focus triggers a transaction which is adding the trailing node
		// this pushes a step through the collaboration plugin
		// Resulting markdown will not contain the trailing paragraph so everytime the editor instance is created from the html, this transaction gets dispatched
		editor.commands.focus()

		const jsonAfter = editor.getJSON()
		expect(jsonAfter).toStrictEqual(jsonBefore)

		expect(serializeMarkdown()).toBe(source)
	})
})
