/**
 * Custom Hook: useResizablePanel
 * Manages resizable panel logic for 3-column layout
 */

import { useState, useRef, useEffect, useCallback } from 'react'
import { UI_CONSTANTS } from '../constants'

type Side = 'left' | 'right'

export function useResizablePanel() {
  const [leftW, setLeftW] = useState<number | null>(null)
  const [rightW, setRightW] = useState<number | null>(null)
  const [showLeft, setShowLeft] = useState(true)
  const [showRight, setShowRight] = useState(true)
  const dragging = useRef<Side | null>(null)
  const dragStart = useRef({ x: 0, width: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  const resetPanels = useCallback(() => {
    setLeftW(null)
    setRightW(null)
    setShowLeft(true)
    setShowRight(true)
  }, [])

  const toggleLeftPanel = useCallback(() => {
    setShowLeft(prev => !prev)
  }, [])

  const toggleRightPanel = useCallback(() => {
    setShowRight(prev => !prev)
  }, [])

  const onDividerMouseDown = useCallback(
    (side: Side) => (e: React.MouseEvent) => {
      e.preventDefault()
      const container = containerRef.current
      if (!container) return
      
      const totalW = container.getBoundingClientRect().width
      const currentLeft = leftW ?? Math.round(totalW * UI_CONSTANTS.DEFAULT_PANEL_RATIO)
      const currentRight = rightW ?? Math.round(totalW * UI_CONSTANTS.DEFAULT_PANEL_RATIO)
      
      if (leftW === null) setLeftW(currentLeft)
      if (rightW === null) setRightW(currentRight)
      
      dragging.current = side
      dragStart.current = {
        x: e.clientX,
        width: side === 'left' ? currentLeft : currentRight,
      }
    },
    [leftW, rightW]
  )

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      if (!dragging.current) return
      const delta = e.clientX - dragStart.current.x
      
      if (dragging.current === 'left') {
        const next = Math.min(
          UI_CONSTANTS.MAX_PANEL_WIDTH,
          Math.max(UI_CONSTANTS.MIN_PANEL_WIDTH, dragStart.current.width + delta)
        )
        setLeftW(next)
      } else {
        const next = Math.min(
          UI_CONSTANTS.MAX_PANEL_WIDTH,
          Math.max(UI_CONSTANTS.MIN_PANEL_WIDTH, dragStart.current.width - delta)
        )
        setRightW(next)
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
  }, [])

  return {
    leftW,
    rightW,
    showLeft,
    showRight,
    isDragging: dragging.current !== null,
    containerRef,
    onDividerMouseDown,
    resetPanels,
    toggleLeftPanel,
    toggleRightPanel,
  }
}
