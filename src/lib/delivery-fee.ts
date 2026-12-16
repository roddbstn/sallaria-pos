/**
 * 배달팁 — 거리 요금제.
 *
 * 매장마다 "기본거리까지는 기본팁, 그 뒤로는 단위거리마다 단위팁"을 정해 둔다
 * (stores.delivery_tip_*). 그래서 배달료는 **상수가 아니다.**
 *
 * ⚠️ 이 규칙은 **DB 의 calculate_delivery_fee 와 한 글자도 다르면 안 된다**
 *    (0068_delivery_fee_by_distance.sql). 화면이 보여준 금액과 손님이 실제로 낸
 *    금액이 어긋나면 점주는 "4,500원이라더니 왜 4,600원을 받았냐"는 전화를 받는다.
 *    delivery-fee.test.ts 가 그걸 지킨다.
 */

export interface Tip {
  baseDistanceM: number
  baseFee:       number
  tierDistanceM: number
  tierFee:       number
}

export const TIP_DEFAULTS: Tip = {
  baseDistanceM: 1500, baseFee: 4000,
  tierDistanceM: 100,  tierFee: 100,
}

/** 거리 → 배달팁 */
export function estimate(distanceM: number, t: Tip): number {
  if (distanceM <= t.baseDistanceM) return t.baseFee
  if (t.tierDistanceM <= 0) return t.baseFee
  const tiers = Math.ceil((distanceM - t.baseDistanceM) / t.tierDistanceM)
  return t.baseFee + tiers * t.tierFee
}

/**
 * 주문에 찍힌 배달료를 **기본 / 할증**으로 가른다.
 *
 * 주문 테이블에는 합계(orders.delivery_fee)만 있고 내역이 없다. 그래서 매장의
 * 지금 기본팁을 빼서 할증을 역산한다.
 *
 * ⚠️ 주문 **이후에 기본팁을 바꿨다면** 이 가름은 맞지 않는다. 그 경우 할증이
 *    음수가 되는데, 그러면 아예 `null` 을 돌려준다 — 틀린 내역을 자신 있게
 *    보여주느니 합계만 보여주는 쪽이 낫다. 합계는 언제나 주문 시점의 진짜 값이다.
 */
export function splitDeliveryFee(
  totalFee: number | null | undefined,
  baseFee:  number | null | undefined,
): { base: number; surcharge: number } | null {
  if (totalFee == null || totalFee <= 0) return null
  if (baseFee == null || baseFee < 0)    return null
  if (baseFee > totalFee)                return null   // 설정이 바뀌었다
  return { base: baseFee, surcharge: totalFee - baseFee }
}
