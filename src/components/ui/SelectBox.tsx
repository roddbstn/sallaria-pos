/**
 * 리스트형 맨 왼쪽 선택박스.
 *
 * 네이티브 `<input type=checkbox>` 를 안 쓴 이유는 **중간 상태** 때문이다.
 * 카테고리 줄은 '일부만 골라짐'을 보여야 하는데 네이티브는 그걸 ref 로만 켤 수 있어
 * 줄마다 ref 를 달게 된다. 칠하는 모양도 OS 마다 달라서 POS 화면에서 제각각이었다.
 */

interface Props {
  /** 'some' 은 중간 상태(일부만 골라짐) */
  state: 'none' | 'some' | 'all'
  onChange: () => void
  label: string
}

export default function SelectBox({ state, onChange, label }: Props) {
  const on = state !== 'none'
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === 'some' ? 'mixed' : state === 'all'}
      aria-label={label}
      title={label}
      // 줄 전체 클릭(상세 열기)과 **겹치면 안 된다** — 여기서 멈춘다
      onClick={e => { e.stopPropagation(); onChange() }}
      onPointerDown={e => e.stopPropagation()}
      // 호버로 색을 바꾸지 않는다. 줄 전체가 이미 호버 배경을 깔기 때문에, 선택박스까지
      // 같이 변하면 "지금 체크된 건가" 를 매번 다시 보게 된다 — 체크 여부만 말해야 한다.
      // 모서리는 4px — 6px 은 22px 짜리 네모에서 한 변의 1/4 이라 둥글다 못해
      // 알약처럼 읽혔다. 체크박스는 네모여야 "고르는 칸"으로 보인다.
      className={`flex-shrink-0 flex items-center justify-center rounded-[4px] border ${
        on ? 'bg-[#2C261F] border-[#2C261F]' : 'bg-white border-[#D7D7D7]'
      }`}
      style={{ width: 22, height: 22 }}
    >
      {state === 'all' && (
        <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden>
          <path d="M3 7.4L5.8 10L11 4.4" stroke="#FCFCFC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {state === 'some' && (
        <div className="rounded-[1px] bg-[#FCFCFC]" style={{ width: 10, height: 2 }} />
      )}
    </button>
  )
}
