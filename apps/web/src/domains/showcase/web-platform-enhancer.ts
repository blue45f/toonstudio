import { getExperimentalFeatureSettingsSnapshot } from "@/shared/lib/experimental-feature-settings";
import {
  buildSpeculationRulesJson,
  CATALOG_PRERENDER_URLS,
  STUDIO_PREFETCH_URLS,
} from "@/shared/lib/speculation-rules";

/**
 * 최신 크롬 웹 플랫폼 API 점진적 향상 헬퍼:
 * - View Transitions API (`startSafeViewTransition`)
 * - Speculation Rules API (`installSpeculationRulesOnce`)
 * - 모션 감소 / 고대비 환경 감지 (`readMotionAndContrastPreferences`)
 *
 * 모든 함수는 SSR·jsdom·구형 브라우저에서도 예외 없이 안전하게 폴백한다.
 */

export interface ViewTransitionResult {
  readonly usedViewTransition: boolean;
  readonly reason: "view-transition" | "reduced-motion" | "unsupported" | "fallback-error";
}

export interface SpeculationRulesOptions {
  readonly urls?: readonly string[];
  readonly eagerness?: "conservative" | "moderate" | "eager";
  readonly doc?: Document;
  readonly scriptSupports?: (type: string) => boolean;
}

export interface SpeculationRulesInstallResult {
  /** DOM 주입·재사용 여부이며 브라우저의 선행 요청 실행을 보증하지 않는다. */
  readonly installed: boolean;
  readonly status: "installed" | "already-installed" | "disabled" | "unsupported" | "no-document";
  /** 이 호출이 주입·재사용한 list 규칙의 URL. 미주입·해석 불가이면 비어 있다. */
  readonly urls: readonly string[];
}

export interface MotionContrastPreferences {
  readonly prefersReducedMotion: boolean;
  readonly prefersContrastMore: boolean;
  readonly forcedColors: boolean;
}

const SPECULATION_MARKER_ATTR = "data-toonstudio-speculation";
const SPECULATION_MARKER_VALUE = "showcase-prefetch";

/** @deprecated 호환용 prefetch 목록. 기본 동작은 정본 STUDIO_PRERENDER_URLS를 사용한다. */
export const DEFAULT_SHOWCASE_PREFETCH_URLS: readonly string[] = [
  "/compare/studio",
  "/tech",
  "/compare",
  "/studio/new",
  "/about/technology",
];

export function readMotionAndContrastPreferences(
  win: Pick<Window, "matchMedia"> | undefined = typeof window !== "undefined" ? window : undefined,
): MotionContrastPreferences {
  const matches = (query: string): boolean => {
    try {
      return Boolean(win?.matchMedia?.(query).matches);
    } catch {
      return false;
    }
  };
  return {
    prefersReducedMotion: matches("(prefers-reduced-motion: reduce)"),
    prefersContrastMore: matches("(prefers-contrast: more)"),
    forcedColors: matches("(forced-colors: active)"),
  };
}

interface ViewTransitionHandle {
  readonly ready?: Promise<unknown>;
  readonly updateCallbackDone?: Promise<unknown>;
  readonly finished?: Promise<unknown>;
}

interface ViewTransitionDocument {
  readonly visibilityState?: string;
  readonly querySelectorAll?: (selector: string) => ArrayLike<Element>;
  startViewTransition?: (callback: () => void) => ViewTransitionHandle;
}

function hasDuplicateViewTransitionName(doc: ViewTransitionDocument): boolean {
  if (typeof doc.querySelectorAll !== "function") return false;
  try {
    const candidates = Array.from(doc.querySelectorAll("[data-vt-stage], .ts-showcase-stage"));
    if (candidates.length < 2) return false;
    const seen = new Set<string>();
    for (const node of candidates) {
      const attrName = node.getAttribute("data-vt-stage");
      const computedName =
        typeof getComputedStyle === "function"
          ? (getComputedStyle(node).getPropertyValue("view-transition-name") || "").trim()
          : "";
      const effectiveName = computedName && computedName !== "none" ? computedName : attrName;
      if (!effectiveName || effectiveName === "none") continue;
      if (seen.has(effectiveName)) return true;
      seen.add(effectiveName);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * View Transitions API가 지원되고 사용자가 모션 감소를 켜지 않았을 때만
 * 문서 뷰 전환을 감싸며, 미지원·중복 이름·예외·모션감소 시 즉시 동기 업데이트한다.
 */
export function startSafeViewTransition(
  update: () => void,
  options?: {
    readonly doc?: ViewTransitionDocument;
    readonly win?: Pick<Window, "matchMedia">;
  },
): ViewTransitionResult {
  const prefs = readMotionAndContrastPreferences(options?.win);
  if (prefs.prefersReducedMotion) {
    update();
    return { usedViewTransition: false, reason: "reduced-motion" };
  }

  const targetDoc =
    options?.doc
    ?? (typeof document !== "undefined" ? (document as unknown as ViewTransitionDocument) : undefined);

  if (!targetDoc || typeof targetDoc.startViewTransition !== "function") {
    update();
    return { usedViewTransition: false, reason: "unsupported" };
  }

  if (targetDoc.visibilityState === "hidden") {
    update();
    return { usedViewTransition: false, reason: "unsupported" };
  }

  if (hasDuplicateViewTransitionName(targetDoc)) {
    update();
    return { usedViewTransition: false, reason: "fallback-error" };
  }

  let invoked = false;
  const runOnce = () => {
    if (invoked) return;
    invoked = true;
    update();
  };

  try {
    const transition = targetDoc.startViewTransition(runOnce);
    const handleRejection = () => {
      // 전환이 AbortError/InvalidStateError로 취소돼도 상태 갱신은 반드시 완료한다.
      runOnce();
    };
    if (transition?.ready && typeof transition.ready.catch === "function") {
      void transition.ready.catch(handleRejection);
    }
    if (transition?.updateCallbackDone && typeof transition.updateCallbackDone.catch === "function") {
      void transition.updateCallbackDone.catch(handleRejection);
    }
    if (transition?.finished && typeof transition.finished.catch === "function") {
      void transition.finished.catch(handleRejection);
    }
    return { usedViewTransition: true, reason: "view-transition" };
  } catch {
    runOnce();
    return { usedViewTransition: false, reason: "fallback-error" };
  }
}

function readExistingSpeculationUrls(script: Element): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(script.textContent ?? "");
    if (typeof parsed !== "object" || parsed === null) return [];
    const rules = parsed as Record<string, unknown>;
    const urls = new Set<string>();
    for (const mode of ["prefetch", "prerender"]) {
      const entries: unknown = rules[mode];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (typeof entry !== "object" || entry === null) continue;
        const record = entry as Record<string, unknown>;
        const targets: unknown = record.urls;
        if (Array.isArray(targets)) {
          for (const url of targets) if (typeof url === "string") urls.add(url);
        }
        const where = record.where as { readonly and?: readonly Record<string, unknown>[] } | undefined;
        const hrefMatches = where?.and?.[0]?.href_matches;
        if (typeof hrefMatches === "string") {
          urls.add(hrefMatches);
        } else if (Array.isArray(hrefMatches)) {
          for (const url of hrefMatches) if (typeof url === "string") urls.add(url);
        }
      }
    }
    return [...urls];
  } catch {
    return [];
  }
}

