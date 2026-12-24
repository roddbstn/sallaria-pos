/**
 * 배달팁 — 거리 요금제.
 *
 * 매장마다 "기본거리까지는 기본팁, 그 뒤로는 단위거리마다 단위팁"을 정해 둔다
 * (stores.delivery_tip_*). 그래서 배달료는 **상수가 아니다.**
 *
 * ⚠️ 이 규칙은 **실제로 돈을 매기는 쪽과 한 글자도 다르면 안 된다.** 화면이 보여준
 *    금액과 손님이 낸 금액이 어긋나면 점주는 "4,500원이라더니 왜 4,600원을
 *    받았냐"는 전화를 받는다. delivery-fee.test.ts 가 그걸 지킨다.
 *
 *    돈을 매기는 곳은 두 군데이고 **둘 다 버림(floor)** 이다:
 *      · Edge Function calculate-delivery-fee (주소 입력 즉시 손님에게 보여주는 값)
 *      · DB create_order (주문 저장 직전 서버측 재검증)
 *    DB 함수 calculate_delivery_fee 는 올림(ceil)이지만 **아무 데서도 안 부른다**
 *    (2026-12-24 확인 — 부르는 건 역시 안 쓰이는 get_delivery_fee_estimate 뿐).
 *    여기도 2026-12-24 까지 올림이었다. 쓰이는 데가 테스트뿐이라 손님 돈에는
 *    닿지 않았지만, 미리보기에 연결하는 순간 조용히 틀릴 자리였다.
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

/**
 * 거리 → 배달팁.
 *
 * 초과분은 **버린다**(floor) — 단위거리를 채운 만큼만 받는다.
 * 예: 기본 1,500m / 100m당 100원일 때 1,550m 는 반 칸이라 할증 0원.
 */
export function estimate(distanceM: number, t: Tip): number {
  if (distanceM <= t.baseDistanceM) return t.baseFee
  if (t.tierDistanceM <= 0) return t.baseFee
  const tiers = Math.floor((distanceM - t.baseDistanceM) / t.tierDistanceM)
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

/**
 * 할증이 붙은 거리 = **기본거리 초과분**(m). 모르면 null.
 *
 * 할증 배달료 옆에 "(+0.7km)" 로 붙는 값이다. 총 거리가 아니라 초과분인 이유:
 * 이 숫자가 설명해야 하는 건 "얼마나 멀리 갔나"가 아니라 **"왜 할증이 붙었나"**다.
 * 3.2km 주문에 기본거리가 2.5km 면 할증을 만든 건 그중 700m 뿐이다.
 *
 * ⚠️ 거리(orders.delivery_distance_m)와 배달료(orders.delivery_fee)는 주문 시점에
 *    같은 호출(Edge Function calculate-delivery-fee)이 함께 내놓은 값이라 서로 맞는다.
 *    하지만 **기본거리는 매장 설정의 '지금 값'**이라, 주문 뒤에 설정을 바꿨으면
 *    이 초과분은 그 주문의 할증과 어긋난다. splitDeliveryFee 가 같은 이유로
 *    기본팁이 바뀐 주문에서 null 을 돌려주므로, 둘을 **함께** 쓰면 어긋난 주문에선
 *    애초에 할증 줄 자체가 안 그려진다.
 */
export function surchargeDistanceM(
  distanceM:     number | null | undefined,
  baseDistanceM: number | null | undefined,
): number | null {
  if (distanceM == null || baseDistanceM == null) return null
  const extra = distanceM - baseDistanceM
  return extra > 0 ? extra : null
}

/**
 * 초과거리 → "+0.7km".
 *
 * 1km 아래도 km 로 적는다. m 로 적으면(+700m) 같은 칸에 "+5.3km" 와 "+700m" 이
 * 섞여서 어느 쪽이 먼지 한눈에 안 들어온다. 할증 줄은 **단위가 하나**여야 훑힌다.
 *
 * 100m 미만은 나오지 않는다 — 할증은 단위거리(100m/500m)를 **채워야** 1칸이 붙고,
 * 1칸도 안 붙으면 할증이 0 이라 이 줄 자체가 그려지지 않는다.
 */
export function formatSurchargeDistance(extraM: number): string {
  return `+${(extraM / 1000).toFixed(1)}km`
}
