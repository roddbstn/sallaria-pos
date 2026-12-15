import type { ReactNode, CSSProperties } from 'react'
import { useLongPress } from '../../hooks/useLongPress'

/**
 * 짧게 누르면 열고, 꾹 누르면 고르는 칸.
 *
 * 훅은 컴포넌트마다 한 번씩 불러야 해서 `items.map()` 안에서는 못 쓴다 —
 * 그래서 칸 하나를 이 컴포넌트로 감싼다. 박스형 카드·리스트 줄·우측 패널 메뉴가
 * 전부 같은 손맛이어야 하므로 **셋이 이걸 함께 쓴다**.
 *
 * `<button>` 이 아니라 `<div role="button">` 인 이유: 버튼 안에 선택박스(또 다른
 * 버튼)를 넣을 수 없다. 대신 키보드 조작을 손으로 달아 둔다.
 */

interface Props {
  onClick:      () => void
  onLongPress:  () => void
  /** false 면 꾹 누르기 없음 — 편집모드처럼 다른 제스처가 주인일 때 */
  longPressEnabled?: boolean
  className?: string
  style?:     CSSProperties
  title?:     string
  children:   ReactNode
}

export default function Pressable({
  onClick, onLongPress, longPressEnabled = true, className = '', style, title, children,
}: Props) {
  const lp = useLongPress({ onClick, onLongPress, enabled: longPressEnabled })
  return (
    <div
      role="button"
      tabIndex={0}
      title={title}
      className={className}
      style={style}
      {...lp}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() }
      }}
    >
      {children}
    </div>
  )
}
