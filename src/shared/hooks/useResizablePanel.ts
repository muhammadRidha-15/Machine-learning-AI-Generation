/**
 * Custom Hook: useResizablePanel
 * Manages responsive resizable panel logic for 3-column layout
 */

import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { UI_CONSTANTS } from '../constants'

type Side = 'left' | 'right'

export function useResizablePanel() {
  const [userLeftW, setUserLeftW] = useState<number | null>(null)
  const [userRightW, setUserRightW] = useState<number | null>(null)
  const [containerWidth, setContainerWidth] = useState<number>(0)
  const [showLeft, setShowLeft] = useState(true)
  const [showRight, setShowRight] = useState(true)
  const dragging = useRef<Side | null>(null)
  const dragStart = useRef({ x: 0, width: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  // Track layout container resize
  useEffect(() => {
    if (!containerRef.current) return

    const el = containerRef.current
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect) {
          setContainerWidth(entry.contentRect.width)
        }
      }
    })

    observer.observe(el)
    setContainerWidth(el.clientWidth)

    return () => {
      observer.disconnect()
    }
  }, [])

  // Calculate effective responsive widths based on container space
  const { left: effectiveLeft, right: effectiveRight } = useMemo(() => {
    const prefLeft = userLeftW ?? UI_CONSTANTS.DEFAULT_LEFT_PANEL_WIDTH
    const prefRight = userRightW ?? UI_CONSTANTS.DEFAULT_RIGHT_PANEL_WIDTH

    if (!containerWidth || containerWidth <= 0) {
      return { left: prefLeft, right: prefRight }
    }

    const availW = Math.max(0, containerWidth - UI_CONSTANTS.ACTIVITY_BAR_WIDTH)
    const minCenter = UI_CONSTANTS.MIN_CENTER_WIDTH
    const minPanel = UI_CONSTANTS.MIN_PANEL_WIDTH

    // Single sidebar capped at 35% of available container width or MAX_PANEL_WIDTH
    const maxSingle = Math.max(minPanel, Math.min(UI_CONSTANTS.MAX_PANEL_WIDTH, Math.floor(availW * 0.35)))

    let effLeft = showLeft ? Math.min(prefLeft, maxSingle) : 0
    let effRight = showRight ? Math.min(prefRight, maxSingle) : 0

    const totalNeeded = effLeft + effRight + minCenter
    if (totalNeeded > availW) {
      const availForSidebars = Math.max(0, availW - minCenter)

      if (showLeft && showRight) {
        const sumEff = effLeft + effRight
        if (sumEff > 0) {
          const ratioLeft = effLeft / sumEff
          effLeft = Math.max(minPanel, Math.floor(availForSidebars * ratioLeft))
          effRight = Math.max(minPanel, Math.floor(availForSidebars * (1 - ratioLeft)))
        }
      } else if (showLeft) {
        effLeft = Math.max(minPanel, availForSidebars)
      } else if (showRight) {
        effRight = Math.max(minPanel, availForSidebars)
      }
    }

    return { left: effLeft, right: effRight }
  }, [userLeftW, userRightW, containerWidth, showLeft, showRight])

  const resetPanels = useCallback(() => {
    setUserLeftW(null)
    setUserRightW(null)
    setShowLeft(true)
    setShowRight(true)
  }, [])

  const toggleLeftPanel = useCallback(() => {
    setShowLeft((prev) => !prev)
  }, [])

  const toggleRightPanel = useCallback(() => {
    setShowRight((prev) => !prev)
  }, [])

  const onDividerMouseDown = useCallback(
    (side: Side) => (e: React.MouseEvent) => {
      e.preventDefault()
      dragging.current = side
      dragStart.current = {
        x: e.clientX,
        width: side === 'left' ? effectiveLeft : effectiveRight,
      }
    },
    [effectiveLeft, effectiveRight]
  )

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      if (!dragging.current || !containerRef.current) return
      const currentAvail = containerRef.current.clientWidth - UI_CONSTANTS.ACTIVITY_BAR_WIDTH
      const delta = e.clientX - dragStart.current.x

      if (dragging.current === 'left') {
        const activeRight = showRight ? effectiveRight : 0
        const maxLeftAllowed = Math.max(
          UI_CONSTANTS.MIN_PANEL_WIDTH,
          Math.min(
            UI_CONSTANTS.MAX_PANEL_WIDTH,
            currentAvail - activeRight - UI_CONSTANTS.MIN_CENTER_WIDTH,
            Math.floor(currentAvail * 0.45)
          )
        )
        const next = Math.min(
          maxLeftAllowed,
          Math.max(UI_CONSTANTS.MIN_PANEL_WIDTH, dragStart.current.width + delta)
        )
        setUserLeftW(next)
      } else {
        const activeLeft = showLeft ? effectiveLeft : 0
        const maxRightAllowed = Math.max(
          UI_CONSTANTS.MIN_PANEL_WIDTH,
          Math.min(
            UI_CONSTANTS.MAX_PANEL_WIDTH,
            currentAvail - activeLeft - UI_CONSTANTS.MIN_CENTER_WIDTH,
            Math.floor(currentAvail * 0.45)
          )
        )
        const next = Math.min(
          maxRightAllowed,
          Math.max(UI_CONSTANTS.MIN_PANEL_WIDTH, dragStart.current.width - delta)
        )
        setUserRightW(next)
      }
    }

    function onMouseUp() {
      if (!dragging.current) return
      dragging.current = null
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [effectiveLeft, effectiveRight, showLeft, showRight])

  return {
    leftW: effectiveLeft,
    rightW: effectiveRight,
    showLeft,
    showRight,
    setShowRight,
    isDragging: dragging.current !== null,
    containerRef,
    onDividerMouseDown,
    resetPanels,
    toggleLeftPanel,
    toggleRightPanel,
  }
}
