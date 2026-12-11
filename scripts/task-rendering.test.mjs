import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import katex from 'katex'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
after(() => vite.close())
const { parseLatex } = await vite.ssrLoadModule('/src/utils/latex.ts')
const { default: TasksViewer } = await vite.ssrLoadModule('/src/components/TasksViewer/TasksViewer.tsx')
const { default: LatexDocument } = await vite.ssrLoadModule('/src/components/LatexDocument/LatexDocument.tsx')
const { FiguresContext } = await vite.ssrLoadModule('/src/components/LatexDocument/FiguresContext.ts')

test('Markdown table keeps headers, alignment, escaped pipes, percent, code and math', () => {
  const source = [
    'Условие',
    '| Случай | $x^2$ | Граф |',
    '| :--- | ---: | :---: |',
    '| A & B \\| 50% | $|x|+\\frac{1}{2}$ | ![A|B](graph.svg) |',
    '| \`a | b\` | \\(a|b\\) |',
    '',
    'После таблицы',
  ].join('\n')
  const doc = parseLatex(source)
  const [, table, paragraph] = doc.blocks
  assert.equal(table.t, 'table')
  assert.deepEqual(table.header.map(cell => cell.align), ['left', 'right', 'center'])
  assert.equal(table.rows.length, 2)
  assert.deepEqual(table.rows[0][0].content, [{ t: 'text', v: 'A & B | 50%' }])
  assert.equal(table.rows[0][1].content[0].v, String.raw`|x|+\frac{1}{2}`)
  assert.equal(table.rows[1][0].content[0].v, 'a | b')
  assert.equal(table.rows[1][1].content[0].v, 'a|b')
  assert.deepEqual(table.rows[1][2].content, [])
  assert.deepEqual(doc.images, ['graph.svg'])
  assert.equal(paragraph.c[0].v, 'После таблицы')
})

test('KaTeX renders arrays, matrices, cases and conservative tabular conversions', () => {
  const source = String.raw`\[
\left\{\begin{array}{ll} x &= 1 \\ y &= 2 \end{array}\right.
\]
\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}
\begin{cases} x^2 & x \ge 0 \\ 0 & x < 0 \end{cases}
\[\begin{tabular}{c|c}\hline 1 & 2 \\ 3 & 4 \\\hline\end{tabular}\]`
  const { blocks } = parseLatex(JSON.parse(JSON.stringify(source)))
  assert.equal(blocks.length, 4)
  for (const block of blocks) {
    assert.equal(block.t, 'math')
    assert.match(katex.renderToString(block.v, { trust: false }), /<mtable/)
  }
  assert.match(blocks[3].v, /\\begin\{array\}\{c\|c\}/)
  assert.match(blocks[3].v, /1 & 2 \\\\ 3 & 4/)
})

test('complex tabular uses HTML with merged cells and math, including inside display delimiters', () => {
  const source = String.raw`\[
\begin{tabular}{p{4cm}rr}
\multicolumn{3}{c}{Текст заголовка}\\ \hline
Название & \(\left|a\right|\) & $\frac{1}{2}$\\[2pt]
Сумма \& итог & 1 & 2
\end{tabular}
\]`
  const [table] = parseLatex(source).blocks
  assert.equal(table.t, 'table')
  assert.equal(table.rows[0][0].span, 3)
  assert.equal(table.rows[0][0].align, 'center')
  assert.equal(table.rows[1][1].content[0].t, 'math')
  assert.deepEqual(table.rows[2][0].content, [{ t: 'text', v: 'Сумма & итог' }])
  assert.match(renderToStaticMarkup(createElement(LatexDocument, { source })), /<td colSpan="3"[^>]*>Текст заголовка/)
})

test('both task panels render the same table and graph attachments with role-specific answers', () => {
  const source = String.raw`| Граф | Схема |
| --- | --- |
| ![Граф](graph.svg) | ![Схема](graph.webp) |
\includegraphics{graph.png}
\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture}
![Небезопасный URL](javascript:alert)
`
  const files = ['graph.svg', 'graph.png', 'graph.webp'].map(name => ({ name, url: '/media/' + name + '?s=test' }))
  const figures = [{
    source: String.raw`\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture}`,
    url: '/media/tikz/plot.svg?s=test',
  }]
  for (const answer of ['ответ преподавателя', undefined]) {
    const panel = createElement(TasksViewer, { title: 'Задание', source, files, answer, onClose() {} })
    const html = renderToStaticMarkup(createElement(FiguresContext, { value: figures }, panel))
    assert.match(html, /<thead><tr><th.*Граф.*Схема/)
    for (const file of [...files, ...figures]) assert.ok(html.includes('src="' + file.url + '"'), file.url)
    assert.doesNotMatch(html, /src="javascript:/)
    assert.equal(html.includes('ответ преподавателя'), Boolean(answer))
  }
})

test('Markdown-looking content in code fences is preserved as code', () => {
  const fence = '\x60'.repeat(3)
  const source = [fence + 'text', 'A | B', '- | -', '5% | $x$', fence].join('\n')
  assert.deepEqual(parseLatex(source).blocks, [{ t: 'code', v: 'A | B\n- | -\n5% | $x$' }])
})

test('new web tasks preserve source numbers, Markdown structure and literal percent', () => {
  const source = '## Задание 27\n\nИз них **50%** имеют вес $x$.\n\n3. Первый пункт\n4. Второй пункт\n'
  const html = renderToStaticMarkup(createElement(LatexDocument, { source }))
  assert.match(html, /<h3[^>]*>Задание 27<\/h3>/)
  assert.match(html, /<strong>50%<\/strong>/)
  assert.match(html, /<ol[^>]*start="3"/)
  assert.match(html, /Первый пункт.*Второй пункт/)
})

test('imported PGFPlots is rendered as SVG beside Markdown text, never as a photo attachment', () => {
  const graph = String.raw`\begin{tikzpicture}
\begin{axis}[axis lines=middle,xlabel=$x$,ylabel=$y$]
\addplot[domain=-2:2,samples=50] {x^2};
\end{axis}
\end{tikzpicture}`
  const source = '## Задание 1\n\nГрафик функции\n\n' + graph
  const doc = parseLatex(source)
  const figure = doc.blocks.find(block => block.t === 'figure')
  assert.equal(figure.source, graph.replace(/\s+/g, ' ').trim())
  assert.deepEqual(doc.images, [])
  const html = renderToStaticMarkup(createElement(FiguresContext, {
    value: [{ source: figure.source, status: 'ok', url: '/media/tikz/graph.svg?s=test' }],
  }, createElement(LatexDocument, { source })))
  assert.match(html, /src="\/media\/tikz\/graph\.svg\?s=test"/)
  assert.doesNotMatch(html, /\.jpe?g/)
})
