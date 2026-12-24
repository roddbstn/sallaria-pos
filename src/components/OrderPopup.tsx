import { useEffect, useRef, useState } from 'react'
import ScrollMoreHint from './ui/ScrollMoreHint'
import CopyButton from './ui/CopyButton'
import { type Order } from '../lib/mock-data'
import { won, orderToPayload, parseNote } from '../lib/ipc'
import { isPriceOnlyOption } from '../lib/order-options'
import { supabase } from '../lib/supabase'
import { track } from '../lib/firebase'
import { useStore } from '../lib/store-context'
import { useDeliveryTip } from '../hooks/useDeliveryTip'
import { splitDeliveryFee } from '../lib/delivery-fee'
import { maskName, maskPhone } from '../lib/mask'
import { defaultPrepMins, readyClock } from '../lib/pickup-time'
import { formatKstShortDateTime } from '../lib/datetime'
import RevealText from './ui/RevealText'

interface Props {
  queue:      Order[]
  onClose:    () => void   // 현재(첫 번째) 주문 제거
  onApprove?: () => void
  /** 낙관적 처리 뒤 백그라운드 작업이 실패했을 때 — 화면은 이미 넘어가 있으므로 토스트로 알린다 */
  onError?:   (msg: string) => void
}

// 'approve' 는 없앴다 — 시간 설정이 summary 오른쪽으로 들어왔다(2026-10-30)
type Stage = 'summary' | 'reject'

const REJECT_REASONS = ['재료 소진', '마감시간 초과', '주문 폭주', '매장 사정', '기타']
// Figma 733:673 의 칩 8개 (5~40분, 5분 간격). 그 위 ±버튼으로 1분 단위 미세조정.
const PREP_PRESETS   = [5, 10, 15, 20, 25, 30, 35, 40]

// Figma 733:652 / 733:673 — 네이티브 캔버스 638×789.
// 프로젝트 공통 비율 FIGMA_SCALE(0.643)로 환산한 고정 px를 쓴다(lib/figma-scale.ts 참고).
// 가로로 펼친 한 장짜리 카드. 410(주문 내역) + 구분선 + 330(시간·버튼).
// 전엔 410 짜리 두 화면을 오갔다 — 승인 → 시간설정 → 접수.
// POS 최소 폭이 1040 이라(#root min-width) 760 은 넉넉히 들어간다.
const CARD_W   = 830
const LEFT_W   = 410  // 638 × 0.643 — 기존 카드 폭 그대로
// 330 → 420. 배달 정보(라벨 + 값 + 복사)가 이 칼럼으로 올라오면서 넓혀야 했다.
// 330 에서는 '배달요청사항' 라벨만으로 값 자리가 반 이상 먹혔다.
const RIGHT_W  = 420
const CARD_GAP = 20   // 대기 카드 사이 간격 — Figma엔 없는 우리 큐 UI 값

// 마지막 승인 소요시간 기억 (세션 내 유지)
let lastPrepMins = 15

