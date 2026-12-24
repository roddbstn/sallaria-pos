import { describe, it, expect } from 'vitest'
import { estimate, surchargeDistanceM, formatSurchargeDistance } from '../../lib/delivery-fee'

// 이 계산은 **실제로 돈을 매기는 쪽과 한 글자도 다르면 안 된다.**
// 설정 화면이 보여준 금액과 손님이 실제로 낸 금액이 어긋나면,
// 점주는 "4,500원이라더니 왜 4,600원을 받았냐"는 전화를 받는다.
//
// 돈을 매기는 규칙(Edge Function calculate-delivery-fee · DB create_order, 둘 다 같다):
//   거리 <= 기본거리             → 기본팁
//   아니면 floor(초과 / 단위거리) → 기본팁 + 칸수 × 단위팁
//   → **채운 칸만 받는다.** 반 칸은 공짜다.
//
// 2026-12-24 까지 이 파일은 ceil 을 기대했다. DB 함수 calculate_delivery_fee 가
// ceil 이라 그걸 기준으로 삼았는데, 그 함수는 아무 데서도 안 불린다.
//
// 기본값은 기본거리 1500m · 기본팁 4000원 · 단위 100m · 단위팁 100원.

const T = { baseDistanceM: 1500, baseFee: 4000, tierDistanceM: 100, tierFee: 100 }

describe('estimate — 거리별 배달팁', () => {
  it('기본 거리 안쪽은 기본팁만', () => {
    expect(estimate(0, T)).toBe(4000)
    expect(estimate(900, T)).toBe(4000)
    expect(estimate(1500, T)).toBe(4000)   // 경계는 **포함**이다 (<=)
  })

  it('기본 거리를 1m 넘긴 정도로는 할증이 안 붙는다', () => {
    // floor(1/100) = 0 — 한 칸을 **채워야** 받는다
    expect(estimate(1501, T)).toBe(4000)
    expect(estimate(1599, T)).toBe(4000)
  })

  it('단위 경계에서 칸이 넘어간다', () => {
    expect(estimate(1600, T)).toBe(4100)   // floor(100/100) = 1
    expect(estimate(1699, T)).toBe(4100)   // floor(199/100) = 1 — 반 칸은 공짜
    expect(estimate(1700, T)).toBe(4200)   // floor(200/100) = 2
  })

  it('2km · 3km · 5km', () => {
    expect(estimate(2000, T)).toBe(4500)   // 초과 500 → 5칸
    expect(estimate(3000, T)).toBe(5500)   // 초과 1500 → 15칸
    expect(estimate(5000, T)).toBe(7500)   // 초과 3500 → 35칸
  })

  // 화면에서 고를 수 있는 조합 — 기본거리 1~3km, 할증 100~300원, 단위는 100m 고정
  it('기본거리 1km · 할증 300원', () => {
    const t = { baseDistanceM: 1000, baseFee: 3000, tierDistanceM: 100, tierFee: 300 }
    expect(estimate(1000, t)).toBe(3000)
    expect(estimate(1001, t)).toBe(3000)   // floor(1/100) = 0 — 한 칸을 못 채웠다
    expect(estimate(1100, t)).toBe(3300)   // floor(100/100) = 1
    expect(estimate(2000, t)).toBe(6000)   // floor(1000/100) = 10 → 3000 + 3000
  })

  it('기본거리 3km 로 올리면 그 안쪽은 전부 기본팁', () => {
    const t = { baseDistanceM: 3000, baseFee: 5000, tierDistanceM: 100, tierFee: 100 }
    expect(estimate(2999, t)).toBe(5000)
    expect(estimate(3000, t)).toBe(5000)
    expect(estimate(3100, t)).toBe(5100)
  })

  // 단위거리는 이제 화면에서 100m 로 고정이지만, 예전 행에 0이 들어 있을 수 있다.
  // 0으로 나누면 Infinity 가 나와 금액 자리에 'Infinity원' 이 찍힌다.
  it('단위거리가 0이면 기본팁으로 버틴다 (0으로 나누지 않는다)', () => {
    const t = { ...T, tierDistanceM: 0 }
    expect(estimate(5000, t)).toBe(4000)
    expect(Number.isFinite(estimate(5000, t))).toBe(true)
  })
})

// ── 주문에 찍힌 배달료를 기본/할증으로 가르기 ────────────────────────────────
import { splitDeliveryFee } from '../../lib/delivery-fee'

describe('splitDeliveryFee', () => {
  it('합계에서 기본팁을 빼면 할증이다', () => {
    expect(splitDeliveryFee(9200, 4000)).toEqual({ base: 4000, surcharge: 5200 })
  })

  it('기본 거리 안쪽이면 할증 0', () => {
    expect(splitDeliveryFee(4000, 4000)).toEqual({ base: 4000, surcharge: 0 })
  })

  it('배달이 아니거나 배달료가 없으면 null', () => {
    expect(splitDeliveryFee(0, 4000)).toBeNull()
    expect(splitDeliveryFee(null, 4000)).toBeNull()
    expect(splitDeliveryFee(undefined, 4000)).toBeNull()
  })

  it('매장 설정을 아직 못 읽었으면 null — 합계만 보여준다', () => {
    expect(splitDeliveryFee(9200, null)).toBeNull()
    expect(splitDeliveryFee(9200, undefined)).toBeNull()
  })

  it('주문 뒤에 기본팁을 올렸으면 null — 음수 할증을 보여주느니 합계만', () => {
    // 3,500원 시절 주문인데 지금 기본팁이 4,000원이면 할증이 -500 이 된다
    expect(splitDeliveryFee(3500, 4000)).toBeNull()
  })
})

describe('surchargeDistanceM — 할증을 만든 거리(기본거리 초과분)', () => {
  it('기본거리 안이면 null — 할증 줄 자체가 안 그려진다', () => {
    expect(surchargeDistanceM(273, 2500)).toBeNull()
    expect(surchargeDistanceM(2500, 2500)).toBeNull()   // 경계는 기본거리에 포함
  })

  it('초과분만 돌려준다 — 총 거리가 아니다', () => {
    // 행포케 실제 주문 #17201: 7,757m / 기본거리 2,500m
    expect(surchargeDistanceM(7757, 2500)).toBe(5257)
    expect(surchargeDistanceM(3200, 2500)).toBe(700)
  })

  it('거리나 기본거리를 모르면 null — 옛 주문엔 거리가 없다', () => {
    expect(surchargeDistanceM(null, 2500)).toBeNull()
    expect(surchargeDistanceM(3200, null)).toBeNull()
    expect(surchargeDistanceM(undefined, undefined)).toBeNull()
  })
})

describe('formatSurchargeDistance — "+0.7km"', () => {
  it('1km 아래도 km 로 적는다 — 한 칸에 단위가 섞이면 못 훑는다', () => {
    expect(formatSurchargeDistance(700)).toBe('+0.7km')
    expect(formatSurchargeDistance(100)).toBe('+0.1km')
  })

  it('소수 한 자리로 끊는다', () => {
    expect(formatSurchargeDistance(5257)).toBe('+5.3km')
    expect(formatSurchargeDistance(1000)).toBe('+1.0km')
  })
})
