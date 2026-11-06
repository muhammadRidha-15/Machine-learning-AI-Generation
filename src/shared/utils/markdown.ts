import MarkdownIt from 'markdown-it'

export class SimpleLRUCache<K, V> {
  private readonly entries = new Map<K, V>()

  constructor(private readonly capacity = 512) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('Cache capacity must be a positive integer')
    }
  }

  get(key: K): V | undefined {
    if (!this.entries.has(key)) return undefined
    const value = this.entries.get(key) as V
    this.entries.delete(key)
    this.entries.set(key, value)
    return value
  }

  set(key: K, value: V): void {
    if (this.entries.has(key)) {
      this.entries.delete(key)
    } else if (this.entries.size >= this.capacity) {
      const oldest = this.entries.keys().next()
      if (!oldest.done) this.entries.delete(oldest.value)
    }
    this.entries.set(key, value)
  }

  clear(): void {
    this.entries.clear()
  }
}

const parser = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false })
const cache = new SimpleLRUCache<string, string>()

export function renderMarkdownToHtml(text: string): string {
  const cached = cache.get(text)
  if (cached !== undefined) return cached
  const html = parser.render(text)
  cache.set(text, html)
  return html
}

export const renderMarkdown = renderMarkdownToHtml
