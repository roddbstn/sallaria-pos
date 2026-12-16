import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/**
 * 매장이 정해 둔 **기본 배달팁**.
 *
 * 주문 테이블에는 배달료 합계만 있고 내역이 없어서, 기본/할증으로 가르려면 이 값이
 * 있어야 한다(lib/delivery-fee.ts 의 splitDeliveryFee).
 *
 * 못 읽었으면 `null` 을 그대로 돌려준다 — 기본값 4,000 을 넣어 두면 설정을 안 한
 * 매장에서 "기본 4,000 / 할증 5,200" 같은 **없는 내역**을 자신 있게 보여주게 된다.
 * 모르면 모른다고 하고, 합계만 보여주는 게 맞다.
 */
export function useDeliveryBaseFee(storeId: string | undefined): number | null {
  const [baseFee, setBaseFee] = useState<number | null>(null)

  useEffect(() => {
    if (!storeId) { setBaseFee(null); return }
    let alive = true
    supabase
      .from('stores')
      .select('delivery_tip_base_fee')
      .eq('id', storeId)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return
        setBaseFee(data?.delivery_tip_base_fee ?? null)
      })
    return () => { alive = false }
  }, [storeId])

  return baseFee
}
