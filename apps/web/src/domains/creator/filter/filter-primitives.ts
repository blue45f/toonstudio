/** 필터들이 함께 쓰는 색 변환과 한도. 화소를 바꾸는 필터는 `filters.ts`에 있다. */

// ---------------------------------------------------------------------------
// 색 유틸
// ---------------------------------------------------------------------------

/** #rgb / #rrggbb 헥스 파싱. 실패 시 검정 {0,0,0} 폴백. */
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  if (typeof hex === "string") {
    const m6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (m6) {
      return { r: parseInt(m6[1]!, 16), g: parseInt(m6[2]!, 16), b: parseInt(m6[3]!, 16) };
    }
    const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(hex);
    if (m3) {
      // #abc → #aabbcc 와 동일하게 확장.
      return {
        r: parseInt(m3[1]! + m3[1]!, 16),
        g: parseInt(m3[2]! + m3[2]!, 16),
        b: parseInt(m3[3]! + m3[3]!, 16),
      };
    }
  }
  return { r: 0, g: 0, b: 0 };
}

// ---------------------------------------------------------------------------
// 이미지 보정 범위(인스펙터 슬라이더용)
// ---------------------------------------------------------------------------

/**
 * 포스터화 단계 상한 — CSP 사용 설명서(Tonal Correction › Posterization: "You can set between 2 and 20 levels")와
 * 같은 2~20단계. 실시간 필터·Worker·스마트 필터·조정 스택·이미지 보정 패널이 이 값 하나를 함께 쓴다.
 */
export const STUDIO_POSTERIZE_MAX_LEVELS = 20;
