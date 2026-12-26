import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useStore } from '../lib/store-context'
import { won } from '../lib/ipc'
import { normalize as normSearch } from '../lib/menu-search'
import { bulkPatch, soldOutState, type BulkAction } from '../lib/menu-bulk'
import { toggleOne, toggleCategory, categoryState } from '../lib/menu-selection'
import SelectBox from '../components/ui/SelectBox'
import Pressable from '../components/menu/Pressable'
import { TOAST_BOX } from '../components/BottomToast'
import LoadingBlock from '../components/ui/LoadingBlock'
import SearchField from '../components/ui/SearchField'
import QrPreview from '../components/menu/QrPreview'
import GroupRail from '../components/menu/GroupRail'

/**
 * 품절·숨김 화면.
 *
 * 메뉴 화면은 **파는 것**을 다룬다 — 분류를 짜고 사진을 바꾸고 값을 고친다.
 * 여기는 반대다. **지금 못 파는 것**만 모아 놓고 푸는 자리다.
 *
 * 왜 따로 떼어 놨나: 품절·숨김은 메뉴판 곳곳에 흩어져 있다. 160개가 넘는 목록에서
 * 어제 품절해 둔 셋을 찾으려면 분류를 하나씩 열어 가며 눈으로 훑어야 했다.
 * 아침에 "뭐가 막혀 있더라"를 확인하는 게 하루 첫 일인데 그게 제일 느렸다.
 *
 * 기본값은 **전 메뉴 보기**다. 거르개(품절·숨김)를 둘 다 끈 상태가 '전체'이고,
 * 켜는 만큼 좁혀진다 — 품절만, 숨김만, 또는 둘 다.
 *
 * 전엔 품절·숨김만 받아 왔다(서버에서 걸러서). 그러면 **막을 것을 여기서 못 막았다** —
 * 재료가 떨어졌을 때 메뉴 화면으로 건너가 찾아서 품절을 걸고 다시 돌아와야 했다.
 * 작업 바(숨김·당일품절·품절)는 처음부터 양방향이었는데 정작 걸 대상이 목록에
 * 없었던 셈이다. 이제 여기서 걸고 여기서 푼다.
 */

type Kind = 'menu' | 'option'

interface Row {
  id:       string
  name:     string
  price:    number
  /** 메뉴면 분류명, 옵션이면 옵션그룹명 */
  group:    string
  /** 그룹 정렬 키 — categories.display_order / option_groups.display_order */
  groupOrder: number
  /** 그룹 안 정렬 키 — menus.display_order / option_items.display_order */
  itemOrder:  number
  soldOut:  boolean
  soldOutUntil: string | null
  hidden:   boolean
}