export default function OrderPopup({ queue, onClose, onApprove, onError }: Props) {
  const { storeName, storeId } = useStore()
  // 배달료를 기본/할증으로 가르는 데 쓴다 — 홈 상세·주문 상세와 같은 기준
  const deliveryTip = useDeliveryTip(storeId)
  const [stage,    setStage]    = useState<Stage>('summary')
  const [prepMins, setPrepMins] = useState(lastPrepMins)
  const [reason,   setReason]   = useState('')
  const [sliding,  setSliding]  = useState(false)  // 슬라이드 애니메이션 중
  /** 왼쪽 주문 내역 스크롤 영역 — '아래로 더 있어요' 신호가 이걸 본다 */
  const listRef = useRef<HTMLDivElement>(null)

  // 헤더 시간 박스의 '남은 N분'을 흐르게 한다.
  // 팝업은 보통 몇 초 만에 넘어가지만 손이 바쁘면 그대로 몇 분씩 떠 있다 —
  // 그때 "픽업까지 15분"이 멈춰 있으면 **틀린 수를 자신 있게 보여주는** 꼴이다.
  // 20초면 분 단위 표시가 한 번 이상 밀리기 전에 따라잡는다.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 20_000)
    return () => clearInterval(id)
  }, [])

  const order = queue[0]

  // 슬라이드 후 onClose 호출
  function dismiss() {
    if (sliding) return
    setSliding(true)
    setTimeout(() => {
      setSliding(false)
      setStage('summary')
      setPrepMins(lastPrepMins)
      setReason('')
      onClose()
    }, 320)
  }

  // 소요시간 기본값을 손님이 고른 수령시간으로 맞춘다.
  // 한가하면 그대로 "접수"만 누르면 되고, 바쁘면 그 자리에서 덮어쓴다.
  //
  // 전엔 '승인' 을 누르는 순간 맞췄는데, 이제 그 단계가 없다 —
  // 시간 UI 가 처음부터 보이므로 **주문이 바뀔 때** 맞춰야 한다.
  useEffect(() => {
    setPrepMins(defaultPrepMins(order.requestedPickupMinutes, lastPrepMins))
  }, [order.code, order.requestedPickupMinutes])

  // 접수/거부는 "낙관적"으로 처리한다.
  //
  // 피크타임에 점주는 팝업을 1초 안에 넘겨야 하는데, 예전엔 RPC + Realtime broadcast + 영수증
  // IPC 를 전부 await 한 뒤에야 카드가 넘어가서 버튼이 "처리 중…"으로 1~3초 멈춰 있었다.
  // 성공률이 사실상 100%인 작업을 기다리느라 매번 느린 셈이라, 화면은 즉시 넘기고
  // 뒷일은 백그라운드로 돌린다. 실패하면 onError 로 토스트를 띄운다(주문은 DB에 그대로 남아
  // 주문 화면에서 다시 처리할 수 있다).
  function handleApprove() {
    lastPrepMins = prepMins   // 다음 팝업 초기값으로 기억
    const target  = order     // dismiss 후 queue[0] 이 바뀌므로 지금 값을 붙잡는다
    const mins    = prepMins

    // 손님 화면에 안내할 시간은 **점주가 고른 그 시간**이다.
    //
    // 전엔 max(주방, 손님요청) 으로 둘 중 긴 쪽을 보냈다. 손님이 30분 뒤에 온다고
    // 했으면 주방이 5분이어도 30분으로 안내되는 식이었다. 그런데 그러면
    //   · 점주가 14분을 골랐는데 손님 화면엔 15분이 떠서 "내가 고른 게 왜 안 가지"가 되고,
    //   · 안내문에 "주방은 14분이지만 손님이 15분 뒤에 온다고 해서…" 라는 해명을
    //     한 줄 더 달아야 했다. 고른 값이 그대로 안 가는 버튼은 고르는 맛이 없다.
    // 손님이 고른 수령시간은 윗줄에 그대로 보여주고 있고, 점주는 그걸 보고 분수를
    // 정한다 — 판단은 이미 사람이 했다. 기계가 한 번 더 고를 이유가 없다.
    const notify = mins

    onApprove?.()
    dismiss()

    void (async () => {
      try {
        // ① approve_order RPC: 상태 → '조리중' + **소요시간·승인시각 기록**
        //    prep_minutes 를 같이 넘기지 않으면 홈 화면의 '남은 시간'이 기준을 잃는다
        //    (2026-10-15 이전엔 broadcast 로만 보내서 새로고침하면 사라졌다)
        const { error } = await supabase.rpc('approve_order', {
          p_order_code:   target.code,
          p_prep_minutes: mins,
        })
        if (error) throw error

        // ② broadcast로 예상 소요시간 전달 (fire-and-forget)
        const ch = supabase.channel(`orders:order_code=${target.code}`)
        await new Promise<void>(resolve => {
          ch.subscribe(st => {
            if (st !== 'SUBSCRIBED') return
            ch.send({ type: 'broadcast', event: 'ORDER_ACCEPTED', payload: { estimated_minutes: notify } })
              .finally(() => { supabase.removeChannel(ch); resolve() })
          })
          setTimeout(resolve, 3000)
        })

        // ③ Electron IPC (영수증 출력)
        const w = window as unknown as { api?: { approveOrder?: Function } }
        await w.api?.approveOrder?.({ order: orderToPayload(target, storeName), prepMins: mins })

        track('pos_order_approved', {
          order_code:   target.code,
          total_amount: target.total,
          method:       target.method,
          item_count:   target.items.length,
          prep_mins:    mins,
        })
      } catch (e) {
        onError?.(`접수 처리 실패 (#${target.orderNumber ?? ''}) — 주문 화면에서 다시 시도해주세요`)
        console.error('[OrderPopup] approve 실패:', e)
      }
    })()
  }

  function handleReject() {
    if (!reason) return
    const target = order
    const why    = reason

    dismiss()

    void (async () => {
      try {
        // ① cancel_order RPC (status → '취소' + 잔액 환원 — QR 웹사이트 postgres_changes 트리거)
        //
        // ⚠️ p_note 를 안 넘기고 있었다. 사유는 아래 ② 브로드캐스트로만 나가서,
        //    **손님 화면에는 '기타'가 뜨는데 DB 에는 아무것도 안 남았다.**
        //    그래서 POS 의 취소 사유 칸이 '사유가 기록되지 않았어요'가 됐고,
        //    손님이 나중에 그 링크를 다시 열어도 사유를 못 봤다(브로드캐스트는 한 번 뿐).
        //    홈 화면의 취소(Home.tsx handleCancel)는 처음부터 넘기고 있었다 — 두 경로가 달랐다.
        const { error } = await supabase.rpc('cancel_order', {
          p_order_code: target.code,
          p_note:       why,
        })
        if (error) throw error

        // ② broadcast로 거부 사유 전달 (fire-and-forget)
        const ch = supabase.channel(`orders:order_code=${target.code}`)
        await new Promise<void>(resolve => {
          ch.subscribe(st => {
            if (st !== 'SUBSCRIBED') return
            ch.send({ type: 'broadcast', event: 'ORDER_REJECTED', payload: { reason: why } })
              .finally(() => { supabase.removeChannel(ch); resolve() })
          })
          setTimeout(resolve, 3000)
        })

        // ③ 전엔 여기서 Electron IPC(order:reject)를 한 번 더 불렀다. **지웠다.**
        //    그 핸들러가 하는 일이 위 ①②와 똑같았는데,
        //      - cancel_order 는 이미 ①이 처리해서 두 번째 호출은 늘
        //        'Order already cancelled' 로 터졌다(에러를 아무도 안 봐서 조용했다)
        //      - ORDER_REJECTED broadcast 도 ②가 이미 보내서 손님 화면에 두 번 갔다
        //    게다가 메인 프로세스의 supabase 클라이언트는 anon 키 + 세션이 없어서
        //    cancel_order 를 anon 에서 잠글 수 없게 만드는 유일한 걸림돌이었다.

        track('pos_order_rejected', {
          order_code:   target.code,
          total_amount: target.total,
          method:       target.method,
          reason:       why,
        })
      } catch (e) {
        onError?.(`거부 처리 실패 (#${target.orderNumber ?? ''}) — 주문 화면에서 다시 시도해주세요`)
        console.error('[OrderPopup] reject 실패:', e)
      }
    })()
  }

  // 하단 버튼 — Figma 733:652/673 공통 (h 78→50, r 20→13, 거부·이전 171 : 승인·접수 377 ≈ 1:2.2)
  // 높이는 Figma 환산값(50)보다 키웠다 — 터치로도 누르는 POS라 손가락 목표를 넉넉히.
  // (50 → 58 → 64. 피크타임에 급히 누르는 버튼이라 조금씩 키워 왔다)
  // 굵기는 semibold → medium 한 단계 낮춤(카드 안에서 제일 굵은 글자가 버튼일 필요는 없다).
  const BTN = 'h-[64px] rounded-[13px] text-[18px] font-medium flex items-center justify-center transition-colors disabled:opacity-50'

  return (
    // z-[65] — 헤더 바깥에 따로 떠 있는 햄버거·알림벨(z-[60])까지 덮어야 한다.
    // z-50 이었을 때는 그 둘이 블러 위로 올라와 호버·클릭이 됐다.
    // 레이어 순서: 50 화면 내부 오버레이 < 60 헤더 앵커 < 65 신규 주문 < 70 사용자가 연 모달
    // 바깥 클릭으로 닫지 않는다(의도) — 새 주문은 점주가 확인했다는 조작이 있어야 사라진다.
    <div className="fixed inset-0 z-[65] bg-black/50 backdrop-blur-sm">
      {/* 슬라이드 스트립 — card1 중앙 고정, card2는 오른쪽 끝에 반만 노출 */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: `calc(50% - ${CARD_W / 2}px)`,
          display: 'flex',
          gap: CARD_GAP,
          transform: sliding
            ? `translate(-${CARD_W + CARD_GAP}px, -50%)`
            : 'translate(0, -50%)',
          transition: sliding ? 'transform 0.32s cubic-bezier(0.4,0,0.2,1)' : 'none',
        }}
      >
          {queue.map((o, idx) => (
            <div
              key={o.code}
              style={{ width: CARD_W, flexShrink: 0, maxHeight: 'calc(100vh - 40px)' }}
              className={`bg-[#FCFCFC] rounded-[19px] shadow-[0px_1px_8.3px_1px_rgba(0,0,0,0.1)] overflow-hidden flex flex-col ${idx > 0 ? 'opacity-60' : ''}`}
            >
              {/* ── 헤더 (Figma 578:1078 — h 158→102, bg #6A635E) ──
                  좌: 주문번호 + 이용방법 / 우: 주문시각 · 거래처|주문자 · 연락처 */}
              {/* 좌 / 가운데(시간 박스) / 우 세 칸.
                  양옆을 flex-1 로 두면 가운데 박스가 **카드 정가운데**에 선다.
                  absolute 로 가운데 박스를 띄우지 않는 이유: 오른쪽 거래처·주문자명은
                  길면 truncate 되는데, 흐름 밖으로 빼면 그 글자가 박스 밑으로
                  파고들어도 아무도 못 막는다. 흐름 안에 두면 서로 밀어낸다. */}
              <div className="bg-[#6A635E] h-[102px] flex-shrink-0 px-[26px] flex items-stretch">
                {/* 주문번호와 이용방법은 **한 줄로** 둔다.
                    위아래로 쌓여 있을 땐 눈이 두 번 멈췄는데, 피크타임에 팝업에서
                    먼저 읽어야 하는 건 이 둘뿐이다. 한 줄이면 한 번에 들어온다.
                    남는 세로 공간만큼 글자를 키웠다(23 → 30px). */}
                <div className="flex-1 min-w-0 flex items-center gap-[13px]">
                  <span className="text-[#FCFCFC] text-[30px] font-semibold leading-[36px]">
                    #{o.orderNumber ?? String(idx + 1)}
                  </span>
                  <span className="text-[#FCFCFC] text-[30px] font-semibold leading-[36px]">{o.method}</span>
                </div>

                <HeaderTimeBox order={o} now={now} />

                {/* 날짜 · 거래처 · 주문자를 **한 줄로**.
                    전엔 셋이 위아래로 쌓여 있었다. 왼쪽 주문번호는 이미 한 줄인데
                    오른쪽만 3층이라 머리가 한쪽으로 무거웠고, 눈이 세 번 멈췄다.
                    toLocaleTimeString 을 쓰지 않는 이유는 datetime.ts 주석 참고
                    (매장 PC 표준시가 틀어져 있어도 서버와 같은 값이 나와야 한다).

                    전화번호는 여기서 뺐다 — 오른쪽 배달 정보 표로 내려갔다.
                    헤더와 표에 같은 번호가 두 번 있을 이유가 없고, 복사할 일이
                    생기는 자리는 주소가 함께 있는 표 쪽이다. */}
                <div className="flex-1 min-w-0 flex items-center justify-end gap-[10px] text-[#FCFCFC]">
                  <span className="flex-shrink-0 text-[17px] font-normal leading-none opacity-80">
                    {formatKstShortDateTime(new Date(o.createdAt))}
                  </span>
                  <span className="flex-shrink-0 text-[17px] leading-none opacity-50">|</span>
                  {/* 주문자 이름도 가린 채로 — 팝업은 카운터 앞에서 손님에게 그대로 보인다 */}
                  <span className="min-w-0 text-[22px] font-semibold leading-none flex items-center gap-[7px] truncate">
                    {o.accountName === o.orderer ? o.accountName : (
                      <>
                        <span className="truncate">{o.accountName}</span>
                        <span className="flex-shrink-0">|</span>
                        <RevealText value={o.orderer} masked={maskName(o.orderer)} iconSize={17} onDark />
                      </>
                    )}
                  </span>
                </div>
              </div>

              {idx === 0 ? (
                <>
                  {/* ─────────── 1단계: 주문 요약 (Figma 733:652) ─────────── */}
                  {stage === 'summary' && (
                    /* ── 한 장짜리 화면 ──
                       전엔 승인 → 시간설정 → 접수로 두 번 넘겼다. 피크타임엔 주문 하나에
                       손이 두 번 가고, 더 나쁜 건 **시간을 고를 때 주문 내용이 안 보였다**는
                       점이다. 몇 분이 걸릴지는 메뉴를 보고 정하는 건데 그걸 가리고 물었다.
                       왼쪽에 주문, 오른쪽에 시간과 버튼을 두면 보면서 고르고 바로 누른다.

                       왼쪽은 높이가 고정이고 넘치면 스크롤한다 — 메뉴가 많다고 오른쪽
                       접수 버튼이 화면 밖으로 밀려나면 안 된다. 잘린 걸 모르고 접수하는
                       일이 없도록 ScrollMoreHint 가 아래에 신호를 띄운다. */
                    <div className="flex-1 flex min-h-0">
                      {/* 왼쪽 — 주문 내역 */}
                      <div className="relative flex-1 min-w-0" style={{ width: LEFT_W }}>
                        <div ref={listRef} className="h-full overflow-y-auto px-[26px] pt-[30px] pb-[34px]">
                        {/* 메뉴 목록 — 메뉴명 | 수량, 그 아래 └ 단가 / └ 옵션 */}
                        {o.items.map((item, i) => (
                          <div key={i} className={`flex gap-[14px] ${i > 0 ? 'mt-[24px]' : ''}`}>
                            {/* 썸네일 131→84. 메뉴명 **왼쪽**에 둔다 — 오른쪽에 있을 땐
                                이름 길이에 따라 그림 자리가 들쭉날쭉해서, 메뉴가 여러 개면
                                그림들이 계단처럼 어긋나 보였다. 왼쪽이면 한 줄로 선다. */}
                            <div className="w-[84px] h-[84px] rounded-[6px] overflow-hidden flex-shrink-0 bg-[#F2F2F2]">
                              {item.imageUrl ? (
                                <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[28px]">🍽️</div>
                              )}
                            </div>
                            {/* 수량을 **오른쪽 끝 한 줄로 세운다.**
                                전엔 메뉴만 '이름 | 2개' 로 이름 뒤에 붙었고 옵션엔 아예 없었다.
                                그러면 "타코샐러드 2개에 과카몰리는 몇 개지"를 알 수가 없다
                                — 옵션은 수량 버튼으로 따로 담을 수 있어서 메뉴 수량과 다르다.
                                오른쪽에 세워 두면 주방이 숫자만 세로로 훑는다.

                                옵션은 optionDetails 로 그린다. options(문자열)는 2개 이상일 때
                                이름 뒤에 '×2' 를 붙여 두는데, 수량 칸이 따로 생긴 지금
                                그걸 쓰면 '과카몰리 ×2 ... 2' 로 같은 수를 두 번 말하게 된다.
                                값이 곧 이름인 옵션('12,500원')은 메뉴값이라 줄로 세우지 않는다. */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start gap-[10px]">
                                <span className="flex-1 min-w-0 text-[22px] font-semibold text-[#1E1E1E] truncate">
                                  {item.name}
                                </span>
                                <span className="flex-shrink-0 text-[22px] font-semibold text-[#1E1E1E] tabular-nums">
                                  {item.qty}
                                </span>
                              </div>
                              {/* 단가 줄은 뺐다. 바로 아래 '금액'이 같은 수를 들고 있어서
                                  한 건짜리 주문에선 같은 값이 두 번 찍혔고, 수량 칸이 생긴
                                  지금은 옵션 줄만 숫자를 들고 서 있는 게 더 깔끔하다.
                                  메뉴별 단가는 주문 상세·영수증에 그대로 남아 있다. */}
                              <div className="mt-[12px] flex flex-col gap-[10px]">
                                {(item.optionDetails ?? [])
                                  .filter(o => !isPriceOnlyOption(o.name, o.extraPrice))
                                  .map((o, oi) => (
                                    <div key={oi} className="flex items-start gap-[10px]">
                                      <span className="flex-1 min-w-0"><BranchLine>{o.name}</BranchLine></span>
                                      <span className="flex-shrink-0 text-[17px] font-light text-[#1E1E1E] leading-none tabular-nums">
                                        {o.qty}
                                      </span>
                                    </div>
                                  ))}
                              </div>
                            </div>
                          </div>
                        ))}

                        <div className="h-px bg-[#D9D9D9] my-[26px]" />

                        {/* 배달 건에서만 금액을 가른다.
                            포장·내점은 금액과 합계가 같은 수라, 같은 값을 두 줄로 두면
                            "둘 중 뭐가 받을 돈이지"를 만든다. 그땐 합계 한 줄이 맞다. */}
                        {(() => {
                          const fee = o.deliveryFee ?? 0
                          if (o.method !== '배달' || fee <= 0) {
                            return (
                              <div className="flex items-center justify-between">
                                <span className="text-[22px] font-semibold text-[#1E1E1E]">합계</span>
                                <span className="text-[26px] font-semibold text-[#1E1E1E]">{won(o.total)}</span>
                              </div>
                            )
                          }
                          // 메뉴 소계는 **DB 값**을 쓴다(합계 − 배달료로 역산하지 않는다).
                          // 역산하면 나중에 할인·봉투값 같은 줄이 생기는 순간 조용히 틀린다.
                          const menuAmount = o.menuSubtotal ?? (o.total - fee)
                          const feeSplit   = splitDeliveryFee(fee, deliveryTip.baseFee)
                          return (
                            <>
                              <div className="flex items-center justify-between">
                                <span className="text-[17px] font-semibold text-[#1E1E1E]">금액</span>
                                <span className="text-[20px] font-semibold text-[#1E1E1E]">{won(menuAmount)}</span>
                              </div>
                              <div className="mt-[14px] flex items-center justify-between">
                                <span className="text-[17px] font-semibold text-[#1E1E1E]">배달료</span>
                                <span className="text-[20px] font-semibold text-[#1E1E1E]">{won(fee)}</span>
                              </div>
                              {/* 기본/할증은 메뉴 옵션과 같은 'ㄴ' 가지로 붙인다 —
                                  위 배달료에 딸린 내역이지 새 항목이 아니라는 뜻이다.
                                  설정이 바뀌어 가를 수 없는 주문이면(splitDeliveryFee → null)
                                  이 두 줄만 빠지고 합계는 그대로 맞다. */}
                              {feeSplit && feeSplit.surcharge > 0 && (
                                <div className="mt-[10px] flex flex-col gap-[8px]">
                                  <div className="flex items-center justify-between">
                                    <BranchLine small>기본 배달료</BranchLine>
                                    <span className="text-[13px] font-light text-[#1E1E1E]">{won(feeSplit.base)}</span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <BranchLine small>할증 배달료</BranchLine>
                                    <span className="text-[13px] font-light text-[#1E1E1E]">{won(feeSplit.surcharge)}</span>
                                  </div>
                                </div>
                              )}
                              {/* 합계만 한 단 키운다(22/26). 위의 금액·배달료와 같은 크기였는데,
                                  그러면 세 줄이 같은 무게라 **지금 받을 돈이 어느 줄인지**가
                                  한눈에 안 잡혔다. 금액·배달료는 합계를 설명하는 내역이다. */}
                              <div className="mt-[18px] pt-[16px] border-t border-[#D9D9D9] flex items-center justify-between">
                                <span className="text-[22px] font-semibold text-[#1E1E1E]">합계</span>
                                <span className="text-[26px] font-semibold text-[#1E1E1E]">{won(o.total)}</span>
                              </div>
                            </>
                          )
                        })()}

                      </div>
                        <ScrollMoreHint targetRef={listRef} />
                      </div>

                      {/* 오른쪽 — 손님이 남긴 것 + 시간 설정 + 거부/접수.
                          세로 구분선을 둔다. 한때 뺐었다 — "좌우가 하는 일이 이미 달라서
                          선을 그으면 한 장으로 합친 뜻이 도로 갈린다"는 이유였는데,
                          그땐 오른쪽에 버튼밖에 없어서 빈 여백이 경계 노릇을 했다.
                          지금은 오른쪽 위에도 글 박스가 들어차서 여백이 사라졌고,
                          선이 없으니 왼쪽 금액과 오른쪽 주소가 한 덩어리로 붙어 보인다. */}
                      <div
                        className="flex-shrink-0 flex flex-col border-l border-[#E9E6E3]"
                        style={{ width: RIGHT_W }}
                      >
                        <div className="flex-1 overflow-y-auto px-[22px] pt-[24px] pb-[14px] flex flex-col">
                        {/* 요청사항 · 배달 정보 — **오른쪽 맨 위**.
                            전엔 왼쪽 합계 아래에 있었다. 그런데 거기는 메뉴가 길면
                            스크롤 밖으로 밀려나는 자리다. 주소와 '문 앞에 놔주세요'는
                            접수를 누르기 전에 **반드시** 읽어야 하는 값이라,
                            버튼과 같은 칼럼에 두고 절대 안 밀리게 한다. */}
                        <SideInfo order={o} />

                        {/* 시간 고르는 영역은 **칼럼 맨 아래**, 거부·접수 버튼 바로 위에 붙인다.
                            위의 요청사항·주소는 '읽는 것'이고 여기부터는 '누르는 것'이라,
                            손이 가는 것들끼리 모아 두면 시선이 위에서 아래로 한 번만 흐른다.
                            전엔 가운데(my-auto)였는데 그러면 주소 박스와 스테퍼 사이가
                            떠서 둘 다 어중간한 자리에 있었다.

                            justify-end 가 아니라 mt-auto 인 이유: 스크롤 컨테이너에
                            justify-* 를 주면 내용이 넘칠 때 **위쪽이 잘린 채 스크롤로도
                            못 올라간다.** margin auto 는 넘치는 순간 0으로 풀려서 그 문제가 없다. */}
                        <div className="mt-auto">
                        {/* 손님 기준 결과를 맨 위에 — 아래 스테퍼·칩은 "분"만 다루지만
                            점주가 실제로 판단할 때 필요한 건 몇 시에 가져가느냐다.
                            스테퍼를 돌리면 분과 시각이 같이 움직인다. */}
                        {/* 윗줄은 **손님이 주문할 때 고른 시간**이다. 스테퍼를 돌려도 움직이지 않는다 —
                            점주가 조리시간을 바꾼다고 손님이 한 말이 바뀌지는 않으니까.
                            전엔 여기도 prepMins 를 썼는데, 그러면 "손님은 5분 후에 수령할 수 있어요"가
                            점주의 입력을 손님의 요청인 척 되돌려주는 꼴이었다. */}
                        {(() => {
                          const req = o.requestedPickupMinutes
                          // 배달은 손님이 수령 시간을 고르는 자리가 애초에 없다.
                          // 고르지 않은 게 아니라 **물어본 적이 없는 것**이라,
                          // 안 골랐다고 적으면 손님이 건너뛴 것처럼 읽힌다.
                          if (req == null && o.method === '배달') return null
                          if (req == null) return (
                            <div className="text-[15px] font-normal text-[#787878] mb-[28px]">
                              손님이 수령 시간을 고르지 않았어요
                            </div>
                          )
                          if (req === 0) return (
                            <div className="text-[15px] font-normal text-[#414141] mb-[28px]">
                              손님은 <span className="font-semibold text-[#1E1E1E]">지금 바로</span>
                              {o.method === '배달' ? ' 배달 출발을 원해요' : ' 받으러 와요'}
                            </div>
                          )
                          return (
                            <div className="text-[15px] font-normal text-[#414141] mb-[28px]">
                              손님은 <span className="font-semibold text-[#1E1E1E]">{req}분 후({readyClock(req, new Date(o.createdAt))})</span>에
                              {o.method === '배달' ? ' 배달 출발을 원해요' : ' 수령하길 원해요'}
                            </div>
                          )
                        })()}

                        {/* 스테퍼 — −가 왼쪽, +가 오른쪽.
                            Figma 는 반대였는데, 수를 왼쪽부터 읽는 자리에서 왼쪽이 +면
                            늘리려다 줄이는 일이 생긴다. 계산기·수량 버튼의 관례를 따른다. */}
                        {/* ± 를 숫자 **양옆에 붙인다.** 전엔 justify-between 으로 칼럼
                            양 끝에 밀어 놨는데, 오른쪽 칼럼이 420 으로 넓어지면서 버튼과
                            숫자가 손가락 한 뼘씩 떨어졌다. 한 덩어리로 보여야 '이 수를
                            올리고 내리는 버튼'으로 읽힌다. */}
                        <div className="flex items-center justify-center gap-[20px]">
                          <StepBtn onClick={() => setPrepMins(p => Math.max(1, p - 1))} kind="minus" />
                          <span className="text-[31px] font-semibold text-[#1E1E1E] leading-none tabular-nums w-[96px] text-center">
                            {prepMins}분
                          </span>
                          <StepBtn onClick={() => setPrepMins(p => Math.min(90, p + 1))} kind="plus" />
                        </div>

                        {/* 프리셋 칩 4×2 */}
                        {/* 4열 × 2행 고정. flex-wrap 으로 두면 폭이 358이라 한 줄에 5개가 들어가
                            5+3으로 깨진다 — Figma 좌표(폭 57 · 간격 10 · 총 258 가운데정렬) 그대로 그리드로 박는다 */}
                        {/* mb-[10px] — 안내 박스를 뺐더니 칩이 거부·접수 버튼에 바로 붙었다.
                            터치 POS 라 두 덩어리가 닿아 있으면 40분을 누르려다 접수가 눌린다. */}
                        <div className="mt-[20px] mb-[10px] grid grid-cols-4 gap-x-[10px] gap-y-[12px] w-[258px] mx-auto">
                          {PREP_PRESETS.map(mins => (
                            <button
                              key={mins}
                              onClick={() => setPrepMins(mins)}
                              className={`w-[57px] py-[8px] rounded-[10px] border text-[15px] font-medium transition-colors
                                ${prepMins === mins
                                  ? 'bg-[#6A635E] text-[#F9F9F9] border-[#6A635E]'
                                  : 'bg-transparent text-[#414141] border-[#D9D9D9] hover:bg-[#F2F2F2]'}`}>
                              {mins}분
                            </button>
                          ))}
                        </div>

                        </div>
                      </div>

                        {/* 거부 : 접수 = 1 : 2.2 (Figma 733:652/673) */}
                        <div className="flex-shrink-0 px-[22px] pb-[26px] flex gap-[6px]">
                          <button
                            onClick={() => setStage('reject')}
                            className={`${BTN} w-[92px] flex-shrink-0 bg-[#FFEFEF] text-[#FF676F] hover:brightness-95`}
                          >
                            거부
                          </button>
                          <button
                            onClick={handleApprove}
                            className={`${BTN} flex-1 bg-[#2C261F] text-[#F9F9F9] hover:opacity-90`}
                          >
                            접수
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ─────────── 2B단계: 거부 사유 (Figma 없음 — 같은 디자인 언어로) ─────────── */}
                  {stage === 'reject' && (
                    <>
                      <div className="flex-1 overflow-y-auto px-[26px] pt-[40px] pb-[14px]">
                        <div className="text-[18px] font-semibold text-[#1E1E1E] mb-[20px]">거부 사유를 선택해주세요</div>
                        <div className="grid grid-cols-2 gap-[10px]">
                          {REJECT_REASONS.map(r => (
                            <button key={r} onClick={() => setReason(r)}
                              className={`py-[12px] rounded-[10px] border text-[15px] font-medium transition-colors
                                ${reason === r
                                  ? 'bg-[#FFEFEF] text-[#FF676F] border-[#FF676F]'
                                  : 'bg-transparent text-[#414141] border-[#D9D9D9] hover:bg-[#F2F2F2]'}`}>
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex-shrink-0 px-[26px] pb-[26px] flex gap-[6px]">
                        <button
                          onClick={() => setStage('summary')}
                          className={`${BTN} w-[110px] flex-shrink-0 bg-[#F2F2F2] text-[#414141] hover:brightness-95`}
                        >
                          이전
                        </button>
                        <button
                          onClick={handleReject}
                          disabled={!reason}
                          className={`${BTN} flex-1 bg-[#FFEFEF] text-[#FF676F] hover:brightness-95 disabled:opacity-40`}
                        >
                          거부 확정
                        </button>
                      </div>
                    </>
                  )}
                </>
              ) : (
                /* 대기 중인 다음 주문 — 읽기 전용 미리보기 */
                <div className="flex-1 overflow-y-auto px-[26px] pt-[40px] pb-[26px] pointer-events-none">
                  {o.items.map((item, i) => (
                    <div key={i} className={i > 0 ? 'mt-[16px]' : ''}>
                      <div className="text-[15px] font-semibold text-[#1E1E1E] truncate">
                        {item.name} | {item.qty}개
                      </div>
                      {item.options.length > 0 && (
                        <div className="mt-[8px] flex flex-col gap-[8px]">
                          {item.options.map((opt, oi) => <BranchLine key={oi} small>{opt}</BranchLine>)}
                        </div>
                      )}
                    </div>
                  ))}
                  <div className="h-px bg-[#D9D9D9] my-[20px]" />
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#1E1E1E]">합계</span>
                    <span className="text-[15px] font-semibold text-[#1E1E1E]">{won(o.total)}</span>
                  </div>
                </div>
              )}
            </div>
          ))}
      </div>
    </div>
  )
}

/** Figma 578:1092 — 메뉴 하위 줄 앞의 └ 꺾쇠. 1.2px 선 2개(18px)를 테두리로 그린다 */
/**
 * 헤더 맨 왼쪽 시간 박스.
 *
 * 주문번호·이용방법 옆에서 **"언제까지냐"** 하나만 말한다.
 *   포장    → '픽업까지'  · 남은 N분
 *   매장식사 → '방문까지'  · 남은 N분
 *   배달    → '주문 시간' · 들어온 시각
 *
 * 배달만 다른 이유 — 배달은 손님이 수령 시간을 고르는 자리가 없다.
 * 셀 기준이 없으니 '배달까지 N분'은 지어낸 수가 된다. 대신 들어온 시각을 적는다.
 * (포장·매장식사인데 손님이 시간을 안 골랐을 때도 같은 이유로 시각을 적는다)
 *
 * 남은 시간은 **지금 기준**이다. 손님이 고른 분수를 그대로 적으면 팝업이 떠 있는
 * 동안 점점 거짓말이 된다. now 가 20초마다 흐른다.
 */
function HeaderTimeBox({ order, now }: { order: Order; now: number }) {
  const req = order.requestedPickupMinutes

  // 셀 기준이 없으면 박스를 아예 안 띄운다.
  //   · 배달 — 손님이 수령 시간을 고르는 자리가 애초에 없다
  //   · 포장·매장식사인데 손님이 안 고른 경우
  // 전엔 이때 '주문 시간 + 시각'을 대신 적었는데, 그 시각은 이미 헤더 오른쪽에
  // '11.2 17:31' 로 나와 있다. 같은 사실을 두 번 적으면서 자리만 차지했다.
  // 이 박스가 답하는 질문은 "얼마나 남았나" 하나다. 답이 없으면 질문도 치운다.
  if (order.method === '배달' || req == null) return null

  const label = order.method === '포장' ? '픽업까지' : '방문까지'
  const leftMs = new Date(order.createdAt).getTime() + req * 60_000 - now
  // 올림이라 30초 남았을 때 '1분'이 된다. 내림이면 '0분'이 되어 이미 지난 것처럼 읽힌다.
  const left  = Math.ceil(leftMs / 60_000)
  const value = left <= 0 ? '지금' : `${left}분`

  return (
    // 라벨 위, 값 아래. 라벨은 얇게 값은 크게 — 읽어야 하는 건 수(N분)이고
    // '픽업까지'는 그 수가 무엇인지 알려주는 꼬리표다.
    <div className="flex-shrink-0 self-center mx-[14px] rounded-[10px] bg-[#E8E4E2] px-[14px] py-[9px] text-center">
      <div className="text-[13px] font-normal leading-none text-[#2C261F]">{label}</div>
      <div className="mt-[7px] text-[26px] font-bold leading-none text-[#2C261F] tabular-nums">{value}</div>
    </div>
  )
}

/**
 * 오른쪽 위 — 손님이 남긴 것들(요청사항 · 배달 주소 · 연락 요청).
 *
 * 라벨 폭을 고정한다. 값이 세로로 한 줄에 서야 "주소 / 상세 / 요청사항"을
 * 위아래로 훑을 수 있다 — 라벨이 글자 수대로 흔들리면 값의 시작점도 흔들린다.
 * (홈 상세의 DeliveryRow 와 같은 규칙이다.)
 */
function SideInfo({ order }: { order: Order }) {
  const { deliveryAddress, deliveryDetail, deliveryNote, customerNote } = parseNote(order.remarks)
  // 배달 주소가 없는 주문(포장·내점)은 note 전체가 가게 요청사항이다
  const note = customerNote || (!deliveryAddress ? order.remarks : '')
  if (!note && !deliveryAddress && !order.phone) return null

  return (
    <div className="mb-[22px]">
      {/* '가게 요청사항' 라벨은 안 붙인다. 이 팝업에서 회색 박스에 담긴 자유 문장은
          이것뿐이라 박스 자체가 라벨 노릇을 한다(홈 상세도 같은 이유로 뺐다). */}
      {note && (
        <div className="rounded-[13px] bg-[#F2F2F2] px-[16px] py-[12px] text-[16px] font-semibold text-[#1E1E1E] leading-[1.45] whitespace-pre-wrap">
          {note}
        </div>
      )}
      {(order.phone || deliveryAddress) && (
        <div className={`rounded-[13px] bg-[#F2F2F2] px-[16px] py-[13px] flex flex-col gap-[7px] ${note ? 'mt-[10px]' : ''}`}>
          {/* 전화번호는 가린 채로 둔다 — 팝업은 카운터 앞에서 손님에게 그대로 보이는
              화면이라, 앞사람 번호가 뒷사람 눈에 띄면 안 된다. 눌러서 펴 볼 수 있고
              복사는 가린 상태에서도 **진짜 값**이 복사된다(RevealText · CopyButton). */}
          {order.phone && <SideRow label="전화번호" value={order.phone} masked={maskPhone(order.phone)} />}
          {deliveryAddress && <SideRow label="기본주소" value={deliveryAddress} />}
          {deliveryDetail && <SideRow label="상세주소" value={deliveryDetail} />}
          {/* 요청사항은 자르지 않는다. 주소는 잘려도 뒤가 짐작되지만, 요청사항은
              잘린 뒷부분이 **정작 중요한 말**인 경우가 많다("1층 경비실에 맡겨주세요"). */}
          {deliveryNote && <SideRow label="배달요청사항" value={deliveryNote} wrap />}
        </div>
      )}
    </div>
  )
}

/** 라벨 · 값 · 복사 한 줄. masked 를 주면 가린 채 보여주고 눌러서 편다 */
function SideRow({ label, value, masked, wrap = false }: { label: string; value: string; masked?: string; wrap?: boolean }) {
  const valueCls = `text-[15px] font-medium text-[#1E1E1E] leading-[1.5] ${wrap ? 'whitespace-pre-wrap break-words' : 'truncate'}`
  return (
    <div className="flex items-start gap-[10px]">
      <span className="flex-shrink-0 text-[14px] font-normal text-[#8C8379] leading-[1.5]" style={{ width: 86 }}>
        {label}
      </span>
      <span className={`flex-1 min-w-0 ${masked ? 'flex items-center' : valueCls}`}>
        {masked ? <RevealText value={value} masked={masked} className={valueCls} iconSize={13} /> : value}
      </span>
      {/* 복사 버튼을 **값 글자 첫 줄 높이**의 가운데에 맞춘다 — items-start 라
          그냥 두면 아이콘이 줄 윗변에 붙어 글자보다 위로 떠 보인다 */}
      <span className="flex-shrink-0 flex items-center" style={{ height: '1.5em', fontSize: 15 }}>
        <CopyButton text={value} variant="black" />
      </span>
    </div>
  )
}

function BranchLine({ children, small = false }: { children: React.ReactNode; small?: boolean }) {
  const arm = small ? 9 : 12
  return (
    <div className="flex items-start">
      <span
        className="border-l border-b border-[#1E1E1E] flex-shrink-0 mr-[3px]"
        style={{ width: arm, height: arm, marginTop: small ? 1 : 2 }}
      />
      <span className={`${small ? 'text-[13px]' : 'text-[17px]'} font-light text-[#1E1E1E] leading-none`}>
        {children}
      </span>
    </div>
  )
}

/** Figma 557:4384/4393 — 소요시간 ± 버튼 (73×67 → 47×43, bg #F2F2F2, 아이콘 #787878) */
function StepBtn({ onClick, kind }: { onClick: () => void; kind: 'plus' | 'minus' }) {
  return (
    <button
      onClick={onClick}
      className="w-[47px] h-[43px] rounded-[10px] bg-[#F2F2F2] hover:bg-[#E8E4E2] flex items-center justify-center flex-shrink-0 transition-colors"
      aria-label={kind === 'plus' ? '1분 늘리기' : '1분 줄이기'}
    >
      <span className="relative block w-[16px] h-[16px]">
        <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[16px] h-[2px] rounded-[5px] bg-[#787878]" />
        {kind === 'plus' && (
          <span className="absolute top-0 left-1/2 -translate-x-1/2 h-[16px] w-[2px] rounded-[5px] bg-[#787878]" />
        )}
      </span>
    </button>
  )
}
