// 신규 주문 팝업(OrderPopup) 브라우저 미리보기 — dev 전용.
//
//   pnpm vite --config vite.preview.config.ts
//   → http://localhost:5178/dev/order-popup-preview.html
//
// 왜 있나: 이 팝업은 **새 주문이 들어와야만** 뜬다. 모양을 한 줄 고칠 때마다
// 매장에 가상 주문을 넣어 보면 그 주문이 거래처 잔액을 깎고 매출 집계에 남는다
// (실제로 행포케에 '[테스트]' 주문이 그렇게 몇 건 쌓여 있다). 화면을 보려고
// 장부를 건드리는 셈이라, 여기서는 **DB 에 아무것도 쓰지 않고** 같은 화면을 띄운다.
//
// 읽기는 한 군데 일어난다 — useDeliveryTip 이 매장의 기본 배달팁을 조회한다.
// 그래야 '기본/할증 배달료'가 실제 설정대로 갈린다(읽기 전용).

import './mock-bridge'        // ⚠️ 반드시 첫 줄 — lib/ipc 가 window.api 를 한 번만 읽는다

import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import { createPortal } from 'react-dom'
import OrderPopup from '../components/OrderPopup'
import HomeOrderDetail from '../components/home/HomeOrderDetail'
import { useDeliveryTip } from '../hooks/useDeliveryTip'
import { StoreContext } from '../lib/store-context'
import type { Order } from '../lib/mock-data'
import { watchViewportScale } from '../lib/viewport-scale'
import 'pretendard/dist/web/static/pretendard-subset.css'
import '../index.css'

/** 행포케 — 기본팁·기본거리를 실제로 읽어 오려면 진짜 매장 id 여야 한다(읽기만) */
const STORE = {
  userId: 'preview', clientId: 'preview',
  storeId: 'eea77679-67eb-46df-83e4-1491de14e673',
  storeName: '행포케',
  plan: 'pro' as const,
}

/** 실제 행포케 주문 #17201 을 그대로 옮긴 값 — 숫자가 진짜라야 줄바꿈·자릿수가 진짜가 된다 */
const DELIVERY: Order = {
  code: 'preview-delivery', orderNumber: '17201',
  accountName: '중구청 아동복지과', accountType: '과',
  orderer: '김정보', phone: '010-7706-4224',
  method: '배달', status: '주문완료',
  items: [{
    name: '풀드치킨 타코샐러드', qty: 1, price: 15800,
    options: ['통밀또띠아 추가', '과카몰리 추가'],
    optionDetails: [
      { name: '통밀또띠아 추가', extraPrice: 800,  qty: 1 },
      { name: '과카몰리 추가',   extraPrice: 2500, qty: 2 },   // 수량 2 — 칸이 제대로 서는지 보려고
    ],
  }],
  menuSubtotal: 15800,
  deliveryFee: 9200,
  deliveryDistanceM: 7757,
  total: 25000,
  prepMins: 0,
  createdAt: new Date().toISOString(),
  remarks: '[배달주소] 대전 유성구 가정로 168 / [배달상세] 845호 / [배달요청] 전화주시면 마중 나갈게요. / 수저·포크 O',
}

/** 포장 — 배달료가 없을 때 합계 한 줄로 떨어지는지 보는 용도 */
const PICKUP: Order = {
  code: 'preview-pickup', orderNumber: '17202',
  accountName: 'KT 침산지점', accountType: '기업',
  orderer: '박서준', phone: '010-1234-5678',
  method: '포장', status: '주문완료',
  items: [
    { name: '연어 포케', qty: 2, price: 12500, options: ['현미밥', '아보카도 추가'],
      optionDetails: [
        { name: '현미밥',       extraPrice: 0,   qty: 1 },
        { name: '아보카도 추가', extraPrice: 1500, qty: 2 },
      ] },
    { name: '제주 한라봉 에이드', qty: 1, price: 4500, options: [], optionDetails: [] },
  ],
  menuSubtotal: 29500, total: 29500,
  prepMins: 0,
  requestedPickupMinutes: 20,
  createdAt: new Date().toISOString(),
  remarks: '수저 많이 주세요',
}

const CASES: { key: string; label: string; order: Order; where: 'popup' | 'home' }[] = [
  { key: 'delivery', label: '팝업 · 배달 (배달료 내역)', order: DELIVERY, where: 'popup' },
  { key: 'pickup',   label: '팝업 · 포장 (합계만)',      order: PICKUP,   where: 'popup' },
  { key: 'home',     label: '홈 상세 · 배달 (+거리)',    order: DELIVERY, where: 'home'  },
]

/** 홈 우측 패널 — 실제 Home.tsx 와 같은 폭·배경에 끼워 넣어야 줄바꿈이 진짜가 된다 */
function HomePanel({ order }: { order: Order }) {
  const deliveryTip = useDeliveryTip(STORE.storeId)
  return (
    <div className="h-screen p-[16px]" style={{ background: '#E5E5E5' }}>
      <div className="h-full mx-auto" style={{ width: 520 }}>
        <HomeOrderDetail
          order={order}
          deliveryTip={deliveryTip}
          notified={false}
          busy={false}
          onNotify={() => {}}
          onComplete={() => {}}
          onCancel={() => {}}
          onReprint={() => {}}
        />
      </div>
    </div>
  )
}

function Preview() {
  const [key, setKey] = useState('delivery')
  const [nonce, setNonce] = useState(0)
  const current = CASES.find(c => c.key === key)!

  const bar = createPortal(
    <div
      className="fixed left-0 right-0 bottom-0 z-[9999] flex flex-wrap items-center gap-1.5 px-3 py-2"
      style={{ background: 'rgba(30,30,30,0.92)', backdropFilter: 'blur(6px)' }}
    >
      <span className="text-[11px] font-bold mr-1" style={{ color: '#00DD67' }}>팝업 미리보기</span>
      {CASES.map(c => (
        <button
          key={c.key}
          onClick={() => { setKey(c.key); setNonce(n => n + 1) }}
          className="px-2 py-1 rounded text-[11px] font-medium transition-colors"
          style={{
            background: key === c.key ? '#00DD67' : 'rgba(255,255,255,0.12)',
            color:      key === c.key ? '#10231A' : '#E8E8E8',
          }}
        >
          {c.label}
        </button>
      ))}
      <span className="ml-2 text-[11px]" style={{ color: '#9A9A9A' }}>
        DB 에 아무것도 쓰지 않습니다 — 접수·거부를 눌러도 가짜 창구(mock-bridge)로 흘러갑니다
      </span>
    </div>,
    document.getElementById('devbar')!,
  )

  return (
    <StoreContext.Provider value={STORE}>
      {current.where === 'home' ? (
        <HomePanel key={`${key}-${nonce}`} order={current.order} />
      ) : (
        <>
          {/* 팝업은 화면 전체를 덮는 오버레이다 — 뒤에 깔린 POS 대신 회색 바탕만 둔다 */}
          <div className="h-screen w-screen" style={{ background: '#E5E5E5' }} />
          <OrderPopup
            key={`${key}-${nonce}`}
            queue={[current.order]}
            onClose={() => setNonce(n => n + 1)}
          />
        </>
      )}
      {bar}
    </StoreContext.Provider>
  )
}

watchViewportScale()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Preview />
  </React.StrictMode>
)
