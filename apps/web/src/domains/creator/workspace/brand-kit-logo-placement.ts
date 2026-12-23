/** 브랜드 로고를 페이지에 놓는다. 브랜드 키트의 저장은 `brand-kit.ts`에 있다. */

/** 문서 마스터에서 "브랜드 킷 로고"를 식별하는 고정 id — 일반 요소는 uid()(crypto.randomUUID())를
 *  쓰지만, 이 값은 재적용 시 새 요소를 쌓지 않고 같은 자리(위치·크기)에 교체하기 위해
 *  의도적으로 고정 문자열이다(uuid와 충돌할 일이 없다). */
export const BRAND_KIT_LOGO_MASTER_ID = "brand-kit-logo";

export interface BrandKitLogoPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/**
 * 로고를 캔버스 우하단 모서리에 여백을 두고 종횡비를 보존해 배치한다(코너 워터마크 관례,
 * studio-watermark.ts의 margin 계산과 같은 자릿수). "기존 로고 요소가 있으면 그 위치·크기를
 * 재사용한다"는 로직은 이 함수의 책임이 아니다 — 그건 호출측(StudioPage.tsx)이 결정할
 * "같은 자리에 교체할지, 새로 배치할지"의 정책이고, 이 함수는 "처음 배치할 때" 좌표만
 * 계산하는 순수 함수다.
 */
export function placeBrandKitLogo(
  canvasWidth: number,
  canvasHeight: number,
  sourceWidth: number,
  sourceHeight: number,
  maxDim = 140,
  margin = 28
): BrandKitLogoPlacement {
  const safeW = Math.max(1, sourceWidth);
  const safeH = Math.max(1, sourceHeight);
  const fit = Math.min(1, maxDim / Math.max(safeW, safeH));
  const width = Math.max(1, Math.round(safeW * fit));
  const height = Math.max(1, Math.round(safeH * fit));
  return {
    x: Math.max(0, Math.round(canvasWidth - margin - width)),
    y: Math.max(0, Math.round(canvasHeight - margin - height)),
    width,
    height,
    rotation: 0,
  };
}
