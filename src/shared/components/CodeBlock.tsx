import { useState } from 'react'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { LuCopy, LuCheck } from 'react-icons/lu'

interface CodeBlockProps {
  code: string
  language?: string
  showLineNumbers?: boolean
  title?: string
}

export function CodeBlock({ 
  code, 
  language = 'python', 
  showLineNumbers = true,
  title 
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div style={{
      position: 'relative',
      borderRadius: 'var(--radius-md)',
      border: '1px solid var(--color-border)',
      overflow: 'hidden',
      backgroundColor: '#1e1e1e',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '8px 12px',
        backgroundColor: '#2d2d30',
        borderBottom: '1px solid #3e3e42',
      }}>
        <span style={{ 
          fontSize: '12px', 
          fontWeight: 500, 
          color: '#cccccc',
          fontFamily: 'monospace',
        }}>
          {title || `${language.toUpperCase()} Code`}
        </span>
        <button
          onClick={handleCopy}
          style={{
            padding: '4px 12px',
            borderRadius: 'var(--radius-xs)',
            border: 'none',
            backgroundColor: copied ? 'var(--color-success)' : '#3e3e42',
            color: 'white',
            fontSize: '12px',
            fontWeight: 500,
            cursor: 'pointer',
            fontFamily: 'inherit',
            transition: 'all 150ms',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          {copied ? (
            <>
              <LuCheck size={14} />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <LuCopy size={14} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Code Display */}
      <SyntaxHighlighter
        language={language}
        style={vscDarkPlus}
        showLineNumbers={showLineNumbers}
        customStyle={{
          margin: 0,
          borderRadius: 0,
          fontSize: '12px',
          padding: '16px',
          backgroundColor: '#1e1e1e',
        }}
        lineNumberStyle={{
          minWidth: '3em',
          paddingRight: '1em',
          color: '#858585',
          userSelect: 'none',
        }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  )
}
