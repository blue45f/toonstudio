const TACTILE_CONTROL_SELECTOR = 'button, [role="button"], .fx-press, .fx-ripple, [data-tactile]';
const DRAWING_STAGE_SELECTOR = "canvas, [data-canvas-stage]";
const BLOOM_SETTLE_MS = 320;

function isReducedOrForcedContrast(): boolean {
  if (typeof window === "undefined") return true;
  if (
    typeof document !== "undefined"
    && document.documentElement.getAttribute("data-design-theme") === "contrast"
  ) {
    return true;
  }
  if (typeof window.matchMedia !== "function") return false;
  try {
    return (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
      || window.matchMedia("(forced-colors: active)").matches
    );
  } catch {
    return false;
  }
}

function resolveTactileControl(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest(DRAWING_STAGE_SELECTOR)) return null;
  const control = target.closest<HTMLElement>(TACTILE_CONTROL_SELECTOR);
  if (!control) return null;
  if (control.closest(DRAWING_STAGE_SELECTOR)) return null;
  if (control.hasAttribute("disabled") || control.getAttribute("aria-disabled") === "true") {
    return null;
  }
  return control;
}

/**
 * Miller (1968) · Nielsen (1993) (<100ms 즉시 반응) 및 Doherty & Thadani (1982) (<400ms 완료)에 맞춰
 * 문서 루트에서 수동(passive) 위임 pointerdown으로 탭 좌표(`--fx-origin-x`, `--fx-origin-y`)를 기록한다.
 * 드로잉 <canvas> 및 `[data-canvas-stage]` 입력에는 전혀 개입하지 않는다.
 */
export function installGlobalTactilePointerOrigin(targetDocument: Document | undefined = typeof document !== "undefined" ? document : undefined): () => void {
  if (!targetDocument || typeof window === "undefined") {
    return () => {};
  }

  let activeControl: HTMLElement | null = null;
  const bloomTimers = new Map<HTMLElement, number>();

  const clearTimer = (control: HTMLElement) => {
    const existing = bloomTimers.get(control);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      bloomTimers.delete(control);
    }
  };

  const handlePointerDown = (event: PointerEvent) => {
    if (event.button > 0 || isReducedOrForcedContrast()) return;
    const control = resolveTactileControl(event.target);
    if (!control) return;

    const rect = control.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const xPct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
    const xFormatted = `${xPct.toFixed(1)}%`;
    const yFormatted = `${yPct.toFixed(1)}%`;

    clearTimer(control);
    delete control.dataset.tactileBloom;
    control.style.setProperty("--fx-origin-x", xFormatted);
    control.style.setProperty("--fx-origin-y", yFormatted);
    if (control.classList.contains("fx-ripple") || control.hasAttribute("data-tactile")) {
      control.style.setProperty("--ripple-x", xFormatted);
      control.style.setProperty("--ripple-y", yFormatted);
    }
    activeControl = control;
  };

  const triggerReleaseBloom = () => {
    const control = activeControl;
    activeControl = null;
    if (!control || !control.isConnected || isReducedOrForcedContrast()) return;

    clearTimer(control);
    control.dataset.tactileBloom = "active";
    const timer = window.setTimeout(() => {
      delete control.dataset.tactileBloom;
      bloomTimers.delete(control);
    }, BLOOM_SETTLE_MS);
    bloomTimers.set(control, timer);
  };

  targetDocument.addEventListener("pointerdown", handlePointerDown, { passive: true, capture: true });
  targetDocument.addEventListener("pointerup", triggerReleaseBloom, { passive: true, capture: true });
  targetDocument.addEventListener("pointercancel", () => {
    activeControl = null;
  }, { passive: true, capture: true });

  return () => {
    targetDocument.removeEventListener("pointerdown", handlePointerDown, { capture: true });
    targetDocument.removeEventListener("pointerup", triggerReleaseBloom, { capture: true });
    activeControl = null;
    for (const timer of bloomTimers.values()) {
      window.clearTimeout(timer);
    }
    bloomTimers.clear();
  };
}
