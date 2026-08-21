import { useEffect, useRef, useState } from 'react'
import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { EditorState, Compartment } from '@codemirror/state'
import { python } from '@codemirror/lang-python'
import { oneDark } from '@codemirror/theme-one-dark'
import { autocompletion, acceptCompletion } from '@codemirror/autocomplete'
import { indentWithTab } from '@codemirror/commands'
import { LuCopy, LuCheck } from 'react-icons/lu'
import './PythonEditor.css'

export interface PythonEditorProps {
  code: string
  isEditing: boolean
  onChange?: (code: string) => void
}

export function PythonEditor({ code, isEditing, onChange }: PythonEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const readOnlyCompartmentRef = useRef<Compartment>(new Compartment())
  const editableCompartmentRef = useRef<Compartment>(new Compartment())
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    const currentCode = viewRef.current ? viewRef.current.state.doc.toString() : code
    await navigator.clipboard.writeText(currentCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  useEffect(() => {
    if (!containerRef.current) return

    const readOnlyComp = readOnlyCompartmentRef.current
    const editableComp = editableCompartmentRef.current

    const state = EditorState.create({
      doc: code,
      extensions: [
        basicSetup,
        python(),
        oneDark,
        autocompletion(),
        keymap.of([
          {
            key: 'Tab',
            run: acceptCompletion,
          },
          indentWithTab,
        ]),
        readOnlyComp.of(EditorState.readOnly.of(!isEditing)),
        editableComp.of(EditorView.editable.of(isEditing)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && onChangeRef.current) {
            onChangeRef.current(update.state.doc.toString())
          }
        }),
        EditorState.tabSize.of(4),
      ],
    })

    const view = new EditorView({
      state,
      parent: containerRef.current,
    })

    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return

    view.dispatch({
      effects: [
        readOnlyCompartmentRef.current.reconfigure(EditorState.readOnly.of(!isEditing)),
        editableCompartmentRef.current.reconfigure(EditorView.editable.of(isEditing)),
      ],
    })

    if (isEditing) {
      view.focus()
    }
  }, [isEditing])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return

    const currentDoc = view.state.doc.toString()
    if (code !== currentDoc) {
      view.dispatch({
        changes: {
          from: 0,
          to: currentDoc.length,
          insert: code,
        },
      })
    }
  }, [code])

  return (
    <div
      className={`python-editor-container ${isEditing ? 'edit-mode' : 'preview-mode'}`}
    >
      {!isEditing && (
        <button
          type="button"
          className="python-editor-copy-btn"
          onClick={handleCopy}
          title="Salin kode"
        >
          {copied ? (
            <>
              <LuCheck size={13} color="#98c379" />
              <span style={{ color: '#98c379' }}>Copied</span>
            </>
          ) : (
            <>
              <LuCopy size={13} />
              <span>Copy</span>
            </>
          )}
        </button>
      )}
      <div ref={containerRef} />
    </div>
  )
}
