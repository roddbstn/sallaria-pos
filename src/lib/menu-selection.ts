/**
 * 메뉴 다중선택 — 고른 것들의 집합을 다루는 순수 함수.
 *
 * 선택의 **원본은 하나**다: 메뉴코드 집합(`checked`). 카테고리 리스트의 선택박스도
 * 카테고리를 따로 담지 않고 그 분류에 속한 메뉴들을 이 집합에 넣고 뺀다.
 * 그래야 하단 일괄 액션바(숨김·오늘품절·품절·삭제)가 양쪽에서 똑같이 동작한다 —
 * 그 바는 `menus.filter(m => checked.has(m.code))` 로만 읽는다.
 */

/** 카테고리 선택박스가 보여야 할 모양 */
export type TriState = 'none' | 'some' | 'all'

/** 하나 뒤집기 */
export function toggleOne(checked: Set<string>, code: string): Set<string> {
  const next = new Set(checked)
  if (next.has(code)) next.delete(code)
  else next.add(code)
  return next
}

/**
 * 이 분류가 통째로 골라졌나.
 *
 * 메뉴가 **하나도 없는 분류**는 'none' 이다. 빈 집합을 'all' 로 보면
 * (every 는 빈 배열에 true 다) 빈 분류가 전부 체크된 것처럼 그려진다.
 */
export function categoryState(checked: Set<string>, codes: string[]): TriState {
  if (codes.length === 0) return 'none'
  let hit = 0
  for (const c of codes) if (checked.has(c)) hit++
  if (hit === 0)            return 'none'
  if (hit === codes.length) return 'all'
  return 'some'
}

/**
 * 분류 통째로 넣기/빼기.
 *
 * 일부만 골라져 있으면 **채운다**(빼지 않는다). 절반 고른 상태에서 누르는 손은
 * 보통 '나머지도' 를 뜻한다. 다 골라져 있을 때만 비운다.
 */
export function toggleCategory(checked: Set<string>, codes: string[]): Set<string> {
  const next = new Set(checked)
  if (categoryState(checked, codes) === 'all') for (const c of codes) next.delete(c)
  else                                         for (const c of codes) next.add(c)
  return next
}
