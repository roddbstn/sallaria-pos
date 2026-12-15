import { useRef } from 'react'

/**
 * 꾹 누르기 → 다중선택 시작.
 *
 * 매장은 터치 POS 다. 체크박스가 없는 박스형에서도 여러 개를 고를 길이 있어야 해서,
 * 메뉴를 꾹 누르면 그 메뉴가 선택되고 그때부터 다른 메뉴는 그냥 탭으로 선택된다.
 *
 * ⚠️ FloatingButton 의 HOLD_MS(100ms)와 값이 다르다. 거긴 '옮기기 모드'라
 *    짧게 쳐도 탈이 없지만, 여기서 100ms 로 두면 메뉴를 **열려고 누른 손**이
 *    번번이 선택으로 빠진다. 손가락이 떨어지는 데 보통 80~150ms 가 걸린다.
 */
const HOLD_MS = 450

/**
 * 탭으로 쳐주는 최대 이동(px).
 *
 * 손가락은 누르는 동안 몇 px 흔들린다. 이보다 많이 움직였으면 누른 게 아니라
 * 목록을 **스크롤한 것**이다 — 스크롤하다 메뉴가 선택되면 최악이다.
 */
const SLOP = 8

interface Options {
  /** 꾹 눌렸을 때 */
  onLongPress: () => void
  /** 짧게 눌렀을 때 — 꾹 눌린 뒤에는 **부르지 않는다** */
  onClick?: () => void
  /** false 면 길게 눌러도 아무 일 없음(편집모드 등) */
  enabled?: boolean
}

export function useLongPress({ onLongPress, onClick, enabled = true }: Options) {
  const timer   = useRef<number | null>(null)
  const start   = useRef<{ x: number; y: number } | null>(null)
  /** 이번 누름에서 꾹 누르기가 걸렸나 — 걸렸으면 뒤따르는 click 을 삼킨다 */
  const fired   = useRef(false)

  function clear() {
    if (timer.current != null) { window.clearTimeout(timer.current); timer.current = null }
  }

  function down(e: React.PointerEvent) {
    // 마우스는 왼쪽 버튼만. 오른쪽 클릭으로 선택되면 놀란다
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!enabled) return
    fired.current = false
    start.current = { x: e.clientX, y: e.clientY }
    clear()
    timer.current = window.setTimeout(() => {
      fired.current = true
      timer.current = null
      onLongPress()
    }, HOLD_MS)
  }

  function move(e: React.PointerEvent) {
    if (timer.current == null || !start.current) return
    const dx = Math.abs(e.clientX - start.current.x)
    const dy = Math.abs(e.clientY - start.current.y)
    if (dx > SLOP || dy > SLOP) clear()
  }

  function up()     { clear() }
  function cancel() { clear(); fired.current = false }

  function click() {
    // 꾹 눌러서 이미 선택됐는데 click 까지 타면 **바로 선택이 풀린다**(두 번 토글).
    if (fired.current) { fired.current = false; return }
    onClick?.()
  }

  return {
    onPointerDown:   down,
    onPointerMove:   move,
    onPointerUp:     up,
    onPointerLeave:  cancel,
    onPointerCancel: cancel,
    onClick:         click,
    /** 터치에서 꾹 누르면 뜨는 OS 맥락메뉴를 막는다 */
    onContextMenu:   (e: React.MouseEvent) => { if (enabled) e.preventDefault() },
  }
}
