// Markdown constructs supported alongside the existing TeX document syntax.
export const MARKDOWN_IMAGE = /^!\[([^\]\n]*)\]\([ \t]*(?:<([^>\n]+)>|([^\s()]+))(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?[ \t]*\)/

export function markdownFence(source: string, start: number) {
  const opening = /^[ \t]{0,3}(\x60{3,}|~{3,})[^\n]*\n/.exec(source.slice(start))
  if (!opening) return
  const from = start + opening[0].length
  const marker = opening[1]
  const closing = new RegExp('^[ \\t]{0,3}' + marker[0] + '{' + marker.length + ',}[ \\t]*$', 'gm')
  closing.lastIndex = from
  const match = closing.exec(source)
  return {
    code: source.slice(from, match?.index ?? source.length).replace(/\n$/, ''),
    end: match ? closing.lastIndex : source.length,
  }
}

function splitRow(line: string): string[] | undefined {
  const cells: string[] = []
  let start = 0
  let hasPipe = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    const image = ch === '!' ? MARKDOWN_IMAGE.exec(line.slice(i)) : null
    if (image) {
      i += image[0].length - 1
      continue
    }
    const delimiter = ch === '$' || ch === '\x60' ? ch
      : line.startsWith('\\(', i) ? '\\)' : line.startsWith('\\[', i) ? '\\]' : ''
    if (delimiter) {
      let end = i + (delimiter === '\\)' ? 2 : 1)
      while (end < line.length && !line.startsWith(delimiter, end)) {
        end += line[end] === '\\' ? 2 : 1
      }
      if (end < line.length) {
        i = end + delimiter.length - 1
        continue
      }
    }
    if (ch === '\\') {
      i++
    } else if (ch === '|') {
      hasPipe = true
      cells.push(line.slice(start, i).trim())
      start = i + 1
    }
  }
  if (!hasPipe) return
  cells.push(line.slice(start).trim())
  if (line.trimStart().startsWith('|')) cells.shift()
  if (!cells.at(-1) && line.trimEnd().endsWith('|') && start === line.trimEnd().length) cells.pop()
  return cells
}

export type CellAlignment = 'left' | 'center' | 'right'

export function markdownTable(source: string, start: number) {
  const headerEnd = source.indexOf('\n', start)
  if (headerEnd < 0) return
  const header = splitRow(source.slice(start, headerEnd))
  if (!header?.length) return
  const next = source.indexOf('\n', headerEnd + 1)
  let end = next < 0 ? source.length : next
  const separator = splitRow(source.slice(headerEnd + 1, end))
  if (separator?.length !== header.length || !separator.every(cell => /^:?-+:?$/.test(cell))) return
  const align: CellAlignment[] = separator.map(cell =>
    cell.endsWith(':') ? (cell.startsWith(':') ? 'center' : 'right') : 'left')
  const rows: string[][] = []
  while (end < source.length) {
    const next = source.indexOf('\n', end + 1)
    const rowEnd = next < 0 ? source.length : next
    const row = splitRow(source.slice(end + 1, rowEnd))
    if (!row) break
    rows.push(Array.from({ length: header.length }, (_, i) => row[i] ?? ''))
    end = rowEnd
  }
  return { header, align, rows, end }
}
