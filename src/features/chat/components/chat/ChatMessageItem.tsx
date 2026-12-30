import { useCallback, useEffect, useRef, useState } from 'react'
import { LuCheck, LuSparkles } from 'react-icons/lu'
import type { ChatMessage, PlannedStep } from '../../../../types'
import { Button, Card } from '../../../../shared/components/ui'
import { ChatCopyButton } from '../../../../shared/components/chat/ChatCopyButton'
import { CopyableMarkdown } from '../../../../shared/components/chat/CopyableMarkdown'
import { usePipelineStore } from '../../../../stores/pipeline'

const PYTHON_LANGUAGES = new Set(['python', 'py'])

interface ChatMessageItemProps {
  message: ChatMessage
}

export function ChatMessageItem({ message }: ChatMessageItemProps) {
  const isUser = message.role === 'user'
  const plannedSteps = usePipelineStore((state) => state.plannedSteps)
  const applyChatCodeToStep = usePipelineStore((state) => state.applyChatCodeToStep)
  const [applyingBlock, setApplyingBlock] = useState<number | null>(null)
  const [appliedBlocks, setAppliedBlocks] = useState<number[]>([])
  const [blockErrors, setBlockErrors] = useState<Record<number, string>>({})
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const relatedStepId = message.related_step_id ?? null
  const relatedStep: PlannedStep | null =
    message.role === 'assistant' && relatedStepId
      ? plannedSteps.find((step) => step.id === relatedStepId) ?? null
      : null
  const relatedStepTypeEligible =
    relatedStep !== null &&
    relatedStep.step_type !== 'load_data' &&
    relatedStep.render_mode !== 'template'
  const isApplyStatus = relatedStep?.status === 'failed' || relatedStep?.status === 'pending'
  const canApplyCode = relatedStepTypeEligible && isApplyStatus
  const hasCodeActions = relatedStepTypeEligible && (canApplyCode || appliedBlocks.length > 0)

  useEffect(() => {
    if (relatedStep?.status === 'failed') {
      setAppliedBlocks([])
      setBlockErrors({})
      setApplyingBlock(null)
    }
  }, [relatedStep?.id, relatedStep?.status])

  const handleApply = useCallback(async (blockNumber: number, code: string) => {
    if (!relatedStep || !isApplyStatus || applyingBlock !== null || appliedBlocks.includes(blockNumber)) return
    setApplyingBlock(blockNumber)
    setBlockErrors((prev) => {
      if (!(blockNumber in prev)) return prev
      const next = { ...prev }
      delete next[blockNumber]
      return next
    })
    const result = await applyChatCodeToStep(relatedStep.id, code)
    if (!mountedRef.current) return
    if (result.success) {
      setAppliedBlocks((prev) => (prev.includes(blockNumber) ? prev : [...prev, blockNumber]))
    } else {
      setBlockErrors((prev) => ({
        ...prev,
        [blockNumber]: result.error || 'Gagal menerapkan kode ke StepCard.',
      }))
    }
    setApplyingBlock(null)
  }, [relatedStep, isApplyStatus, applyingBlock, appliedBlocks, applyChatCodeToStep])

  const renderCodeActions = useCallback(
    (code: string, language: string | null, blockNumber: number) => {
      if (!relatedStepTypeEligible || !relatedStep) return null
      const isApplied = appliedBlocks.includes(blockNumber)
      if (!isApplied && !isApplyStatus) return null
      if (!language || !PYTHON_LANGUAGES.has(language.toLowerCase())) return null
      const isApplying = applyingBlock === blockNumber
      const error = blockErrors[blockNumber]
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {isApplied ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled
              leftIcon={<LuCheck aria-hidden="true" size={13} className="text-primary" />}
              className="!gap-1.5 !rounded-md !px-2 !py-1 text-primary"
            >
              Diterapkan
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              isLoading={isApplying}
              disabled={applyingBlock !== null}
              leftIcon={<LuSparkles aria-hidden="true" size={13} />}
              onClick={() => { void handleApply(blockNumber, code) }}
              className="!gap-1.5 !rounded-md !px-2 !py-1"
            >
              Terapkan ke StepCard
            </Button>
          )}
          {error && (
            <span role="alert" className="max-w-full break-words text-xs text-error">
              {error}
            </span>
          )}
        </div>
      )
    },
    [relatedStepTypeEligible, relatedStep, isApplyStatus, appliedBlocks, applyingBlock, blockErrors, handleApply],
  )

  return (
    <div className={`max-w-[88%] min-w-0 ${isUser ? 'self-end' : 'self-start'}`}>
      {!isUser && <div className="mb-1 pl-0.5 text-xs text-text-tertiary">AI Assistant</div>}
      {isUser ? (
        <div className="flex flex-col items-end gap-0.5">
          <Card className="!rounded-[12px_12px_2px_12px] !border-0 !bg-primary px-3.5 py-2 text-[13px] leading-[1.55] text-white whitespace-pre-wrap break-words">
            {message.content}
          </Card>
          <ChatCopyButton text={message.content} label="Salin pesan" />
        </div>
      ) : (
        <div className="flex flex-col items-start gap-0.5">
          <Card className="!rounded-[2px_12px_12px_12px] !bg-ground px-3.5 py-2.5 text-text-primary">
            <CopyableMarkdown
              content={message.content}
              renderCodeActions={hasCodeActions ? renderCodeActions : undefined}
            />
          </Card>
          <ChatCopyButton text={message.content} label="Salin pesan" />
        </div>
      )}
    </div>
  )
}
