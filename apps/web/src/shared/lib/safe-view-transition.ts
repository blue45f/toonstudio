/**
 * 공용 Same-Document View Transitions 점진적 향상 유틸리티.
 * - `prefers-reduced-motion: reduce`, `contrast` 테마, `forced-colors: active` 환경에서는
 *   즉시 동기 업데이트로 폴백해 접근성과 명암비 무결성을 보장한다.
 * - SSR·jsdom·미지원 브라우저·연타 취소(`AbortError`)에서도 예외 없이 안전하게 동작한다.
 */

export interface ViewTransitionResult {
  readonly usedViewTransition: boolean;
  readonly reason: "view-transition" | "reduced-motion" | "contrast-mode" | "unsupported" | "fallback-error";
}

export interface MotionContrastPreferences {
  readonly prefersReducedMotion: boolean;
  readonly prefersContrastMore: boolean;
  readonly forcedColors: boolean;
  readonly contrastTheme: boolean;
}

export interface ViewTransitionDocument {
  readonly documentElement?: { readonly getAttribute?: (name: string) => string | null };
  startViewTransition?: (callback: () => void) => { readonly finished?: Promise<unknown> };
}

export function readMotionAndContrastPreferences(
  win: Pick<Window, "matchMedia"> | undefined = typeof window !== "undefined" ? window : undefined,
  doc: Pick<ViewTransitionDocument, "documentElement"> | undefined = typeof document !== "undefined" ? document : undefined,
): MotionContrastPreferences {
  const matches = (query: string): boolean => {
    try {
      return Boolean(win?.matchMedia?.(query).matches);
    } catch {
      return false;
    }
  };
  const contrastTheme = doc?.documentElement?.getAttribute?.("data-design-theme") === "contrast";
  return {
    prefersReducedMotion: matches("(prefers-reduced-motion: reduce)"),
    prefersContrastMore: matches("(prefers-contrast: more)"),
    forcedColors: matches("(forced-colors: active)"),
    contrastTheme,
  };
}

/**
 * View Transitions API가 지원되고 모션 감소·고대비 모드가 꺼져 있을 때만
 * 상태 업데이트를 부드러운 뷰 전환으로 감싼다.
 */
export function startSafeViewTransition(
  update: () => void,
  options?: {
    readonly doc?: ViewTransitionDocument;
    readonly win?: Pick<Window, "matchMedia">;
  },
): ViewTransitionResult {
  const targetDoc =
    options?.doc ??
    (typeof document !== "undefined" ? (document as unknown as ViewTransitionDocument) : undefined);

  const prefs = readMotionAndContrastPreferences(options?.win, targetDoc);
  if (prefs.prefersReducedMotion) {
    update();
    return { usedViewTransition: false, reason: "reduced-motion" };
  }
  if (prefs.contrastTheme || prefs.forcedColors) {
    update();
    return { usedViewTransition: false, reason: "contrast-mode" };
  }

  if (!targetDoc || typeof targetDoc.startViewTransition !== "function") {
    update();
    return { usedViewTransition: false, reason: "unsupported" };
  }

  let invoked = false;
  const runOnce = () => {
    if (invoked) return;
    invoked = true;
    update();
  };

  try {
    const transition = targetDoc.startViewTransition(runOnce);
    if (transition?.finished && typeof transition.finished.catch === "function") {
      void transition.finished.catch(() => {
        // 전환 중 연타로 취소된 경우(AbortError)는 정상 흐름이므로 무시한다.
      });
    }
    return { usedViewTransition: true, reason: "view-transition" };
  } catch {
    runOnce();
    return { usedViewTransition: false, reason: "fallback-error" };
  }
}

export function runSafeSameDocumentViewTransition(update: () => void): void {
  startSafeViewTransition(update);
}
