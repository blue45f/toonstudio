const BRUSH_MENU_LAUNCHERS = [
  '[data-studio-brush-catalog-launcher="true"]',
  '[data-studio-core-draw-control="brush"]',
  '[data-studio-main-menu-trigger="brush"]',
  '[data-studio-mobile-tool="brush"]',
  '[data-studio-brush-manager-launcher="true"]',
] as const;

/** 현재 원고에서 카탈로그를 닫고 키보드 포커스를 돌려줄 수 있는 버튼을 찾는다. */
export function findStudioBrushMenuLauncher(root: HTMLElement | null): HTMLButtonElement | null {
  if (!root) return null;
  for (const selector of BRUSH_MENU_LAUNCHERS) {
    for (const button of root.querySelectorAll<HTMLButtonElement>(selector)) {
      if (button.disabled || button.closest('[inert], [hidden], [aria-hidden="true"]')) continue;
      const rect = button.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && getComputedStyle(button).visibility === "visible") return button;
    }
  }
  return null;
}

/** 저장 관리에서는 실제 모바일 더보기 summary도 닫은 뒤 돌아갈 수 있는 진입점이다. */
export function findStudioBrushManagerLauncher(root: HTMLElement | null): HTMLElement | null {
  const brushButton = findStudioBrushMenuLauncher(root);
  if (brushButton) return brushButton;
  if (!root) return null;
  for (const summary of root.querySelectorAll<HTMLElement>('summary[data-studio-clarity-more-trigger="true"][aria-controls="studio-drawing-clarity-mobile-menu"]')) {
    if (summary.matches('[disabled], [aria-disabled="true"]') || summary.closest('[inert], [hidden], [aria-hidden="true"]')) continue;
    const rect = summary.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && getComputedStyle(summary).visibility === "visible") return summary;
  }
  return null;
}
