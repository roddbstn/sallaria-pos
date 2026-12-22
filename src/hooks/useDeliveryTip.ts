import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

/**
 * 매장이 정해 둔 **배달팁 기준값** — 기본팁과 기본거리.
 *
 * 주문 테이블에는 배달료 합계(orders.delivery_fee)와 거리(orders.delivery_distance_m)만
 * 있고 내역이 없다. 기본/할증으로 가르고(lib/delivery-fee.ts 의 splitDeliveryFee),
 * 할증이 붙은 거리를 역산하려면(surchargeDistanceM) 이 두 값이 있어야 한다.
 *
 * 못 읽었으면 `null` 을 그대로 돌려준다 — 기본값 4,000/2,500 을 넣어 두면 설정을 안 한
 * 매장에서 "기본 4,000 / 할증 5,200" 같은 **없는 내역**을 자신 있게 보여주게 된다.
 * 모르면 모른다고 하고, 합계만 보여주는 게 맞다.
 */
export interface DeliveryTipBasis {
  /** stores.delivery_tip_base_fee */
  baseFee: number | null
  /** stores.delivery_tip_base_distance_m — 이 거리까지는 할증이 없다 */
  baseDistanceM: number | null
}

export function useDeliveryTip(storeId: string | undefined): DeliveryTipBasis {
  const [tip, setTip] = useState<DeliveryTipBasis>({ baseFee: null, baseDistanceM: null })

  useEffect(() => {
    if (!storeId) { setTip({ baseFee: null, baseDistanceM: null }); return }
    let alive = true
    supabase
      .from('stores')
      .select('delivery_tip_base_fee, delivery_tip_base_distance_m')
      .eq('id', storeId)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return
        setTip({
          baseFee:       data?.delivery_tip_base_fee ?? null,
          baseDistanceM: data?.delivery_tip_base_distance_m ?? null,
        })
      })
    return () => { alive = false }
  }, [storeId])

  return tip
}
