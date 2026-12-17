import { useState } from 'react'

// 복사 버튼 — 아이콘만. 전엔 [복사] 글자 배지라 옆의 전화번호·주소와 글자끼리 경쟁했다.
// 복사 직후 1.5초간 체크로 바뀌어 "눌렸다"를 알린다(토스트 없이).

/**
 * 아이콘 한 변(px). 두 아이콘(복사·체크) 모두 viewBox 16 이라 이 값만 바꾸면
 * 선 굵기까지 같은 비율로 커진다 — 한쪽만 키우면 복사↔체크가 서로 다른 크기로 튄다.
 *
 * 13 이었는데 옆 값 글자(17px)에 비해 눌러야 할 것으로 안 보여서 키웠다.
 * 더 키우면 '값보다 큰 아이콘'이 되어 전화번호·주소보다 먼저 읽힌다.
 */
const ICON = 15
export default function CopyButton({ text, variant = 'gray' }: { text: string; variant?: 'gray' | 'black' }) {
  const [copied, setCopied] = useState(false)
  function handleCopy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  // gray = 어두운 헤더 위, black = 밝은 회색 박스 위.
  // 복사된 뒤에는 이 색을 안 쓴다 — 아래 초록 원이 제 색을 들고 있다.
  const color = variant === 'black' ? '#414141' : '#D9D9D9'
  return (
    <button
      onClick={handleCopy}
      aria-label={copied ? '복사됨' : '복사'}
      title={copied ? '복사됨' : '복사'}
      className="ml-[5px] p-[3px] rounded-[4px] hover:opacity-60 transition-opacity flex-shrink-0"
    >
      {copied ? (
        /* 초록 원 안에 흰 체크 — 선으로만 그린 체크는 옆 글자들 사이에서 획 하나로
           묻혔다. 꽉 찬 원이면 글자가 아니라 **표식**으로 읽혀서 멀리서도 걸린다. */
        <svg width={ICON} height={ICON} viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="8" fill="#00C45A" />
          <path d="M4.4 8.3L6.9 10.8L11.6 5.6" stroke="#FFFFFF" strokeWidth="1.7"
                strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      ) : (
        <svg width={ICON} height={ICON} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="5.4" y="5.4" width="8.1" height="8.1" rx="1.8" stroke={color} strokeWidth="1.4" />
          <path d="M10.6 5.4V4.2A1.8 1.8 0 0 0 8.8 2.4H4.2A1.8 1.8 0 0 0 2.4 4.2v4.6a1.8 1.8 0 0 0 1.8 1.8h1.2"
                stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  )
}
