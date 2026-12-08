const blocks = new Set(['P', 'DIV', 'BR', 'LI', 'UL', 'OL', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'TD', 'HR'])
const hidden = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'SVG'])

/** Read feed markup in an inert template; only plain text reaches the UI. */
export function previewText(value: string | undefined, limit = 120): string {
  let text = value || ''
  // Some feeds escape the entire HTML fragment, occasionally more than once.
  for (let pass = 0; pass < 3; pass++) {
    const template = document.createElement('template')
    template.innerHTML = text
    const read = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent || ''
      if (node instanceof Element && hidden.has(node.tagName)) return ''
      const content = Array.from(node.childNodes, read).join('')
      return node instanceof Element && blocks.has(node.tagName) ? ` ${content} ` : content
    }
    const next = read(template.content).replace(/\s+/g, ' ').trim()
    if (next === text) break
    text = next
    if (!/<\/?[a-z][^>]*>|&(?:lt|gt|amp|quot|apos|nbsp|#\d+|#x[\da-f]+);/i.test(text)) break
  }
  const chars = Array.from(text)
  return chars.slice(0, limit).join('') + (chars.length > limit ? '…' : '')
}
