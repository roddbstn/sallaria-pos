import { won, orderToPayload, parseNote } from '../../lib/ipc'
import { maskName } from '../../lib/mask'
import RevealText from '../ui/RevealText'
import CopyButton from '../ui/CopyButton'
import { isKnownCancelReason } from '../../lib/cancel-reason'
import { pickupClock, pickupLabel } from '../../lib/pickup-time'
import type { Order } from '../../lib/mock-data'
import type { DeliveryTipBasis } from '../../hooks/useDeliveryTip'
import { splitDeliveryFee, surchargeDistanceM, formatSurchargeDistance } from '../../lib/delivery-fee'
import ScrollMoreHint from '../ui/ScrollMoreHint'
import { useRef } from 'react'

// 홈 우측의 주문 상세.
//
// 모달이 아니라 **고정 패널**이다. 조리하면서 보는 화면이라, 한 건 보려고 열고 닫는 동작이
// 끼면 안 된다. (신규 주문 팝업은 그대로 모달로 둔다 — 그건 "받을래 말래"를 묻는 거라
// 하던 일을 멈추게 하는 게 맞다.)
//
// 여기 담기는 건 우선순위 4·5 — 옵션과 요청사항이다. 목록 카드에서 뺀 둘이 여기 있다.

/** 카드와 같은 축약 — '매장 식사'는 길어서 주문번호를 밀어낸다 */
const METHOD_SHORT: Record<string, string> = {
  '포장': '포장', '배달': '배달', '매장 식사': '매장',
}

