import { describe, expect, it, vi } from 'vitest'
import MarkdownIt from 'markdown-it'
import { renderMarkdown, renderMarkdownToHtml, SimpleLRUCache } from './markdown'

describe('renderMarkdownToHtml', () => {
  it('renders headings, lists, inline code and fenced code', () => {
    const html = renderMarkdownToHtml('# One\n## Two\n### Three\n\n- a\n- b\n\n1. first\n2. second\n\n`inline`\n\n```python\nprint(1)\n```')
    expect(html).toContain('<h1>One</h1>')
    expect(html).toContain('<h2>Two</h2>')
    expect(html).toContain('<h3>Three</h3>')
    expect(html).toContain('<ul>\n<li>a</li>\n<li>b</li>\n</ul>')
    expect(html).toContain('<ol>\n<li>first</li>\n<li>second</li>\n</ol>')
    expect(html).toContain('<code>inline</code>')
    expect(html).toContain('<pre><code class="language-python">print(1)\n</code></pre>')
  })

  it('escapes raw HTML and rejects unsafe links', () => {
    const html = renderMarkdownToHtml('<script>alert(1)</script> <iframe onload="alert(1)"></iframe> <b>bold</b>\n\n[bad](javascript:alert(1))')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;iframe onload=&quot;alert(1)&quot;&gt;')
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('href="javascript:')
  })

  it.each([
    ['image', '<img src=x onerror="alert(1)">', 'img'],
    ['SVG', '<svg onload="alert(1)">', 'svg'],
  ])('escapes a raw %s with an event handler', (_name, input, selector) => {
    const html = renderMarkdownToHtml(input)
    expect(html).toContain(input.replace('<', '&lt;').replace('>', '&gt;').replace(/"/g, '&quot;'))
    const container = document.createElement('div')
    container.innerHTML = html
    expect(container.querySelector(selector)).toBeNull()
    expect(container.textContent).toContain(input)
  })

  it('does not render a data URI as a link', () => {
    const input = '[evil](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)'
    const container = document.createElement('div')
    container.innerHTML = renderMarkdownToHtml(input)
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain(input)
  })

  it('linkifies URLs, converts line breaks, and leaves quotes unchanged', () => {
    const html = renderMarkdownToHtml('"Hello"\nhttps://example.com')
    expect(html).toContain('&quot;Hello&quot;<br>')
    expect(html).toContain('<a href="https://example.com">https://example.com</a>')
    expect(renderMarkdown('**bold**')).toBe(renderMarkdownToHtml('**bold**'))
  })

  it('does not parse repeated text again, including empty output', () => {
    const spy = vi.spyOn(MarkdownIt.prototype, 'render')
    try {
      renderMarkdownToHtml('unique cache test input')
      renderMarkdownToHtml('unique cache test input')
      renderMarkdownToHtml('')
      renderMarkdownToHtml('')
      expect(spy).toHaveBeenCalledTimes(2)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('SimpleLRUCache', () => {
  it('evicts the least recently accessed key and refreshes updates', () => {
    const cache = new SimpleLRUCache<string, number>(2)
    cache.set('a', 1)
    cache.set('b', 2)
    expect(cache.get('a')).toBe(1)
    cache.set('c', 3)
    expect(cache.get('b')).toBeUndefined()
    cache.set('a', 4)
    cache.set('d', 5)
    expect(cache.get('c')).toBeUndefined()
    expect(cache.get('a')).toBe(4)
    cache.clear()
    expect(cache.get('a')).toBeUndefined()
  })

  it('holds 512 entries by default and handles undefined keys and values', () => {
    const cache = new SimpleLRUCache<number | undefined, number | undefined>()
    cache.set(undefined, undefined)
    for (let i = 0; i < 511; i++) cache.set(i, i)
    cache.get(undefined)
    cache.set(511, 511)
    expect(cache.get(0)).toBeUndefined()
    expect(cache.get(511)).toBe(511)
    expect(cache.get(510)).toBe(510)
  })

  it('rejects invalid capacities', () => {
    expect(() => new SimpleLRUCache(0)).toThrow(RangeError)
    expect(() => new SimpleLRUCache(1.5)).toThrow(RangeError)
  })
})
