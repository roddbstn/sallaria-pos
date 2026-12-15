/**
 * 검색창 — 이 앱의 **표준**.
 *
 * 화면마다 제각각이었다. 고객은 테두리 #ADADAD · r15 · 높이 31, 메뉴관리도 비슷하지만
 * 폭 계산이 따로 붙어 있었고, 품절·숨김은 또 다른 값이었다. 같은 일을 하는 칸이
 * 화면마다 다르면 점주는 "여기 검색은 다른 건가"를 매번 판단한다.
 *
 * 기준은 품절·숨김에서 쓰던 모양이다 — 연한 테두리(#E8E4E2)와 둥근 모서리(16)가
 * 회색 바탕(#F3F4F6) 위에서 과하지 않게 떠 보인다. 진한 #ADADAD 는 입력칸이
 * 아니라 버튼처럼 읽혔다.
 *
 * 높이 39: 터치로 집기에 모자라지 않으면서, 옆에 서는 31짜리 글자 버튼들과
 * 세로 가운데를 맞출 수 있는 선이다.
 */

export const SEARCH_H = 39

interface Props {
  value:       string
  onChange:    (v: string) => void
  placeholder?: string
  /** 비우기 ✕ 를 띄울까 — 자리가 빠듯한 헤더에서는 끈다 */
  clearable?:  boolean
  className?:  string
  style?:      React.CSSProperties
}

export default function SearchField({
  value, onChange, placeholder = '검색', clearable = true, className = '', style,
}: Props) {
  return (
    <div
      className={`field-wrap flex items-center gap-[10px] rounded-[16px] bg-[#FCFCFC] border border-[#E8E4E2] min-w-0 ${className}`}
      style={{ height: SEARCH_H, paddingLeft: 14, paddingRight: 14, ...style }}
    >
      <svg className="flex-shrink-0" width="14" height="14" viewBox="0 0 22 22" fill="none" aria-hidden>
        <circle cx="9" cy="9" r="7" stroke="#8C8379" strokeWidth="2" />
        <path d="M14 14L19 19" stroke="#8C8379" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="field-bare flex-1 min-w-0 outline-none focus-visible:outline-none text-[17px] text-ink placeholder:text-[#8C8379] bg-transparent"
      />
      {clearable && value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="pressable-soft flex-shrink-0 text-[#ADADAD] hover:text-ink text-[15px] leading-none"
          aria-label="검색어 지우기"
          title="검색어 지우기"
        >
          ✕
        </button>
      )}
    </div>
  )
}
