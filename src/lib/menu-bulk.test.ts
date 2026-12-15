import { describe, it, expect, vi, afterEach } from 'vitest'
import { bulkPatch, bulkLocalPatch, kstEndOfDay, soldOutState } from './menu-bulk'

afterEach(() => vi.useRealTimers())

describe('bulkPatch — DB 패치', () => {
  it('계속 품절은 기한을 지운다', () => {
    expect(bulkPatch('soldOut')).toEqual({ is_sold_out: true, sold_out_until: null })
  })

  it('품절 해제도 기한을 지운다 — 남겨 두면 다음 품절이 "오늘만"으로 보인다', () => {
    expect(bulkPatch('unsoldOut')).toEqual({ is_sold_out: false, sold_out_until: null })
  })

  it('당일품절은 기한이 붙는다', () => {
    const p = bulkPatch('todaySoldOut') as { is_sold_out: boolean; sold_out_until: string }
    expect(p.is_sold_out).toBe(true)
    expect(typeof p.sold_out_until).toBe('string')
  })

  it('숨김은 품절 컬럼을 건드리지 않는다 — 숨겼다고 품절이 풀리면 안 된다', () => {
    expect(bulkPatch('hide')).toEqual({ is_hidden: true })
    expect(bulkPatch('unhide')).toEqual({ is_hidden: false })
  })
})

describe('bulkLocalPatch — 화면 상태 패치', () => {
  it('DB 패치와 같은 뜻을 카멜케이스로 낸다', () => {
    expect(bulkLocalPatch('soldOut')).toEqual({ soldOut: true, soldOutUntil: null })
    expect(bulkLocalPatch('unhide')).toEqual({ hidden: false })
  })
})

describe('kstEndOfDay', () => {
  it('그날 23:59:59.999 다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T04:30:00+09:00'))
    const d = new Date(kstEndOfDay())
    expect(d.getHours()).toBe(23)
    expect(d.getMinutes()).toBe(59)
    expect(d.getSeconds()).toBe(59)
  })

  it('항상 지금보다 뒤다', () => {
    expect(new Date(kstEndOfDay()).getTime()).toBeGreaterThan(Date.now())
  })
})

describe('soldOutState', () => {
  it('품절이 아니면 판매중', () => {
    expect(soldOutState(false, null)).toBe('active')
    expect(soldOutState(false, '2026-12-15T23:59:59.999Z')).toBe('active')
  })

  it('기한이 있으면 오늘만, 없으면 계속', () => {
    expect(soldOutState(true, '2026-12-15T23:59:59.999Z')).toBe('today')
    expect(soldOutState(true, null)).toBe('permanent')
    expect(soldOutState(true, undefined)).toBe('permanent')
  })

  it('지난 기한도 today 로 읽는다 — 기존 메뉴 화면과 같은 답이어야 한다', () => {
    expect(soldOutState(true, '2020-01-01T00:00:00.000Z')).toBe('today')
  })
})