/** 주문 시각 — '10/16 14:08' */
/** 시:분만. 홈은 오늘 것만 보여주므로 날짜는 군더더기다 */
function clockOnly(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function orderedAtLabel(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** "8,900원" 처럼 가격이 곧 이름인 필수 옵션은 메뉴값이라 줄로 세우지 않는다 */
function isPriceOption(name: string): boolean {
  return /^\d[\d,]*원$/.test(name)
}

export default function HomeOrderDetail({
  order, onNotify, notified, onComplete, onCancel, onReprint, busy, deliveryTip,
}: {
  order:      Order
  /** 매장이 정해 둔 배달팁 기준(기본팁·기본거리) — 배달료를 기본/할증으로 가르고
   *  할증 거리를 역산하는 데 쓴다. 모르면 각각 null */
  deliveryTip?: DeliveryTipBasis
  /** 준비 알림 — 손님에게만 알린다. 주문은 목록에 남는다 */
  onNotify:   () => void
  /** 이 세션에서 이미 알림을 보냈나 */
  notified:   boolean
  onComplete: () => void
  onCancel:   () => void
  onReprint:  () => void
  busy:       boolean
}) {
  const qty  = order.items.reduce((s, it) => s + it.qty, 0)
  const note = parseNote(order.remarks)
  const bodyRef     = useRef<HTMLDivElement>(null)
  /** 호버 스크롤이 멈출 자리 — 표 머리글이 맨 위에 서면 거기서부터 읽으면 된다 */
  const menuHeadRef = useRef<HTMLDivElement>(null)
  const isDelivery = order.method === '배달'
  const feeSplit   = splitDeliveryFee(order.deliveryFee, deliveryTip?.baseFee)
  /** 할증을 만든 거리(기본거리 초과분). 옛 주문엔 거리가 없어서 자주 null 이다 */
  const extraDistM = surchargeDistanceM(order.deliveryDistanceM, deliveryTip?.baseDistanceM)
  const isCancelled = order.status === '취소'
  /**
   * 취소 사유.
   *
   * 1순위는 orders.cancel_reason (0079). 사유 전용 칸이라 추측할 게 없다.
   *
   * 2순위는 note 추측. 0079 전에는 cancel_order 가 사유를 note 에 **덮어썼다.**
   * 그래서 옛 취소 건의 note 는 사유이기도 하고 손님 요청사항이기도 하다.
   * 그냥 쓰면 **손님이 쓴 '수저·포크 O' 가 취소 사유로 둔갑하므로**, 고정 목록에
   * 있는 말일 때만 사유로 본다(lib/cancel-reason.ts).
   * 0079 백필이 그중 글자가 똑같은 건만 옮겼고, 나머지는 영구히 모른다.
   */
  const cancelReason = !isCancelled ? ''
    : order.cancelReason
      || (isKnownCancelReason(note.customerNote) ? (note.customerNote as string) : '')
  /** 이미 끝난 주문 — 완료·취소. 더 할 수 있는 게 없다(영수증 재출력만 남는다) */
  const isSettled  = order.status === '완료' || isCancelled

  return (
    <div className="h-full bg-[#FCFCFC] rounded-[14px] flex flex-col overflow-hidden">
      {/* 헤더 — 주문번호 + 영수증 재출력 */}
      <div className="flex-shrink-0 px-[28px] pt-[22px] pb-[16px] flex items-center justify-between gap-[16px]">
        {/* 카드와 같은 표기 — #번호 | 이용방법.
            이용방법에 truncate 를 걸지 않는 이유는 HomeOrderCard 와 같다 —
            '배..' 는 아무 뜻도 없다. 자를 거면 번호를 자른다. */}
        <span className="flex flex-col min-w-0 overflow-hidden">
        <span className="flex items-baseline min-w-0 overflow-hidden">
          <span className="text-[34px] leading-none font-semibold text-[#1E1E1E] tabular-nums truncate">
            #{order.orderNumber ?? order.code.slice(0, 5)}
          </span>
          {/* 글자 | 대신 1px 막대. font-light 로는 더 얇아지지 않고, 글꼴마다 굵기가 달라진다.
              실제 선으로 그리면 두께를 정확히 잡을 수 있다(baseline 정렬이라 self-center 로 가운데). */}
          <span className="self-center w-px h-[24px] bg-[#1E1E1E] mx-[8px] flex-shrink-0" />
          {/* 카드와 같은 규칙 — 이용방법도 주문번호와 같은 색 */}
          <span className="text-[34px] leading-none font-semibold text-[#1E1E1E] flex-shrink-0 whitespace-nowrap">
            {METHOD_SHORT[order.method] ?? order.method}
          </span>
        </span>
        {/* 주문 시각 — 이용방법 바로 아래. '주문' 글자는 뺐다. 이 화면은 오늘 것만
            보여주므로 날짜도 군더더기고, 남는 건 숫자 네 자리뿐이라 한눈에 읽힌다. */}
        <span className="text-[17px] font-normal text-[#787878] tabular-nums mt-[6px]">
          {clockOnly(order.createdAt)}
        </span>
        </span>
        <button
          onClick={onReprint}
          className="pressable flex-shrink-0 h-[42px] px-[18px] rounded-[21px] border border-[#D9D9D9] bg-[#FCFCFC] text-[16px] font-medium text-[#414141] hover:bg-[#F2F2F2]"
        >
          영수증 재출력
        </button>
      </div>

      {/* 본문. 바깥을 relative 로 한 겹 두르는 이유: 힌트 두 개가 스크롤을 따라
          움직이면 안 된다 — 천장·바닥에 **붙어 있어야** 신호다. */}
      <div className="relative flex-1 min-h-0">
      <div ref={bodyRef} className="h-full overflow-y-auto px-[28px]">
        {/* 취소 사유 — **요청사항과 별개의 박스**로, 그 위에 둔다.
            전엔 요청사항 박스를 취소 사유로 바꿔치기했다. 그러면 점주가 고른 사유가
            손님이 쓴 요청사항 자리에 앉아서, 누가 쓴 말인지가 섞인다.
            둘은 성격이 다른 정보라 자리도 따로 가져야 한다.

            ⚠️ 0079 **이전에** 취소된 주문은 사유가 note 를 덮어써서, 손님이 쓴 말과
               배달 주소가 지워져 있다(취소된 배달 4건 중 3건에서 [배달주소]가
               사라져 있었다). 그래서 옛 건은 아래 요청사항 박스가 비어 보이고,
               사유도 '기록되지 않았어요'로 남는 게 있다 — 복구할 방법이 없다.
               앞으로 취소되는 건은 cancel_reason 에 따로 들어간다. */}
        {isCancelled && (
          <div className="mb-[12px] rounded-[10px] bg-[#FFEFEF] px-[14px] py-[12px]">
            <div className="text-[15px] font-normal text-[#C92A2A] mb-[4px]">주문 취소 사유</div>
            <div className="text-[19px] font-medium text-[#2C261F] leading-relaxed">
              {cancelReason || '사유가 기록되지 않았어요'}
            </div>
            {order.cancelledAt && (
              <div className="text-[15px] font-normal text-[#787878] mt-[6px] tabular-nums">
                {orderedAtLabel(order.cancelledAt)} 취소
              </div>
            )}
          </div>
        )}

        {/* 요청사항 — 놓치면 음식을 다시 만든다.
            '요청사항' 라벨은 뺐다. 주황 박스가 이 화면에 하나뿐이라 박스 자체가 라벨 역할을 한다.
            (취소 박스는 빨강이라 색으로 갈린다) */}
        {(() => {
          // 위에서 사유로 쓴 문장은 여기서 뺀다 — 같은 글자가 두 박스에 뜨면
          // 손님이 쓴 건지 점주가 고른 건지 더 헷갈린다
          const req = [cancelReason ? null : note.customerNote, note.deliveryNote]
            .filter(Boolean).join(' / ')
          if (!req) return null
          return (
            <div className="mb-[16px] rounded-[10px] bg-[#FFF4E8] px-[14px] py-[11px]">
              <div className="text-[19px] font-semibold text-[#2C261F] leading-relaxed">{req}</div>
            </div>
          )
        })()}

        {/* 고객 정보 — 라벨 + 값 + 복사.
            **전화번호는 이용방법과 상관없이** 여기 둔다. 포장·내점도 "다 됐는데 안
            오신다", "빠진 게 있다" 로 전화를 걸고, 그때 번호가 가려져 있으면 누를
            것이 한 번 더 는다.
            주소 세 줄은 배달에만 붙는다 — 포장·내점엔 배달할 곳이 없다.
            붙여 넣는 곳이 보통 둘로 갈려 있어서(도로명 / 상세) 줄과 버튼도 나눈다. */}
        {(order.phone || (isDelivery && note.deliveryAddress)) && (
          <div className="mb-[16px] rounded-[10px] bg-[#F2F0EE] px-[16px] py-[13px] flex flex-col gap-[7px]">
            {order.phone && (
              <DeliveryRow label="전화번호" value={order.phone} />
            )}
            {isDelivery && note.deliveryAddress && (
              <DeliveryRow label="기본주소" value={note.deliveryAddress} />
            )}
            {isDelivery && note.deliveryDetail && (
              <DeliveryRow label="상세주소" value={note.deliveryDetail} />
            )}
            {isDelivery && note.deliveryNote && (
              <DeliveryRow label="배달요청사항" value={note.deliveryNote} />
            )}
          </div>
        )}

        {/* 메뉴 표 */}
        {/* 머리글 밑줄도 아래 행 구분선과 같은 #E5E5E5. 잉크색(#2C261F)으로 그었더니
            머리글만 표에서 떨어져 나와 보였다 — 여기 글자는 13px 회색이라 굵은 선이 과하다. */}
        <div ref={menuHeadRef} className="flex items-end border-b border-[#E5E5E5] pb-[8px] text-[17px] font-normal text-[#787878]">
          <span className="flex-1">메뉴</span>
          <span className="w-[64px] text-center">수량</span>
          <span className="w-[100px] text-right">금액</span>
        </div>

        {order.items.map((it, i) => {
          const opts = (it.optionDetails ?? []).filter(o => !isPriceOption(o.name))
          return (
            // 메뉴끼리는 선으로 가르지 않는다 — 줄바꿈과 여백만으로 이미 갈린다.
            // 선을 그으면 메뉴 하나하나가 **따로 접수할 항목**처럼 보여서, 한 주문을
            // 여러 건으로 읽게 된다. 마지막 메뉴 아래 선은 남긴다 — 거기부터는
            // 배달료·최종금액이라 성격이 다르다.
            <div key={i} className={`py-[12px] ${i === order.items.length - 1 ? 'border-b border-[#E5E5E5]' : ''}`}>
              <div className="flex items-start">
                <span className="flex-1 text-[22px] font-medium text-[#1E1E1E] pr-[8px]">{it.name}</span>
                <span className="w-[64px] text-center text-[22px] font-medium text-[#1E1E1E] tabular-nums">{it.qty}</span>
                <span className="w-[100px] text-right text-[22px] font-medium text-[#1E1E1E] tabular-nums">
                  {won(it.price * it.qty)}
                </span>
              </div>
              {/* 옵션 추가가격은 **옵션 이름 바로 뒤**에 괄호로 붙인다.
                  전엔 오른쪽 금액 칸에 세워서 메뉴 금액 바로 아래 줄에 '+500원'이 찍혔다.
                  그런데 위 금액은 이미 옵션값이 더해진 값이라, 한 번 더 더해야 하는 것처럼
                  읽혔다. 이름 뒤에 붙이면 "이 옵션 때문에 500원"으로 읽힌다. */}
              {opts.map((o, j) => (
                <div key={j} className="mt-[4px] text-[19px] font-normal text-[#787878] pl-[14px]">
                  {o.name}
                  {o.extraPrice ? <span className="text-[#ADADAD]"> (+{won(o.extraPrice)})</span> : null}
                </div>
              ))}
            </div>
          )
        })}

        {/* 배달료는 메뉴가 아니라 별도 줄 — 영수증과 같은 규칙.
            합계 아래에 **기본 / 할증**을 한 단 들여써서 붙인다. 9,200원만 보면
            "왜 이렇게 비싸냐"가 되고, 4,000 + 5,200 으로 갈라 놓으면 거리 때문이라는
            게 설명 없이 읽힌다. 할증이 0 이면 가를 게 없어서 합계만 둔다. */}
        {isDelivery && (order.deliveryFee ?? 0) > 0 && (
          <div className="py-[12px] border-b border-[#E5E5E5]">
            <div className="flex items-center">
              <span className="flex-1 text-[19px] font-medium text-[#414141]">배달료</span>
              <span className="w-[64px]" />
              <span className="w-[100px] text-right text-[19px] font-medium text-[#414141] tabular-nums">
                {won(order.deliveryFee ?? 0)}
              </span>
            </div>
            {feeSplit && feeSplit.surcharge > 0 && (
              <>
                <div className="flex items-center mt-[6px]">
                  <span className="flex-1 text-[17px] font-normal text-[#8C8379] pl-[14px]">기본 배달료</span>
                  <span className="w-[64px]" />
                  <span className="w-[100px] text-right text-[17px] font-normal text-[#8C8379] tabular-nums">
                    {won(feeSplit.base)}
                  </span>
                </div>
                <div className="flex items-center mt-[2px]">
                  <span className="flex-1 text-[17px] font-normal text-[#8C8379] pl-[14px]">
                    할증 배달료
                    {/* 할증이 **왜** 붙었는지는 금액만으론 안 읽힌다. 기본거리를 얼마나
                        넘었는지를 붙이면 "멀어서"가 설명 없이 들어온다.
                        거리를 모르는 옛 주문(2026-10 이전)에선 이 괄호만 빠진다. */}
                    {extraDistM != null && (
                      <span className="text-[#ADADAD]"> ({formatSurchargeDistance(extraDistM)})</span>
                    )}
                  </span>
                  <span className="w-[64px]" />
                  <span className="w-[100px] text-right text-[17px] font-normal text-[#8C8379] tabular-nums">
                    {won(feeSplit.surcharge)}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {/* 최종금액 */}
        {/* 메뉴 줄과 같은 크기·굵기(19/medium) — 표의 마지막 줄로 읽히게 */}
        <div className="flex items-center py-[16px]">
          <span className="flex-1 text-[22px] font-medium text-[#1E1E1E]">최종금액</span>
          <span className="w-[64px] text-center text-[22px] font-medium text-[#1E1E1E] tabular-nums">{qty}</span>
          <span className="w-[100px] text-right text-[22px] font-medium text-[#1E1E1E] tabular-nums">
            {won(order.total)}
          </span>
        </div>

        {/* 고객 정보 — **배달이 아닐 때만.**
            배달은 위쪽 박스에 전화·주소를 이미 펼쳐 놨고, 거래처 이름은 왼쪽 주문 카드에
            그대로 있다. 같은 값을 아래에 한 번 더 두면 메뉴가 그만큼 화면 밖으로 밀린다
            — 정작 봐야 하는 건 메뉴다.
            포장·매장은 이 블록이 유일한 자리라 그대로 둔다(그쪽은 손님이 카운터 앞에
            서 있어서 이름·전화를 가려 둔다). */}
        {!isDelivery && (
        <div className="rounded-[10px] bg-[#F7F7F7] px-[14px] py-[12px] mb-[16px]">
          {order.requestedPickupMinutes != null && (
            <div className="mb-[6px]">
              <span className="text-[15px] font-normal text-[#787878] tabular-nums">
                예상 도착시간 {pickupClock(order.createdAt, order.requestedPickupMinutes)}
                <span className="text-[#ADADAD]"> ({pickupLabel(order.requestedPickupMinutes)})</span>
              </span>
            </div>
          )}
          <div className="flex items-center gap-[4px] text-[17px] font-normal text-[#1E1E1E] min-w-0">
            <span className="truncate">{order.accountName}</span>
            <span className="text-[#787878] flex-shrink-0">·</span>
            <RevealText
              key={`n-${order.code}`}
              value={order.orderer} masked={maskName(order.orderer)}
              className="text-[#787878] flex-shrink-0" iconSize={13}
            />
          </div>
          {/* 전화번호는 위 박스로 올라갔다 — 이용방법과 상관없이 거기 하나뿐이다 */}
        </div>
        )}
      </div>

      {/* 위로 — 내려온 적이 있을 때만 천장에 뜬다. 이용방법을 가리지 않는다:
          어느 주문이든 한 번 내려가면 머리글·요청사항이 화면 밖으로 나가는데,
          그걸 다시 보려고 손으로 스크롤을 거슬러 올리는 게 제일 번거롭다. */}
      <ScrollMoreHint direction="up" targetRef={bodyRef} hoverScroll />

      {/* 아래로 더 있어요 — 배달은 위에 주소 박스가 들어가면서 메뉴가 접힌 아래로
          밀린다. 마우스를 올려 두면 저절로 내려간다(ScrollMoreHint). */}
      <ScrollMoreHint
        targetRef={bodyRef}
        hoverScroll
        /* 말풍선은 **배달일 때만**. 배달은 위에 주소 박스가 들어가면서 메뉴가
           통째로 접힌 아래로 밀리지만, 포장·매장은 보통 한 화면에 들어간다 —
           안 가려진 화면에서 "내려 보세요"는 할 말이 아니다. */
        tooltip={isDelivery ? '마우스를 올려주세요!' : undefined}
        stopAtRef={menuHeadRef}
      />
      </div>

      {/* 액션 — 세 개. 가장 오른쪽이 가장 크고 유일하게 색을 쓴다(주 동작 자리).
          그 자리를 **준비 알림**이 가진다. 한 주문에서 가장 자주 누르고, 늦으면
          손님이 헛걸음하는 버튼이기 때문이다.

          전엔 '준비 완료' 하나가 알림과 마감을 같이 했다. 그래서 손님에게 알리는
          순간 주문이 목록에서 사라졌다 — 만들어 놨지만 아직 안 가져간 주문이
          화면 어디에도 없었다. 선결제 픽업 매장에서 그 구간이 제일 긴데도.
          이제 셋으로 나눈다:
            주문 거부 — 돈이 환원되고 손님에게 취소가 간다. 그래서 가장 작고 가장 왼쪽
            처리 완료 — 목록에서 내린다. **알림 전에도 누를 수 있다** —
                       알리기 전에 손님이 그냥 가져가는 일이 흔하다
            준비 알림 — 손님에게만 알린다. 주문은 남는다. **여러 번 눌러도 된다** —
                       손님이 안 오면 다시 불러야 한다

          **이미 끝난 주문에는 안 보인다.** 완료·취소된 건에 버튼이 그대로 떠 있으면
          아직 할 일이 남은 것처럼 읽히고, 피크타임에 잘못 누르면 끝난 주문을 다시
          건드린다. 탭이 아니라 **주문 자체의 상태**로 판단한다. */}
      {!isSettled && (
        <div className="flex-shrink-0 px-[28px] py-[18px] flex gap-[12px]">
          <button
            onClick={onCancel}
            disabled={busy}
            className="pressable w-[118px] h-[88px] rounded-[12px] border border-[#D9D9D9] bg-[#FCFCFC] text-[19px] font-medium text-[#414141] hover:bg-[#F2F2F2] disabled:opacity-40"
          >
            주문 거부
          </button>
          <button
            onClick={onComplete}
            disabled={busy}
            className="pressable w-[118px] h-[88px] rounded-[12px] border border-[#D9D9D9] bg-[#FCFCFC] text-[19px] font-medium text-[#414141] hover:bg-[#F2F2F2] disabled:opacity-40"
          >
            처리 완료
          </button>
          <button
            onClick={onNotify}
            disabled={busy}
            className="pressable flex-1 h-[88px] rounded-[12px] bg-[#E15D43] text-[#FCFCFC] text-[24px] font-semibold hover:opacity-90 disabled:opacity-40"
          >
            {/* 한 번 보낸 뒤에는 '다시 알리기' — 눌러도 되는 버튼이라는 걸 글자로 말한다.
                막지는 않는다. 손님이 안 오면 다시 불러야 한다. */}
            {notified
              ? '다시 알리기'
              : isDelivery ? '배달 출발 알림' : '준비 알림'}
          </button>
        </div>
      )}
    </div>
  )
}

/** 재출력 payload — 영수증과 같은 금액 3종(DB 값)을 쓰도록 ipc 유틸에 맡긴다 */
export function reprintPayload(order: Order, storeName: string) {
  return orderToPayload(order, storeName)
}

/**
 * 배달 고객 정보 한 줄 — 라벨 · 값 · 복사.
 *
 * 라벨 폭을 고정한다(96). 값이 세로로 한 줄에 서야 "전화번호 / 기본주소 / 상세주소"를
 * 위아래로 훑을 수 있다 — 라벨이 글자 수대로 흔들리면 값의 시작점도 같이 흔들린다.
 */
function DeliveryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-[10px]">
      <span className="flex-shrink-0 text-[16px] font-normal text-[#8C8379] leading-relaxed" style={{ width: 96 }}>
        {label}
      </span>
      <span className="flex-1 min-w-0 text-[17px] font-normal text-[#2C261F] leading-relaxed break-words">
        {value}
      </span>
      {/* 복사 버튼을 **값 글자 한 줄 높이**의 가운데에 맞춘다.
          items-start 라 그냥 두면 아이콘이 줄 윗변에 붙어서, 글자보다 눈에 띄게
          위로 떠 보였다. 값이 여러 줄로 접히는 칸(배달요청사항)도 있어서 전체를
          가운데 맞출 수는 없다 — **첫 줄**에만 맞춘다.
          1.625em 은 text-[17px] + leading-relaxed 의 줄 높이 그대로다. */}
      <span className="flex-shrink-0 flex items-center" style={{ height: '1.625em', fontSize: 17 }}>
        <CopyButton variant="black" text={value} />
      </span>
    </div>
  )
}
