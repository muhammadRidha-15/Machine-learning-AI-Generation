# DEC-017 — Code Display with react-syntax-highlighter

**Date:** 2026-08-15
**Status:** ✅ Accepted
**Milestone:** M2.9

---

## Context

Current code display menggunakan plain `<pre><code>` tanpa syntax highlighting:
- Python code tampil hitam-putih (terminal style)
- No line numbers
- No copy functionality
- Poor readability untuk long scripts

**Target:** VS Code / Jupyter Notebook style code display dengan:
- Syntax highlighting (keywords, strings, comments dengan warna berbeda)
- Line numbers
- Copy button dengan feedback
- Dark mode compatible

---

## Decision

**Use `react-syntax-highlighter` dengan Prism engine dan VS Code Dark+ theme.**

Library: https://github.com/react-syntax-highlighter/react-syntax-highlighter

---

## Rationale

### Why react-syntax-highlighter?

**Pros:**
- ✅ Read-only display optimized (tidak perlu full editor)
- ✅ Multiple syntax engine support (Prism, Highlight.js)
- ✅ 100+ built-in themes (VS Code, Jupyter, GitHub, etc.)
- ✅ Line numbers support out-of-box
- ✅ Lightweight (30-40KB gzipped dengan 1 theme)
- ✅ React component API (simple integration)
- ✅ Customizable styling
- ✅ Works in Tauri desktop app (no SSR issues)

**Alternatives Considered:**

| Library | Pros | Cons | Verdict |
|---------|------|------|---------|
| **react-syntax-highlighter** | Simple, lightweight, read-only optimized | Not editable | ✅ **Selected** |
| Monaco Editor | Full VS Code editor, editing support | 2MB+ bundle, overkill for read-only | ❌ Too heavy |
| CodeMirror 6 | Modern, extensible, good performance | More complex setup, editing-focused | ❌ Overkill |
| Prism.js (vanilla) | Very lightweight (<10KB) | Manual React integration, more work | ❌ Reinventing wheel |
| Highlight.js | Simple, auto-detect language | No React wrapper, manual integration | ❌ More work |

---

## Implementation

### Installation

```bash
npm install react-syntax-highlighter
npm install --save-dev @types/react-syntax-highlighter
```

Bundle size impact: ~35KB gzipped (Prism engine + 1 theme)

### Component Pattern

```tsx
// src/shared/components/CodeBlock.tsx
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism'

export function CodeBlock({ code, language = 'python', showLineNumbers = true }) {
  return (
    <SyntaxHighlighter
      language={language}
      style={vscDarkPlus}
      showLineNumbers={showLineNumbers}
      customStyle={{
        borderRadius: '8px',
        fontSize: '13px',
        padding: '16px',
      }}
    >
      {code}
    </SyntaxHighlighter>
  )
}
```

### Theme Selection

**Selected Theme:** `vscDarkPlus` (VS Code Dark+)

**Why:**
- ✅ Most familiar for developers
- ✅ High contrast for readability
- ✅ Similar to Jupyter dark theme
- ✅ Matches MLFlow Studio dark mode aesthetic
- ✅ Sage green color scheme compatible

