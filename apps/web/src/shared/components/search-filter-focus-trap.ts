const FOCUSABLE_SELECTOR = [
  "summary",
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/**
 * 모바일 필터 시트가 열린 동안 배경 랜드마크와 앱 루트를 불활성화하고
 * Escape/Tab 포커스 순환을 보장한다.
 */
export function installSearchFilterFocusTrap({
  sheet,
  portalRoot,
  focusReturnTarget,
  onClose,
}: {
  readonly sheet: HTMLElement | null;
  readonly portalRoot: HTMLElement | null;
  readonly focusReturnTarget: HTMLElement | null;
  readonly onClose: () => void;
}): () => void {
  const previousOverflow = document.body.style.overflow;
  const getFocusable = () =>
    sheet
      ? [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
          (element) => element.tagName === "SUMMARY" || !element.closest("details:not([open])"),
        )
      : [];

  const hiddenTargets: Array<{
    element: HTMLElement;
    prevInert: boolean;
    prevAriaHidden: string | null;
  }> = [];
  const seen = new Set<HTMLElement>();
  const isolateTarget = (candidate: HTMLElement) => {
    if (seen.has(candidate)) return;
    if (
      portalRoot &&
      (candidate === portalRoot ||
        candidate.contains(portalRoot) ||
        portalRoot.contains(candidate))
    ) {
      return;
    }
    seen.add(candidate);
    hiddenTargets.push({
      element: candidate,
      prevInert: Boolean(candidate.inert),
      prevAriaHidden: candidate.getAttribute("aria-hidden"),
    });
    candidate.inert = true;
    candidate.setAttribute("aria-hidden", "true");
  };

  const rootNode = document.getElementById("root");
  if (rootNode) isolateTarget(rootNode);
  for (const landmark of Array.from(
    document.querySelectorAll<HTMLElement>("main, header, footer, [data-site-header]"),
  )) {
    isolateTarget(landmark);
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !sheet) return;
    const focusable = getFocusable();
    if (focusable.length === 0) {
      event.preventDefault();
      sheet.focus();
      return;
    }
    const first = focusable[0]!;
    const last = focusable.at(-1)!;
    const active = document.activeElement;
    if (active === sheet || !sheet.contains(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onFocusIn = (event: FocusEvent) => {
    if (!sheet) return;
    const target = event.target;
    if (target instanceof Node && sheet.contains(target)) return;
    const focusable = getFocusable();
    (focusable[0] ?? sheet).focus();
  };

  document.body.style.overflow = "hidden";
  window.addEventListener("keydown", onKeyDown);
  document.addEventListener("focusin", onFocusIn);
  window.requestAnimationFrame(() => sheet?.focus());

  return () => {
    document.body.style.overflow = previousOverflow;
    window.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("focusin", onFocusIn);
    for (const entry of hiddenTargets) {
      entry.element.inert = entry.prevInert;
      if (entry.prevAriaHidden === null) entry.element.removeAttribute("aria-hidden");
      else entry.element.setAttribute("aria-hidden", entry.prevAriaHidden);
    }
    focusReturnTarget?.focus();
  };
}
