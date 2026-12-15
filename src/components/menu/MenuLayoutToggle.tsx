/**
 * 박스형 / 리스트형 보기 전환 — 아이콘 두 개짜리 pill.
 *
 * 글자 없이 아이콘만 쓴다. '박스형'·'리스트형'이라는 말보다 네모 네 개와 줄 세 개가
 * 결과를 더 빨리 말한다. 두 칸 짜리라 글자를 넣으면 pill 이 검색창 폭까지 먹는다.
 *
 * 선택된 쪽은 **눌린 것처럼** 바탕을 깐다(#E8E4E2). 이 화면의 다른 선택 표시
 * (카테고리 pill 의 #6A635E, 카드의 #E5E5E5)보다 한 단계 연하다 — 여긴 '무엇을
 * 고르고 있나'가 아니라 '어떻게 보고 있나'라서 목록보다 세면 안 된다.
 */

export type MenuLayout = 'box' | 'list'

/** pill 바깥 높이 — Menus.tsx 가 이만큼 내용을 밀어낸다 */
export const LAYOUT_TOGGLE_H = 34
/** pill 과 그 아래 내용 사이 */
export const LAYOUT_TOGGLE_GAP = 10
/** 내용이 밀려나야 하는 총량 */
export const LAYOUT_TOGGLE_BLOCK = LAYOUT_TOGGLE_H + LAYOUT_TOGGLE_GAP

interface Props {
  value:    MenuLayout
  onChange: (v: MenuLayout) => void
  /** 보조 설명 — 모드마다 무엇이 바뀌는지가 달라서 title 로만 알려준다 */
  subject?: string
}

function BoxIcon({ active }: { active: boolean }) {
  const c = active ? '#2C261F' : '#9A938D'
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden>
      <rect x="1.9" y="1.9" width="5.6" height="5.6" rx="1.3" stroke={c} strokeWidth="1.7" />
      <rect x="10.5" y="1.9" width="5.6" height="5.6" rx="1.3" stroke={c} strokeWidth="1.7" />
      <rect x="1.9" y="10.5" width="5.6" height="5.6" rx="1.3" stroke={c} strokeWidth="1.7" />
      <rect x="10.5" y="10.5" width="5.6" height="5.6" rx="1.3" stroke={c} strokeWidth="1.7" />
    </svg>
  )
}

function ListIcon({ active }: { active: boolean }) {
  const c = active ? '#2C261F' : '#9A938D'
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden>
      {[3.6, 9, 14.4].map(y => (
        <g key={y}>
          <circle cx="2.6" cy={y} r="1.25" fill={c} />
          <path d={`M6.6 ${y}H15.6`} stroke={c} strokeWidth="1.7" strokeLinecap="round" />
        </g>
      ))}
    </svg>
  )
}

export function MenuLayoutToggle({ value, onChange, subject = '목록' }: Props) {
  return (
    <div
      className="inline-flex items-center rounded-[17px] bg-[#FCFCFC] shadow-[0px_1px_4px_0px_rgba(0,0,0,0.10)]"
      style={{ height: LAYOUT_TOGGLE_H, padding: 3, gap: 2 }}
      role="group"
      aria-label={`${subject} 보기 방식`}
    >
      {([
        { v: 'box'  as const, Icon: BoxIcon,  label: `${subject}를 박스로 보기` },
        { v: 'list' as const, Icon: ListIcon, label: `${subject}를 리스트로 보기` },
      ]).map(({ v, Icon, label }) => {
        const active = value === v
        return (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            title={label}
            aria-label={label}
            aria-pressed={active}
            className={`flex items-center justify-center rounded-[14px] transition-colors ${
              active ? 'bg-[#E8E4E2]' : 'hover:bg-[#F2F2F2]'
            }`}
            style={{ width: 40, height: 28 }}
          >
            <Icon active={active} />
          </button>
        )
      })}
    </div>
  )
}
