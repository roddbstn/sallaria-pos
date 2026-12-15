/**
 * 품절·숨김 일괄 처리 — 메뉴 화면과 품절·숨김 화면이 **같은 코드**를 쓴다.
 *
 * 두 화면이 같은 버튼을 달고 있으므로 패치를 각자 적으면 언젠가 갈라진다.
 * 실제로 갈라지면 "메뉴 화면에서 푼 품절이 품절·숨김 화면에선 안 풀린" 것처럼 보이는데,
 * 그건 점주가 재현해 설명하기 가장 어려운 종류의 버그다.
 *
 * `menus` 와 `option_items` 는 품절·숨김 컬럼 이름이 같아서(is_sold_out ·
 * sold_out_until · is_hidden) 패치 한 벌로 둘 다 덮는다.
 */

export type BulkAction = 'soldOut' | 'unsoldOut' | 'todaySoldOut' | 'hide' | 'unhide'

/**
 * KST 오늘 자정(23:59:59.999) ISO.
 *
 * POS 는 매장 PC 에서 KST 로 돈다 — 그래서 로컬 자정이 곧 영업일의 끝이다.
 * '오늘 품절'은 이 시각이 지나면 저절로 풀린다(sold_out_until 이 과거가 되면
 * getSoldOutState 가 'active' 로 읽는다).
 */
export function kstEndOfDay(): string {
  const d = new Date()
  d.setHours(23, 59, 59, 999)
  return d.toISOString()
}

/** DB 에 쓸 패치 — menus · option_items 공통 */
export function bulkPatch(action: BulkAction): Record<string, unknown> {
  switch (action) {
    case 'soldOut':      return { is_sold_out: true,  sold_out_until: null }
    case 'unsoldOut':    return { is_sold_out: false, sold_out_until: null }
    case 'todaySoldOut': return { is_sold_out: true,  sold_out_until: kstEndOfDay() }
    case 'hide':         return { is_hidden: true }
    case 'unhide':       return { is_hidden: false }
  }
}

/** 화면 상태(카멜케이스)에 바로 얹을 패치 */
export function bulkLocalPatch(action: BulkAction): Record<string, unknown> {
  switch (action) {
    case 'soldOut':      return { soldOut: true,  soldOutUntil: null }
    case 'unsoldOut':    return { soldOut: false, soldOutUntil: null }
    case 'todaySoldOut': return { soldOut: true,  soldOutUntil: kstEndOfDay() }
    case 'hide':         return { hidden: true }
    case 'unhide':       return { hidden: false }
  }
}

/**
 * 품절 상태 세 갈래. `soldOutUntil` 이 있으면 '오늘만', 없으면 '계속'.
 *
 * ⚠️ **지난 시각인지는 보지 않는다.** 자정이 지나도 `is_sold_out` 이 true 로 남아
 *    있으면 여기선 여전히 'today' 다. 기존 메뉴 화면이 그렇게 동작해 왔고, 그걸
 *    여기서 말없이 바꾸면 두 화면이 같은 메뉴를 다르게 말하게 된다.
 *    (실제로 풀어 주는 주체가 어디인지는 따로 확인이 필요하다)
 */
export type SoldOutState = 'active' | 'today' | 'permanent'

export function soldOutState(soldOut: boolean, soldOutUntil: string | null | undefined): SoldOutState {
  if (!soldOut) return 'active'
  if (soldOutUntil) return 'today'
  return 'permanent'
}
