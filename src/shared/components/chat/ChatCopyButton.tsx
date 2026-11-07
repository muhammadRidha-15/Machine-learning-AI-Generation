import { useEffect, useRef, useState } from 'react'
import { LuCheck, LuCopy } from 'react-icons/lu'
import { Button } from '../ui'
import { useNotificationStore } from '../../../features/notifications/stores/notificationStore'

interface ChatCopyButtonProps {
  text: string
  label: string
  resetKey?: string
  className?: string
}

export function ChatCopyButton({ text, label, resetKey = text, className = '' }: ChatCopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(false)
  const textRef = useRef(text)
  const resetKeyRef = useRef(resetKey)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
    }
  }, [])

  useEffect(() => {
    textRef.current = text
    resetKeyRef.current = resetKey
    setCopied(false)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    timeoutRef.current = null
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
    }
  }, [text, resetKey])

  const handleCopy = async () => {
    try {
      const clipboard = navigator.clipboard
      if (!clipboard?.writeText) throw new Error('Clipboard tidak tersedia')
      await clipboard.writeText(text)
      if (!mountedRef.current || textRef.current !== text || resetKeyRef.current !== resetKey) return

      setCopied(true)
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
      timeoutRef.current = setTimeout(() => {
        setCopied(false)
        timeoutRef.current = null
      }, 1800)
    } catch {
      if (!mountedRef.current || textRef.current !== text || resetKeyRef.current !== resetKey) return
      useNotificationStore.getState().addToast({
        level: 'error',
        title: 'Gagal Menyalin',
        message: `Tidak dapat menyalin ${label.toLowerCase()}. Periksa izin clipboard lalu coba lagi.`,
      })
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      onClick={handleCopy}
      aria-label={copied ? `${label} berhasil disalin` : label}
      title={copied ? `${label} berhasil disalin` : label}
      className={`!gap-1.5 !rounded-md !px-2 !py-1 text-text-secondary hover:!text-primary focus-visible:!ring-2 focus-visible:!ring-primary ${className}`}
    >
      {copied ? <LuCheck aria-hidden="true" className="size-3.5 text-primary" /> : <LuCopy aria-hidden="true" className="size-3.5" />}
      <span className="sr-only" aria-live="polite">{copied ? 'Berhasil disalin' : label}</span>
    </Button>
  )
}