export default function SoldOutHidden() {
  const { storeId } = useStore()
  const [kind,    setKind]    = useState<Kind>('menu')
  const [search,  setSearch]  = useState('')
  // 거르개. **둘 다 꺼진 상태가 '전체'**다 — 아무것도 안 고르면 안 거른다.
  // 켜진 것끼리는 OR: 품절이면서 숨김인 메뉴도 있어서 AND 로 묶으면 둘 다 켰을 때
  // 오히려 목록이 비어 버린다.
  const [showSoldOut, setShowSoldOut] = useState(false)
  const [showHidden,  setShowHidden]  = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [menuRows,   setMenuRows]   = useState<Row[]>([])
  const [optionRows, setOptionRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [toast,   setToast]   = useState<string | null>(null)
  /**
   * 미리보기를 다시 불러오는 손잡이.
   *
   * 숨김·품절을 바꿔도 iframe 안쪽은 스스로 다시 읽지 않는다. 자동으로 새로고침하면
   * 손님 화면이 손볼 때마다 깜빡여서, 누를 때만 다시 읽는다.
   */
  const [previewKey, setPreviewKey] = useState(0)

  /** 목차 레일이 움직일 스크롤 컨테이너 */
  const listRef = useRef<HTMLDivElement>(null)

  function flash(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(null), 2200)
  }

  async function load() {
    if (!storeId) return
    setLoading(true)

    // 메뉴 — **전부** 받는다. 기본 화면이 '전체'라 서버에서 거르면 거르개를 끌 때
    // 다시 받아 와야 하고, 그 사이 목록이 한 번 비었다 찬다.
    // 침산점 기준 165행 · 한 줄에 7컬럼이라 매장 PC 에서도 체감되지 않는다.
    const { data: menus } = await supabase
      .from('menus')
      .select('id, name, base_price, display_order, is_sold_out, sold_out_until, is_hidden, categories ( name, display_order )')
      .eq('store_id', storeId)
      .order('display_order')

    setMenuRows((menus ?? []).map((m: any) => ({
      id:           m.id,
      name:         m.name,
      price:        m.base_price ?? 0,
      group:        m.categories?.name ?? '미분류',
      // 분류가 없는 메뉴('미분류')는 맨 뒤로 — 분류 순서 사이에 끼면 자리가 들쭉날쭉하다
      groupOrder:   m.categories?.display_order ?? Number.MAX_SAFE_INTEGER,
      itemOrder:    m.display_order ?? Number.MAX_SAFE_INTEGER,
      soldOut:      m.is_sold_out ?? false,
      soldOutUntil: m.sold_out_until ?? null,
      hidden:       m.is_hidden ?? false,
    })))

    // 옵션 — option_items 는 store_id 가 없다. 옵션그룹을 거쳐야 매장이 정해진다.
    const { data: groups } = await supabase
      .from('option_groups')
      .select('name, display_order, option_items ( id, name, extra_price, display_order, is_sold_out, sold_out_until, is_hidden )')
      .eq('store_id', storeId)
      .order('display_order')

    const opts: Row[] = []
    for (const g of (groups ?? []) as any[]) {
      for (const it of (g.option_items ?? [])) {
        opts.push({
          id:           it.id,
          name:         it.name,
          price:        it.extra_price ?? 0,
          group:        g.name,
          groupOrder:   g.display_order ?? Number.MAX_SAFE_INTEGER,
          itemOrder:    it.display_order ?? Number.MAX_SAFE_INTEGER,
          soldOut:      it.is_sold_out ?? false,
          soldOutUntil: it.sold_out_until ?? null,
          hidden:       it.is_hidden ?? false,
        })
      }
    }
    setOptionRows(opts)
    setLoading(false)
  }

  useEffect(() => { load() }, [storeId])

  // 메뉴↔옵션을 오가면 고른 것을 비운다. 둘은 서로 다른 테이블이라, 남겨 두면
  // 옵션 화면에서 '품절 해제'를 눌렀는데 메뉴가 풀리는 꼴이 된다.
  useEffect(() => { setChecked(new Set()) }, [kind])

  const rows = kind === 'menu' ? menuRows : optionRows

  const shown = useMemo(() => {
    const q = normSearch(search)
    // 하나도 안 켰으면 상태로는 안 거른다(= 전 메뉴). 검색은 그대로 걸린다.
    const filtering = showSoldOut || showHidden
    return rows.filter(r => {
      if (filtering && !(showSoldOut && r.soldOut) && !(showHidden && r.hidden)) return false
      if (q && !normSearch(r.name).includes(q) && !normSearch(r.group).includes(q)) return false
      return true
    })
  }, [rows, search, showSoldOut, showHidden])

  /**
   * 그룹(분류·옵션그룹)으로 묶어 보여준다 — 어디에 걸린 품절인지가 이름만큼 중요하다.
   *
   * ⚠️ 순서는 **메뉴관리와 같아야 한다.** 전엔 메뉴를 이름순(`order('name')`)으로
   *    받아 와서, 그룹 순서가 "이름순으로 훑을 때 먼저 나온 분류" 순이었다.
   *    메뉴관리의 첫 분류가 '[NEW] 타코샐러드…' 인데 여기선 '기능성 건강음료' 가
   *    맨 위에 있었던 이유다. 같은 메뉴판을 두 화면이 다른 순서로 보여주면
   *    "내가 아까 본 그 자리" 가 매번 달라진다.
   */
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; order: number; items: Row[] }>()
    for (const r of shown) {
      if (!map.has(r.group)) map.set(r.group, { name: r.group, order: r.groupOrder, items: [] })
      map.get(r.group)!.items.push(r)
    }
    const list = [...map.values()]
    list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko'))
    for (const g of list) {
      g.items.sort((a, b) => a.itemOrder - b.itemOrder || a.name.localeCompare(b.name, 'ko'))
    }
    return list
  }, [shown])


  const visibleIds = shown.map(r => r.id)

  async function act(action: BulkAction) {
    const ids = [...checked]
    if (ids.length === 0) return
    const table = kind === 'menu' ? 'menus' : 'option_items'
    await Promise.all(ids.map(id => supabase.from(table).update(bulkPatch(action)).eq('id', id)))
    setChecked(new Set())
    // 다시 읽는다. 거르개를 켜 둔 상태라면 방금 푼 것이 목록에서 빠져야 하고,
    // '전체' 라면 그 자리에 배지만 사라진 채 남아야 한다 — 어느 쪽이든 서버 값이 기준이다.
    await load()
    flash(
      action === 'unsoldOut'    ? `${ids.length}개를 판매중으로 바꿨어요`
      : action === 'unhide'     ? `${ids.length}개의 숨김을 풀었어요`
      : action === 'todaySoldOut' ? `${ids.length}개를 당일품절로 바꿨어요`
      : action === 'soldOut'    ? `${ids.length}개를 품절로 바꿨어요`
      :                           `${ids.length}개를 숨겼어요`
    )
  }

  const picked      = rows.filter(r => checked.has(r.id))
  const allHidden   = picked.length > 0 && picked.every(r => r.hidden)
  const anySoldOut  = picked.some(r => r.soldOut)
  const label       = kind === 'menu' ? '메뉴' : '옵션'

  // ⚠️ 루트에 `h-full` 이 **필요하다**. 이 화면이 끼워지는 자리(App.tsx `{PAGE[tab]}`)의
  //    부모는 flex 컨테이너가 아니라 일반 블록이라 `flex-1` 이 먹지 않는다. 높이를 안 주면
  //    이 div 가 목록 전체 높이(810px)로 커지면서 부모(660px)를 넘고, 그러면 안쪽 우측
  //    패널의 `h-full` 이 0 이 되어 미리보기가 통째로 사라진다. 실제로 두 번 그랬다.
  return (
    <div className="bg-gray-100 flex flex-1 h-full overflow-hidden min-h-0">
      {/* 좌측 — 막혀 있는 것.
          ⚠️ `min-h-0` 과 `overflow-hidden` 이 **둘 다** 있어야 한다. 없으면 이 열이
             내용 높이(헤더 101 + 목록 전체)로 커지면서 행 전체가 부모를 넘어서고,
             그러면 옆의 우측 패널 `h-full` 이 **0** 이 된다(미리보기가 안 보였다). */}
      <div className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      {/* 상단 고정 — 검색 · 메뉴/옵션 · 상태 거르개 */}
      <div className="flex-shrink-0 bg-gray-100" style={{ padding: '17px 26px 0' }}>
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={`${label}이름, 분류 검색`}
          style={{ maxWidth: 420 }}
        />

        <div className="flex items-center gap-[20px]" style={{ marginTop: 14 }}>
          {/* 메뉴 / 옵션 — 둘은 **다른 테이블**이라 한 목록에 섞지 않는다.
              섞어 놓으면 '전체 선택' 후 누른 버튼이 어디에 가는지 알 수 없다. */}
          <div className="flex items-center gap-[8px]">
            {(['menu', 'option'] as Kind[]).map(k => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={`pressable-tab rounded-[18px] text-[17px] font-medium transition-colors ${
                  kind === k ? 'bg-[#2C261F] text-[#FCFCFC]' : 'bg-[#FCFCFC] text-[#6A635E] border border-[#D7D7D7] hover:bg-[#F2F2F2]'
                }`}
                style={{ height: 36, paddingLeft: 20, paddingRight: 20 }}
              >
                {k === 'menu' ? '메뉴' : '옵션'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-[16px]">
            <label className="flex items-center gap-[8px] cursor-pointer">
              <SelectBox state={showSoldOut ? 'all' : 'none'} onChange={() => setShowSoldOut(v => !v)} label="품절만 보기" />
              <span className="text-[16px] text-[#6A635E] select-none">품절</span>
            </label>
            <label className="flex items-center gap-[8px] cursor-pointer">
              <SelectBox state={showHidden ? 'all' : 'none'} onChange={() => setShowHidden(v => !v)} label="숨김만 보기" />
              <span className="text-[16px] text-[#6A635E] select-none">숨김</span>
            </label>
          </div>
        </div>

        {/* 전체 선택 — 메뉴 화면 리스트형과 같은 자리·같은 모양 */}
        {!loading && shown.length > 0 && (
          <div className="flex items-center gap-[9px]" style={{ marginTop: 16, marginBottom: 6, paddingLeft: 12 }}>
            <SelectBox
              state={categoryState(checked, visibleIds)}
              onChange={() => setChecked(prev => toggleCategory(prev, visibleIds))}
              label={`보이는 ${label} ${visibleIds.length}개 전체 선택`}
            />
            <span className="text-[15px] text-[#6A635E] select-none">전체 선택</span>
            <span className="text-[15px] text-[#ADADAD] select-none">· {shown.length}개</span>
          </div>
        )}
      </div>

      {/* 목록 */}
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto" style={{ padding: '0 26px 90px' }}>
        {loading ? (
          <LoadingBlock />
        ) : shown.length === 0 ? (
          <div className="text-[17px] text-[#ADADAD]" style={{ paddingTop: 30 }}>
            {normSearch(search)
              ? `'${search.trim()}' 에 맞는 ${label}이 없어요`
              : showSoldOut && !showHidden ? `지금 품절된 ${label}이 없어요`
              : !showSoldOut && showHidden ? `지금 숨긴 ${label}이 없어요`
              : showSoldOut && showHidden  ? `지금 품절·숨김된 ${label}이 없어요`
              :                              `등록된 ${label}이 없어요`}
          </div>
        ) : groups.map(g => {
          const ids = g.items.map(r => r.id)
          return (
            // data-group — 레일(GroupRail)이 이 값으로 찾아와 스크롤한다
            <div key={g.name} data-group={g.name} style={{ marginTop: 18 }}>
              {/* 묶음 사이는 **여백**(marginTop 18)으로만 가른다. 막대를 그어 봤는데
                  분류가 몇 개 안 되는 화면(지금 5~6줄)에서는 줄보다 선이 더 눈에 띄었다. */}
              <div className="flex items-center gap-[12px] px-[12px]" style={{ height: 40 }}>
                <SelectBox
                  state={categoryState(checked, ids)}
                  onChange={() => setChecked(prev => toggleCategory(prev, ids))}
                  label={`${g.name} ${ids.length}개 전체 선택`}
                />
                <span className="text-[17px] font-semibold text-ink">{g.name}</span>
              </div>
              {g.items.map(r => {
                const on    = checked.has(r.id)
                const state = soldOutState(r.soldOut, r.soldOutUntil)
                return (
                  // 줄 사이 구분선은 뺐다. 분류 머리글과 줄이 모두 선을 들고 있으니
                  // 화면이 가로줄로 꽉 차서, 정작 봐야 할 배지(품절·숨김)보다 선이
                  // 먼저 눈에 들어왔다. 줄 높이(56)와 호버 배경만으로 갈린다.
                  //
                  // 왼쪽 패딩은 분류 머리글(12)보다 한 단 안쪽(28)으로 넣는다 —
                  // 어느 분류에 딸린 줄인지가 들여쓰기로 읽힌다. 전엔 둘이 같은
                  // 세로선에 서 있어서 분류와 메뉴가 같은 층으로 보였다.
                  <Pressable
                    key={r.id}
                    onClick={() => setChecked(prev => toggleOne(prev, r.id))}
                    onLongPress={() => setChecked(prev => toggleOne(prev, r.id))}
                    className={`pressable-row flex items-center gap-[12px] pr-[12px] cursor-pointer ${
                      on ? 'bg-[#EFECEA]' : 'hover:bg-[#F7F6F5]'
                    }`}
                    style={{ height: 56, paddingLeft: 28 }}
                  >
                    <SelectBox
                      state={on ? 'all' : 'none'}
                      onChange={() => setChecked(prev => toggleOne(prev, r.id))}
                      label={`${r.name} ${on ? '선택 해제' : '선택'}`}
                    />
                    {/* 이름 아래 가격 — 둘은 한 덩어리다. 가격을 오른쪽 끝에 떼어 두면
                        긴 이름일수록 눈이 가로로 멀리 건너가야 한다. */}
                    <div className="flex-1 min-w-0">
                      <div className="truncate text-[16px] text-ink leading-tight">{r.name}</div>
                      <div className="text-[14px] font-light text-[#8C8379] leading-tight" style={{ marginTop: 2 }}>
                        {won(r.price)}
                      </div>
                    </div>
                    {/* 무엇 때문에 막혀 있는지 — 그걸 모르면 어느 버튼을 누를지 못 고른다 */}
                    <div className="flex-shrink-0 flex items-center gap-[6px]">
                      {state === 'today'     && <Badge tone="warn">당일품절</Badge>}
                      {state === 'permanent' && <Badge tone="danger">품절</Badge>}
                      {r.hidden              && <Badge tone="mute">숨김</Badge>}
                    </div>
                  </Pressable>
                )
              })}
            </div>
          )
        })}
      </div>

      {/* 목차 레일 — 스크롤바 바로 옆. 세로 가운데에 둔다(노션과 같은 자리).
          오른쪽 끝에서 6px — 스크롤바(보통 8~10px)를 비켜서면서도 붙어 보인다. */}
      {!loading && groups.length > 1 && (
        <GroupRail names={groups.map(g => g.name)} scroller={listRef} style={{ right: 6, top: '50%', transform: 'translateY(-50%)' }} />
      )}

      {/* 작업 바 — 메뉴 화면과 같은 자리(왼쪽 아래)·같은 박스 */}
      {checked.size > 0 && (
        <div className={`absolute bottom-6 z-30 flex items-center gap-3 ${TOAST_BOX} !py-[9px]`} style={{ left: 26 + 12 }}>
          <span className="text-[13px] font-light text-white/70">{checked.size}개</span>
          <div className="w-px h-5 bg-white/20" />
          <BarButton onClick={() => act(allHidden ? 'unhide' : 'hide')} hover="#D1D5DB">
            {allHidden ? '숨김 해제' : '숨김'}
          </BarButton>
          <div className="w-px h-5 bg-white/20" />
          {/* 숨김과 품절 **사이**에 당일품절. 품절에는 '오늘만'과 '계속' 두 갈래가 있는데
              둘이 떨어져 있으면 지금 누르려는 게 어느 쪽인지 매번 다시 읽게 된다. */}
          <BarButton onClick={() => act('todaySoldOut')} hover="#FCD34D">당일품절</BarButton>
          <div className="w-px h-5 bg-white/20" />
          <BarButton onClick={() => act('soldOut')} hover="#FCA5A5">품절</BarButton>
          {anySoldOut && <div className="w-px h-5 bg-white/20" />}
          {anySoldOut && (
            <BarButton onClick={() => act('unsoldOut')} hover="#86EFAC">품절 해제</BarButton>
          )}
        </div>
      )}

      {toast && (
        <div className={`absolute bottom-6 left-1/2 -translate-x-1/2 z-40 ${TOAST_BOX} text-[14px]`}>{toast}</div>
      )}
      </div>

      {/* 우측 — 손님이 보는 화면.
          이 화면에서 숨김을 풀거나 걸고 나서 "진짜 그렇게 보이나"를 확인할 곳이 없었다.
          메뉴관리의 미리보기와 **같은 컴포넌트**다(components/menu/QrPreview.tsx).
          여기 안 보이면 손님에게도 안 보인다 — 그게 이 패널이 하는 말 전부다. */}
      <div className="relative flex-shrink-0 w-[400px] h-full bg-white shadow-[0px_1px_8.3px_1px_rgba(0,0,0,0.1)] overflow-hidden">
        <div className="absolute flex items-baseline gap-[8px]" style={{ left: 26, top: 19 }}>
          <span className="text-[17px] font-semibold text-ink">손님 화면</span>
          <span className="text-[14px] text-[#ADADAD]">실제 주문은 접수되지 않아요</span>
        </div>
        <button
          onClick={() => setPreviewKey(k => k + 1)}
          className="pressable-soft absolute text-[15px] text-[#6A635E] hover:text-ink"
          style={{ right: 26, top: 20 }}
          title="방금 바꾼 게 반영됐는지 다시 불러오기"
        >
          새로고침 ⟳
        </button>
        <QrPreview
          storeId={storeId}
          resetKey={String(previewKey)}
          style={{ left: 0, top: 55, height: 'calc(100% - 55px)', width: 400 }}
        />
      </div>
    </div>
  )
}

function Badge({ tone, children }: { tone: 'warn' | 'danger' | 'mute'; children: React.ReactNode }) {
  const c = tone === 'warn'   ? 'bg-[#FFF4D6] text-[#B45309]'
          : tone === 'danger' ? 'bg-[#FFEFEF] text-[#C92A2A]'
          :                     'bg-[#EDEBE9] text-[#6A635E]'
  return <span className={`rounded-[6px] px-[8px] py-[3px] text-[13px] font-medium ${c}`}>{children}</span>
}

function BarButton({ onClick, hover, children }: { onClick: () => void; hover: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="text-[13px] font-bold transition-colors"
      style={{ color: 'white' }}
      onMouseEnter={e => (e.currentTarget.style.color = hover)}
      onMouseLeave={e => (e.currentTarget.style.color = 'white')}
    >
      {children}
    </button>
  )
}
