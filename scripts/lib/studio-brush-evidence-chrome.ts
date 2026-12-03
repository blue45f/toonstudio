/**
 * 브러시 증거 화면에 들어가면 안 되는 장식. 모두 문서에 출력되지 않는 순간 연출이라, 잉크를 재는
 * 화면에 남으면 잉크와 무관한 획 에너지나 경계·중심 표류로 잡힌다.
 *
 * - 브러시 HUD 카드
 * - Konva 브러시 커서 고리 전용 캔버스
 * - 필기감 이펙트 겹(지우개 부스러기·연필 가루·크레용 밀랍·잉크 튐). 문서 표면 위에 그려져,
 *   숨기지 않으면 누른 채 찍은 장면에만 입자가 남는다.
 */
export const STUDIO_BRUSH_EVIDENCE_CHROME_SELECTORS = [
  '[data-studio-brush-hud="true"]',
  'canvas[data-studio-brush-cursor-canvas="true"]',
  '[data-studio-nib-vfx-overlay="true"]',
] as const;

/** 검증 전용 CSS. 증거 장식을 레이아웃에서 빼 두어 포인터 판정과 잘라 낸 화면 모두에 닿지 않게 한다. */
export const STUDIO_BRUSH_EVIDENCE_CHROME_CSS = STUDIO_BRUSH_EVIDENCE_CHROME_SELECTORS
  .map((selector) => `${selector} { display: none !important; }`)
  .join("\n");

/** Playwright Page에서 이 모듈이 쓰는 부분만. 검증기마다 Playwright 진입점이 달라 구조 타입으로 받는다. */
export interface StudioBrushEvidenceChromePage {
  addStyleTag(options: { content: string }): Promise<unknown>;
}

/** 제스처 전에 한 번 부른다. 누른 뒤 포인터를 옮기거나 기다리면 재야 할 장면 경계를 놓친다. */
export async function hideStudioBrushEvidenceChrome(page: StudioBrushEvidenceChromePage): Promise<void> {
  await page.addStyleTag({ content: STUDIO_BRUSH_EVIDENCE_CHROME_CSS });
}
