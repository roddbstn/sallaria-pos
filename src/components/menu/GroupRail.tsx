import { useEffect, useRef, useState } from 'react'

/**
 * 스크롤바 옆에 붙는 **목차 레일** — 노션 문서 오른쪽의 그 막대들.
 *
 * 왜 필요했나: 품절·숨김 화면이 전 메뉴를 보여주게 되면서 줄이 165개가 됐다.
 * '[LUNCH BOX] 단백질 도시락' 하나를 품절하려고 휠을 수십 번 굴려야 했는데,
 * 어디쯤 왔는지는 분류 머리글이 지나갈 때만 알 수 있었다.
 *
 * 평소엔 분류 수만큼의 짧은 막대만 서 있다가(자리를 거의 안 먹는다), 마우스를
 * 올리면 이름이 펼쳐지고 누르면 그 자리로 간다. 지금 보고 있는 분류는 굵고
 * 진하게 — 스크롤만 해도 '여기쯤' 이 읽힌다.
 *
 * 터치 POS 에서는 hover 가 없다. 그래서 막대를 바로 눌러도 이동하도록
 * 막대 자체를 버튼으로 둔다(펼침은 덤이다).
 */

export default function GroupRail({
  names, scroller, style,
}: {
  /** 그룹 이름 — 목록 쪽 머리글의 `data-group` 과 같은 값이어야 한다 */
  names: string[]
  /** 스크롤이 실제로 일어나는 컨테이너 */
  scroller: React.RefObject<HTMLElement | null>
  style?: React.CSSProperties
}) {
  // 목표 DOM 은 **그때그때 찾는다.** 처음엔 ref 로 받아 뒀는데, ref 는 그려진 뒤에
  // 채워져서 레일이 첫 렌더에 전부 null 을 들고 섰다(눌러도 안 움직였다).
  // 한 번 더 그리게 만드는 장치를 다는 것보다, 누를 때 찾는 쪽이 짧고 안 틀린다.
  function nodeOf(name: string): HTMLElement | null {
    const host = scroller.current
    if (!host) return null
    return host.querySelector<HTMLElement>(`[data-group="${CSS.escape(name)}"]`)
  }
  const [open,   setOpen]   = useState(false)
  const [active, setActive] = useState(0)
  const closeTimer = useRef<number | null>(null)

  // 지금 보고 있는 그룹 — 스크롤 위치 바로 위에 있는 머리글이 기준이다.
  // 화면 맨 위에서 24px 아래를 '읽고 있는 줄' 로 본다(머리글이 걸치는 순간 넘어가면
  // 경계에서 두 그룹이 번갈아 깜빡인다).
  useEffect(() => {
    const host = scroller.current
    if (!host) return
    function onScroll() {
      const top = (host as HTMLElement).scrollTop + 24
      let idx = 0
      for (let i = 0; i < names.length; i++) {
        const el = nodeOf(names[i])
        if (el && el.offsetTop <= top) idx = i
      }
      setActive(idx)
    }
    onScroll()
    host.addEventListener('scroll', onScroll, { passive: true })
    return () => host.removeEventListener('scroll', onScroll)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names, scroller])

  if (names.length < 2) return null   // 묶음이 하나뿐이면 목차가 할 일이 없다

  function go(i: number) {
    const el = nodeOf(names[i])
    const host = scroller.current
    if (!el || !host) return
    // scrollIntoView 는 **부모 전체**를 움직여서 좌우 패널까지 밀린다.
    // 스크롤 컨테이너의 scrollTop 을 직접 옮긴다. 12px 은 머리글 위 숨통.
    host.scrollTo({ top: Math.max(0, el.offsetTop - 12), behavior: 'smooth' })
    setActive(i)
  }

  function hold()  { if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null } }
  function leave() { hold(); closeTimer.current = window.setTimeout(() => setOpen(false), 160) }

  return (
    <div
      onMouseEnter={() => { hold(); setOpen(true) }}
      onMouseLeave={leave}
      className={`absolute z-20 flex flex-col items-end justify-center gap-[2px] transition-[background-color,box-shadow,padding] duration-150 ${
        open ? 'rounded-[12px] bg-white/95 backdrop-blur-[2px] shadow-[0_2px_14px_rgba(44,38,31,0.14)]' : ''
      }`}
      // 펼치면 바탕을 깐다 — 이름이 목록 글자 위에 그대로 겹치면 둘 다 안 읽힌다.
      // 접혀 있을 땐 바탕도 그림자도 없다(막대만 떠 있어야 자리를 안 먹는 티가 난다).
      style={{ ...style, padding: open ? '12px 10px 12px 14px' : '10px 0' }}
    >
      {names.map((name, i) => {
        const on = i === active
        return (
          // 줄 높이 18 + 간격 7 = 한 칸 25px 이었다. 분류가 21개면 525px —
          // 목록만큼 긴 목차가 돼서 '훑는 장치' 가 아니라 또 하나의 긴 목록이었다.
          // 17 + 2 = 19px 로 좁히면 같은 21개가 400px 안에 들어온다.
          <button
            key={`${name}-${i}`}
            onClick={() => go(i)}
            title={name}
            className="group flex items-center justify-end gap-[8px] w-full text-right"
            style={{ height: 17 }}
          >
            {/* 이름은 펼쳤을 때만. 접혀 있을 땐 폭 0 이라 자리를 안 먹는다 */}
            <span
              className={`overflow-hidden whitespace-nowrap text-[13px] leading-none transition-[max-width,opacity] duration-150 ${
                on ? 'text-[#2C261F] font-medium' : 'text-[#8C8379]'
              }`}
              style={{ maxWidth: open ? 190 : 0, opacity: open ? 1 : 0 }}
            >
              <span className="block truncate">{name}</span>
            </span>
            {/* 막대 — 지금 보는 곳만 길고 진하게 */}
            <span
              className="flex-shrink-0 rounded-full transition-all duration-150"
              style={{
                width:  on ? 18 : 12,
                height: 2,
                background: on ? '#2C261F' : '#C9C2BC',
              }}
            />
          </button>
        )
      })}
    </div>
  )
}