/**
 * 기본 동작은 사용자 설정을 따르는 정본 /studio/* prefetch + /catalog/* prerender 규칙을 주입한다.
 */
export function installSpeculationRulesOnce(
  options?: SpeculationRulesOptions,
): SpeculationRulesInstallResult {
  const urls = options?.urls ?? STUDIO_PREFETCH_URLS;
  const eagerness = options?.eagerness ?? "moderate";
  const targetDoc = options?.doc ?? (typeof document !== "undefined" ? document : undefined);

  if (!targetDoc?.head) {
    return { installed: false, status: "no-document", urls: [] };
  }

  if (!options?.urls && !getExperimentalFeatureSettingsSnapshot().studioPrerender) {
    return { installed: false, status: "disabled", urls: [] };
  }

  const supportsSpeculation =
    options?.scriptSupports
    ?? ((type: string): boolean => {
      if (typeof HTMLScriptElement === "undefined") return false;
      const supportsFn = (HTMLScriptElement as unknown as { supports?: (candidate: string) => boolean }).supports;
      if (typeof supportsFn !== "function") return false;
      try {
        return supportsFn.call(HTMLScriptElement, type);
      } catch {
        return false;
      }
    });

  if (!supportsSpeculation("speculationrules")) {
    return { installed: false, status: "unsupported", urls: [] };
  }

  const existing = targetDoc.head.querySelector(
    `script[${SPECULATION_MARKER_ATTR}="${SPECULATION_MARKER_VALUE}"], script[type="speculationrules"]`,
  );
  if (existing) {
    return { installed: true, status: "already-installed", urls: readExistingSpeculationUrls(existing) };
  }

  const canonicalJson = buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, CATALOG_PRERENDER_URLS);
  const customJson = options?.urls
    ? JSON.stringify({ prefetch: [{ source: "list", urls: [...urls], eagerness }] })
    : canonicalJson;
  const matchesCanonical =
    !options?.urls
    || customJson === canonicalJson
    || (eagerness === "moderate" && buildSpeculationRulesJson(urls, CATALOG_PRERENDER_URLS) === canonicalJson);

  if (!matchesCanonical) {
    const existingLinks = Array.from(
      targetDoc.head.querySelectorAll(`link[rel="prefetch"][${SPECULATION_MARKER_ATTR}="${SPECULATION_MARKER_VALUE}"]`),
    );
    if (existingLinks.length > 0) {
      return {
        installed: true,
        status: "already-installed",
        urls: existingLinks.map((el) => el.getAttribute("href") ?? "").filter(Boolean),
      };
    }
    const safeUrls = urls.filter((candidate) => candidate.startsWith("/") && !candidate.startsWith("//"));
    if (safeUrls.length === 0) {
      return { installed: false, status: "disabled", urls: [] };
    }
    for (const href of safeUrls) {
      const link = targetDoc.createElement("link");
      link.rel = "prefetch";
      link.href = href;
      link.setAttribute(SPECULATION_MARKER_ATTR, SPECULATION_MARKER_VALUE);
      targetDoc.head.appendChild(link);
    }
    return { installed: true, status: "installed", urls: safeUrls };
  }

  const script = targetDoc.createElement("script");
  script.type = "speculationrules";
  script.setAttribute(SPECULATION_MARKER_ATTR, SPECULATION_MARKER_VALUE);
  // 운영 정적 CSP의 script-src 해시(STUDIO_PRERENDER_URLS)와 일치하는 정본 JSON만 인라인 스크립트로 주입한다.
  script.textContent = canonicalJson;
  targetDoc.head.appendChild(script);

  return { installed: true, status: "installed", urls };
}
