import { createElement, useMemo, type ReactNode } from 'react'
import { renderMarkdownToHtml } from '../../utils/markdown'
import { ChatCopyButton } from './ChatCopyButton'

const supportedElements = new Set([
  'a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img', 'li', 'ol', 'p', 'pre', 's', 'strong', 'ul',
])

function renderNode(node: Node, key: string, nextCodeBlock: () => number, messageKey: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (!(node instanceof HTMLElement)) return null

  const tagName = node.tagName.toLowerCase()
  const children = Array.from(node.childNodes).map((child, index) =>
    renderNode(child, `${key}-${index}`, nextCodeBlock, messageKey)
  )

  if (tagName === 'pre') {
    const code = node.querySelector('code')
    const languageClass = code?.getAttribute('class')
    const content = code?.textContent ?? node.textContent ?? ''
    const blockNumber = nextCodeBlock()

    return (
      <div key={key} className="my-2.5 min-w-0">
        <pre className="!my-0 min-w-0">
          <code className={languageClass ?? undefined}>{content}</code>
        </pre>
        <div className="mt-1 flex justify-end">
          <ChatCopyButton text={content} resetKey={`${messageKey}:${blockNumber}`} label={`Salin blok kode ${blockNumber}`} />
        </div>
      </div>
    )
  }

  if (!supportedElements.has(tagName)) return <>{children}</>

  const props: Record<string, string | number> = { key }
  for (const attribute of Array.from(node.attributes)) {
    if (attribute.name === 'class') props.className = attribute.value
    else if (attribute.name === 'href' || attribute.name === 'src' || attribute.name === 'alt' || attribute.name === 'title' || attribute.name === 'target' || attribute.name === 'rel') {
      props[attribute.name] = attribute.value
    } else if (attribute.name === 'start' && tagName === 'ol') {
      const start = Number(attribute.value)
      if (Number.isInteger(start)) props.start = start
    }
  }

  return createElement(tagName, props, ...children)
}

interface CopyableMarkdownProps {
  content: string
}

export function CopyableMarkdown({ content }: CopyableMarkdownProps) {
  const markdownNodes = useMemo(() => {
    const document = new DOMParser().parseFromString(renderMarkdownToHtml(content), 'text/html')
    let codeBlockCount = 0
    const nextCodeBlock = () => ++codeBlockCount
    return Array.from(document.body.childNodes).map((node, index) =>
      renderNode(node, `markdown-${index}`, nextCodeBlock, content)
    )
  }, [content])

  return (
    <div className="chat-md-body">{markdownNodes}</div>
  )
}
