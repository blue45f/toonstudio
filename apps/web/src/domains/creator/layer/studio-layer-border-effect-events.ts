/**
 * 메뉴 '레이어 ▸ 경계 효과…'가 인스펙터의 레이어 탭을 열 때 쏘는 창 이벤트 이름.
 * 메뉴 호스트 시임(StudioPage)은 이 슬라이스가 편집하지 않으므로, 기존
 * `studio-companion-add-text` 관례와 같은 CustomEvent 브리지를 쓴다 — 수신자는
 * StudioInspectorAside 하나다.
 *
 * 메뉴 카탈로그는 첫 Studio 청크에 실리므로, 경계 효과 설정·렌더 모듈과 떼어 이 신호만 따로 둔다.
 */
export const STUDIO_LAYER_BORDER_EFFECT_OPEN_EVENT = "studio-layer-border-effect-open";

/**
 * 메뉴 항목이 부르는 열기 신호 발신기. 메뉴 카탈로그 모듈은 브라우저 전역을 만지면
 * 안 되므로(카탈로그 소유권 경계 테스트) window 접근은 여기 한 곳에만 둔다.
 */
export function requestStudioLayerBorderEffectPanelOpen(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(STUDIO_LAYER_BORDER_EFFECT_OPEN_EVENT));
}
