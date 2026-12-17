import { useEffect, useRef, useState } from 'react'

/**
 * "아래로 더 있어요" 신호 — 스크롤 영역 바닥에 뜨는 동그란 꺾쇠.
 * 모양은 고객 표에서 쓰던 것과 같다 (Figma 497:1775).
 *
 * ── 왜 필요한가 ─────────────────────────────────────────────────────────────
 * 주문팝업의 주문 내역 칸은 높이가 고정이다(오른쪽 접수 버튼이 따라 내려가면
 * 안 되니까). 메뉴가 서너 개 넘어가면 아래가 잘리는데, 스크롤바는 요즘 OS 에서
 * 손을 대기 전까지 숨어 있어서 **잘린 줄 모른다.** 피크타임에 옵션 한 줄을
 * 못 보고 접수하면 그대로 오주문이 된다.
 *
 * ── 언제 보이나 ─────────────────────────────────────────────────────────────
 * 넘칠 때만, 그리고 바닥에 닿기 전까지만. 끝까지 내리면 사라진다 —
 * 더 볼 게 없는데 계속 튕기면 그때부터는 잔소리다.
 *
 * 내용이 바뀌면(주문이 넘어가면) 다시 재므로 카드마다 알아서 맞는다.
 */
export default function ScrollMoreHint({ targetRef, hoverScroll = false, tooltip, stopAtRef, direction = 'down' }: {
  /** 감시할 스크롤 컨테이너 */
  targetRef: React.RefObject<HTMLElement | null>
  /**
   * 마우스를 올리면 **저절로 내려간다**.
   *
   * 누르는 게 아니라 올려만 두는 이유: 내려야 할 양이 화면마다 다른데, 클릭이면
   * 몇 번을 눌러야 하는지 모른 채 계속 누르게 된다. 올려 두면 원하는 만큼만 내려가고
   * 떼면 바로 멈춘다 — 손이 조절한다.
   */
  hoverScroll?: boolean
  /** 올려 두라고 알려주는 말풍선. 없으면 안 띄운다 */
  tooltip?: string
  /**
   * 여기까지만 내린다 — 이 요소의 윗변이 스크롤 영역 **맨 위**에 닿으면 멈춘다.
   * 없으면 바닥까지 간다.
   *
   * 바닥까지 가면 정작 보려던 표의 머리글이 화면 밖으로 지나가 버린다.
   * "어디부터 읽어야 하나"를 다시 찾게 되므로, 멈출 자리를 지정한다.
   */
  stopAtRef?: React.RefObject<HTMLElement | null>
  /**
   * 어느 쪽으로 더 있다고 말할까.
   * 'down' 은 아래(바닥에 붙는다), 'up' 은 위(천장에 붙는다).
   */
  direction?: 'down' | 'up'
}) {
  const [show, setShow] = useState(false)
  /**
   * 스크롤이 **위쪽 10% 안**에 있나 — 말풍선을 띄울 조건.
   *
   * 한 번이라도 내려가 본 사람은 내려갈 수 있다는 걸 이미 안다. 그 뒤로도 계속
   * 말을 걸면 잔소리고, 메뉴 줄을 가리기까지 한다. 꺾쇠는 그대로 두고 말풍선만 뺀다.
   */
  const [atTop, setAtTop] = useState(true)
  const [hover, setHover] = useState(false)
  const rafRef = useRef<number | null>(null)
  const scrollRafRef = useRef<number | null>(null)

  useEffect(() => {
    const el = targetRef.current
    if (!el) return

    const measure = () => {
      // 바닥에서 8px 안쪽이면 '다 봤다'로 친다 — 1px 단위로 따지면
      // 소수점 높이 때문에 끝까지 내려도 안 사라지는 기기가 있다.
      const range = el.scrollHeight - el.clientHeight
      // 아래쪽이면 '남은 게 있나', 위쪽이면 '내려온 게 있나'
      const more = direction === 'up' ? el.scrollTop > 8 : range - el.scrollTop > 8
      setShow(more)
      // 내릴 게 없으면(range 0) 늘 맨 위다 — 0 으로 나누지 않는다
      setAtTop(range <= 0 ? true : el.scrollTop / range <= 0.10)
    }

    // 스크롤은 자주 울린다. 프레임당 한 번으로 묶는다.
    const onScroll = () => {
      if (rafRef.current !== null) return
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        measure()
      })
    }

    measure()
    el.addEventListener('scroll', onScroll, { passive: true })
    // 내용·크기가 바뀌면 다시 잰다(이미지가 늦게 로드되는 경우가 많다)
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    for (const child of Array.from(el.children)) ro.observe(child)

    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [targetRef, direction])

  // 올려 둔 동안 프레임마다 조금씩 내린다. 한 번에 왕창 내리면 어디로 왔는지
  // 놓치므로, 눈이 따라올 수 있는 속도(프레임당 6px ≈ 360px/초)로 민다.
  useEffect(() => {
    if (!hover || !hoverScroll) return
    const el = targetRef.current
    if (!el) return
    const step = () => {
      // 멈출 자리가 있으면 그 요소의 윗변이 맨 위에 닿는 지점까지만.
      // 매 프레임 다시 재는 이유: 내려가는 동안 위쪽 요소의 높이가 바뀔 수 있다
      // (이미지가 늦게 로드되는 등). 그때마다 목표가 따라 움직여야 어긋나지 않는다.
      if (direction === 'up') {
        if (el.scrollTop <= 0) { scrollRafRef.current = null; return }
        el.scrollTop = Math.max(el.scrollTop - 6, 0)
        scrollRafRef.current = requestAnimationFrame(step)
        return
      }
      const target = stopAtRef?.current
      const limit = target
        ? el.scrollTop + (target.getBoundingClientRect().top - el.getBoundingClientRect().top)
        : el.scrollHeight - el.clientHeight

      if (el.scrollTop >= limit - 1) { scrollRafRef.current = null; return }
      el.scrollTop = Math.min(el.scrollTop + 6, limit)
      scrollRafRef.current = requestAnimationFrame(step)
    }
    scrollRafRef.current = requestAnimationFrame(step)
    return () => {
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current)
      scrollRafRef.current = null
    }
  }, [hover, hoverScroll, targetRef, stopAtRef, direction])

  return (
    <div
      aria-hidden
      className={`absolute ${direction === 'up' ? 'top-[10px]' : 'bottom-[10px]'} left-1/2 -translate-x-1/2 flex flex-col items-center transition-opacity duration-200 ${
        show ? 'opacity-100' : 'opacity-0'
      } ${hoverScroll && show ? 'pointer-events-auto' : 'pointer-events-none'}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {/* 말풍선과 꺾쇠가 **한 덩어리로** 튄다. 전엔 꺾쇠만 튀어서 둘이 따로 노는
          것처럼 보였다 — 말풍선이 가리키는 게 그 꺾쇠인데. */}
      <div className={hover ? '' : 'scroll-nudge'}>
      {/* 말풍선 — 올려 두면 내려간다는 걸 모르면 이 동그라미는 그냥 장식이다.
          꼬리는 아래를 향해 버튼을 가리킨다. 내려가는 동안엔 숨긴다 — 이미 알아챘으니까. */}
      {tooltip && hoverScroll && atTop && (
        <div className={`mb-[7px] flex flex-col items-center transition-opacity duration-150 ${
          hover ? 'opacity-0' : 'opacity-100'
        }`}>
          <div className="rounded-[18px] bg-white shadow-[0_2px_8px_rgba(0,0,0,0.16)] px-[16px] py-[7px] whitespace-nowrap text-[15px] font-semibold text-[#2C261F]">
            {tooltip}
          </div>
          {/* 꼬리 — 말풍선과 같은 흰색. 그림자는 안 준다(몸통 그림자와 겹쳐 턱이 진다) */}
          <svg width="16" height="8" viewBox="0 0 16 8" className="-mt-px" aria-hidden>
            <path d="M0 0H16L9.1 7.2a1.5 1.5 0 0 1-2.2 0L0 0Z" fill="#FFFFFF" />
          </svg>
        </div>
      )}
      <div className={`mx-auto w-[34px] h-[34px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.18)] flex items-center justify-center transition-transform duration-150 ${
        hover ? 'scale-110' : ''
      }`}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
          <path d={direction === 'up' ? 'M6 14.5l6-6 6 6' : 'M6 9.5l6 6 6-6'}
                stroke={hover ? '#2C261F' : '#8C8379'} strokeWidth="2.6"
                strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      </div>
    </div>
  )
}
