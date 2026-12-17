import './mock-bridge'
import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import HomeOrderCard from '../components/home/HomeOrderCard'
import HomeOrderDetail from '../components/home/HomeOrderDetail'
import type { Order } from '../lib/mock-data'
import 'pretendard/dist/web/static/pretendard-subset.css'
import '../index.css'

const now = new Date()
const ago = (m: number) => new Date(now.getTime() - m * 60_000).toISOString()

const ORDERS: Order[] = [
  {
    code: 'ORD-P1', orderNumber: '16801', accountName: '북구청 공원녹지과', orderer: '김민준',
    phone: '010-1234-5678', method: '포장', status: '조리중', prepMins: 15,
    acceptedAt: ago(9), requestedPickupMinutes: 30,
    items: [{
      name: '단호박 샐러드', qty: 2, price: 9500, options: ['레몬 드레싱'],
      optionDetails: [{ name: '레몬 드레싱', extraPrice: 0 }],
    }],
    total: 19000, createdAt: ago(10), remarks: '수저·포크 O',
  },
  {
    code: 'ORD-P2', orderNumber: '16802', accountName: 'KT 침산지점', orderer: '이서연',
    phone: '010-3456-7890', method: '매장 식사', status: '조리중', prepMins: 10,
    acceptedAt: ago(4),
    items: [{ name: '그릭 샐러드', qty: 1, price: 9000, options: [] }],
    total: 9000, createdAt: ago(5), remarks: '',
  },
  {
    code: 'ORD-P3', orderNumber: '16803', accountName: '북부경찰서 교통과', orderer: '박지호',
    phone: '010-4567-8901', method: '배달', status: '조리중', prepMins: 20,
    acceptedAt: ago(25), deliveryFee: 3500,
    items: [{ name: '연어 포케', qty: 1, price: 12000, options: ['현미밥'] }],
    total: 15500, createdAt: ago(26),
    remarks: '[배달주소] 대구 북구 침산동 123 [상세주소] 201호',
  },
]

function Preview() {
  const [picked, setPicked] = useState('ORD-P1')
  const selected = ORDERS.find(o => o.code === picked)!
  return (
    <div className="h-screen bg-canvas flex flex-col">
      <div className="flex-1 min-h-0 flex gap-[16px] px-[24px] py-[20px]">
        <div className="w-[448px] flex-shrink-0 overflow-y-auto px-[6px] flex flex-col gap-[12px]">
          {ORDERS.map(o => (
            <HomeOrderCard key={o.code} order={o} now={now} notified={false}
              selected={picked === o.code} onClick={() => setPicked(o.code)} />
          ))}
        </div>
        <div className="flex-1 min-w-0">
          <HomeOrderDetail order={selected} notified={false} busy={false}
            deliveryBaseFee={3500}
            onNotify={() => {}} onComplete={() => {}} onCancel={() => {}} onReprint={() => {}} />
        </div>
      </div>
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><Preview /></React.StrictMode>,
)