**Alternative Themes Considered:**
- `dracula` — Good contrast, but purple-heavy (doesn't match brand)
- `tomorrow` — Clean, but light theme (not dark mode)
- `a11yDark` — Accessibility-optimized (good alternative)
- `nord` — Nice aesthetic, but blue-heavy

**Future:** Theme selector dapat ditambahkan di M6 (Settings → Code Display Theme)

---

## Features

### 1. Syntax Highlighting

**Languages Supported:**
- Python (primary use case)
- JSON (untuk AI responses, config files)
- SQL (untuk database queries)
- Bash (untuk command examples)

**Syntax Elements:**
- Keywords (def, class, if, for) → Blue
- Strings ("...", '...') → Green
- Numbers (123, 4.56) → Orange
- Comments (# ...) → Gray
- Functions/methods → Yellow
- Operators (+, -, =, ==) → Purple

### 2. Line Numbers

```tsx
<SyntaxHighlighter
  showLineNumbers={true}
  lineNumberStyle={{
    minWidth: '3em',
    paddingRight: '1em',
    color: '#858585',
    userSelect: 'none',  // Cannot select line numbers
  }}
>
  {code}
</SyntaxHighlighter>
```

### 3. Copy Button

```tsx
const [copied, setCopied] = useState(false)

const handleCopy = async () => {
  await navigator.clipboard.writeText(code)
  setCopied(true)
  setTimeout(() => setCopied(false), 2000)
}

<button onClick={handleCopy}>
  {copied ? <Check size={16} /> : <Copy size={16} />}
  {copied ? 'Copied!' : 'Copy'}
</button>
```

### 4. Custom Styling

```tsx
customStyle={{
  margin: 0,
  borderRadius: '8px',
  fontSize: '13px',
  padding: '16px',
  backgroundColor: '#1e1e1e',  // VS Code dark background
}}
```

---

## Usage Examples

### Basic Usage

```tsx
import { CodeBlock } from '@/shared/components/CodeBlock'

<CodeBlock code={pythonScript} />
```

### With Title

```tsx
<CodeBlock 
  code={pythonScript} 
  language="python"
  title="Data Preprocessing Script"
/>
```

### Without Line Numbers

```tsx
<CodeBlock 
  code={jsonConfig} 
  language="json"
  showLineNumbers={false}
/>
```

---

## Performance Considerations

### Bundle Size
- Prism engine: ~25KB gzipped
- VS Code Dark+ theme: ~8KB gzipped
- Component code: ~2KB gzipped
- **Total: ~35KB gzipped**

### Lazy Loading (Future Optimization)

```tsx
// M6: Lazy load untuk large code blocks
import { lazy, Suspense } from 'react'

const CodeBlock = lazy(() => import('./CodeBlock'))

<Suspense fallback={<div>Loading...</div>}>
  <CodeBlock code={code} />
</Suspense>
```

### Virtualization (Future Optimization)

```tsx
// M6: Virtual scrolling untuk very long scripts (>1000 lines)
// Use react-window + custom line renderer
```

---

## Accessibility

### Keyboard Navigation
- Tab navigation to copy button
- Arrow keys scroll code block
- Enter/Space triggers copy

### Screen Reader Support
- Code announced as "code block"
- Line numbers not announced (aria-hidden)
- Copy button has aria-label

### Color Contrast
- VS Code Dark+ theme has WCAG AA contrast ratios
- Text: #d4d4d4 on #1e1e1e (contrast ratio 12:1)
- Comments: #6a9955 on #1e1e1e (contrast ratio 4.8:1)

---

## Testing Strategy

### Unit Tests (Future M6)
```tsx
describe('CodeBlock', () => {
  it('renders code with syntax highlighting', () => {
    render(<CodeBlock code="def hello():\n  print('world')" />)
    expect(screen.getByText('def')).toHaveClass('token keyword')
  })

  it('copies code to clipboard', async () => {
    const { getByText } = render(<CodeBlock code="test" />)
    await userEvent.click(getByText('Copy'))
    expect(await navigator.clipboard.readText()).toBe('test')
  })
})
```

### Visual Tests
- ✅ Line numbers aligned correctly
- ✅ Syntax colors match VS Code
- ✅ Copy button positioned correctly
- ✅ Dark mode no white backgrounds
- ✅ Long code scrolls properly

---

## Trade-offs

**Benefits:**
- Massively improved code readability
- Professional appearance (VS Code quality)
- Copy button increases productivity
- Line numbers help reference specific lines
- Future-proof (can add more features)

**Costs:**
- Bundle size +35KB gzipped
- Dependency added
- Slight rendering overhead (syntax parsing)

**Verdict:** Benefits far outweigh costs. 35KB acceptable untuk dramatic UX improvement.

---

## Future Enhancements (M6)

### 1. Theme Selector
```tsx
// Settings modal
<select>
  <option value="vscDarkPlus">VS Code Dark+</option>
  <option value="dracula">Dracula</option>
  <option value="github">GitHub Dark</option>
</select>
```

### 2. Diff View
```tsx
// Show changes saat regenerate script
<CodeBlock 
  code={oldCode} 
  diffWith={newCode} 
  highlightChanges
/>
```

### 3. "Open in Editor" Button
```tsx
// Launch external editor (VS Code, PyCharm)
<button onClick={() => openInEditor(code)}>
  Open in VS Code
</button>
```

### 4. Inline Error Highlighting
```tsx
// Highlight syntax errors dari Python AST validation
<CodeBlock 
  code={code} 
  errors={[{ line: 5, message: "IndentationError" }]}
/>
```

---

## Related Decisions

- DEC-016: Lucide React for icons (Copy button icons)
- DEC-018: JSON parse error fix (related to code generation)

---

## References

- react-syntax-highlighter: https://github.com/react-syntax-highlighter/react-syntax-highlighter
- Prism themes: https://github.com/PrismJS/prism-themes
- VS Code themes: https://github.com/microsoft/vscode/tree/main/extensions/theme-defaults/themes
- WCAG Contrast Guidelines: https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html
