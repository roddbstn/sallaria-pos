import { useEffect, useRef } from 'react'

/**
 * 손님이 보는 화면(QR웹) 미리보기.
 *
 * sallaria.web.app 의 `/demo` 를 그대로 띄운다 — 데모 세션이라 **실제 주문은 접수되지
 * 않는다.** 메뉴·품절·숨김은 라이브 그대로라서, 여기 안 보이면 손님에게도 안 보인다.
 *
 * 메뉴관리와 품절·숨김이 같이 쓴다. 숨김을 걸어 놓고 "진짜 안 보이나"를 확인하는 건
 * 두 화면이 똑같이 하는 일인데, 아래 iframe 함정을 각자 다시 밟을 이유가 없다.
 */

export const QR_ORIGIN = 'https://sallaria.web.app'

interface Props {
  /** 없으면 아예 안 띄운다 — 아래 주석 참고 */
  storeId: string | null | undefined
  /**
   * 미리보기에서 열어 둘 분류. `undefined` 면 동기화하지 않는다(그대로 둔다).
   * `null` 은 '전체'.
   */
  categoryId?: string | null
  /** iframe 치수 — 부모가 정한다. 폭·높이를 **반드시 명시**해야 한다(아래 참고) */
  style: React.CSSProperties
  /** 이 값이 바뀌면 iframe 을 새로 만든다 */
  resetKey?: string
}

export default function QrPreview({ storeId, categoryId, style, resetKey = '' }: Props) {
  const ref = useRef<HTMLIFrameElement | null>(null)

  // 좌측에서 분류를 고르면 미리보기도 따라간다.
  // postMessage 는 "이 부모창 ↔ 이 iframe" 사이에서만 오가므로, 손님이 QR 을 찍어
  // 최상위 탭으로 여는 실제 sallaria.web.app 에는 전혀 영향이 없다.
  useEffect(() => {
    if (categoryId === undefined) return
    ref.current?.contentWindow?.postMessage(
      { type: 'SUNPOS_SELECT_CATEGORY', categoryId },
      QR_ORIGIN
    )
  }, [categoryId])

  // storeId 없이 /demo 를 열면 salaria-prepaid 가 "침산" 매장으로 폴백해 버린다 —
  // 모든 sunpos 계정에서 침산점 메뉴만 보이던 버그가 그것이었다. 세션이 아직
  // 없으면 아예 띄우지 않는다.
  if (!storeId) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-[17px] text-[#ADADAD]">
        매장 정보를 불러오는 중…
      </div>
    )
  }

  return (
    // ⚠️ `<iframe>` 은 replaced element 라, absolute 에 top+bottom 만 주면(height 생략)
    //    일반 div 처럼 안 늘어나고 **브라우저 기본값 150px** 로 떨어진다. 그래서 임베드된
    //    사이트의 공지 모달이 150px 짜리 좁은 창에 끼어 일부만 보였다. 폭도 같은 함정이라
    //    left+right 만으로는 안 늘어난다 — 부모가 width·height 를 명시해서 넘긴다.
    <iframe
      // storeId 를 key 에 넣는다 — 매장이 바뀌면 src 만 갈아끼우는 게 아니라 iframe 을
      // 새로 만들어서, 이전 매장 세션(sessionStorage)이 남아 재사용되지 않게 한다.
      key={`${resetKey}-${storeId}`}
      ref={ref}
      src={`${QR_ORIGIN}/demo?store=${storeId}`}
      title="sallaria.web.app 실제 메뉴 화면 (데모 세션 — 실제 주문 접수 안 됨)"
      className="absolute border-0"
      style={style}
      onLoad={() => {
        if (categoryId === undefined) return
        // 막 로드된 직후엔 아직 메뉴 데이터를 못 받았을 수 있어 바로 보내면 유실된다 —
        // 조금 늦춰 한 번 더 맞춘다.
        setTimeout(() => {
          ref.current?.contentWindow?.postMessage(
            { type: 'SUNPOS_SELECT_CATEGORY', categoryId },
            QR_ORIGIN
          )
        }, 800)
      }}
    />
  )
}
