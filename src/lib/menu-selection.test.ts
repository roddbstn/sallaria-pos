import { describe, it, expect } from 'vitest'
import { toggleOne, categoryState, toggleCategory } from './menu-selection'

const S = (...xs: string[]) => new Set(xs)

describe('toggleOne', () => {
  it('없으면 넣고 있으면 뺀다', () => {
    expect([...toggleOne(S(), 'a')]).toEqual(['a'])
    expect([...toggleOne(S('a'), 'a')]).toEqual([])
  })

  it('원본을 건드리지 않는다', () => {
    const before = S('a')
    toggleOne(before, 'b')
    expect([...before]).toEqual(['a'])
  })
})

describe('categoryState', () => {
  it('하나도 안 골랐으면 none', () => {
    expect(categoryState(S(), ['a', 'b'])).toBe('none')
  })

  it('일부면 some, 전부면 all', () => {
    expect(categoryState(S('a'), ['a', 'b'])).toBe('some')
    expect(categoryState(S('a', 'b'), ['a', 'b'])).toBe('all')
  })

  it('빈 분류는 all 이 아니라 none 이다', () => {
    // every 는 빈 배열에 true 라, 그대로 쓰면 빈 분류가 체크된 것처럼 보인다
    expect(categoryState(S('a'), [])).toBe('none')
  })

  it('다른 분류의 선택은 세지 않는다', () => {
    expect(categoryState(S('z'), ['a', 'b'])).toBe('none')
  })
})

describe('toggleCategory', () => {
  it('비어 있으면 전부 넣는다', () => {
    expect([...toggleCategory(S(), ['a', 'b'])].sort()).toEqual(['a', 'b'])
  })

  it('일부만 골라져 있으면 나머지를 채운다 — 비우지 않는다', () => {
    expect([...toggleCategory(S('a'), ['a', 'b'])].sort()).toEqual(['a', 'b'])
  })

  it('전부 골라져 있을 때만 비운다', () => {
    expect([...toggleCategory(S('a', 'b'), ['a', 'b'])]).toEqual([])
  })

  it('다른 분류의 선택은 남긴다', () => {
    expect([...toggleCategory(S('z', 'a', 'b'), ['a', 'b'])]).toEqual(['z'])
  })

  it('빈 분류를 눌러도 아무 일 없다', () => {
    expect([...toggleCategory(S('z'), [])]).toEqual(['z'])
  })
})
