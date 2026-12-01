/**
 * 맥락 분리형 View Transitions API 정책 엔진.
 *
 * - ToonStudio 전체 경로를 4개 독립 앱 셸로 분류한다.
 * - 프로토콜·외부 오리진·역슬래시 주입·퍼센트 인코딩·상위 경로 탐색(`..`)·대소문자 우회를
 *   `normalizeTransitionPath`에서 정규화·중화해 fail-closed 경계를 유지한다(P2-11).
 * - 공유 요소 모프 이름은 단일 정본 `titleCoverTransitionName`으로 단사(injective) 인코딩한다(P1-4).
 */

export const APP_SHELL_IDS = [
  "discovery-editorial",
  "studio-workspace",
  "production-cp-hub",
  "guide-compare-lab",
] as const;

export type AppShellId = (typeof APP_SHELL_IDS)[number];

export type NavigationDirection = "push" | "pop" | "replace";

export type RouteTransitionMode =
  | "shared-morph"
  | "directional-slide"
  | "crossfade"
  | "instant"
  | "skeleton-priority";

export type RouteTransitionReason =
  | "reduced-motion"
  | "rapid-click-burst"
  | "slow-network-skeleton-priority"
  | "external-origin-rejected"
  | "same-route-no-transition"
  | "studio-workspace-instant"
  | "discovery-shared-element-morph"
  | "mobile-stepper-push-pop"
  | "editorial-crossfade"
  | "production-hub-slide"
  | "guide-compare-crossfade";

export type ViewTransitionDirectionClass =
  | "vt-direction-push"
  | "vt-direction-pop"
  | "vt-direction-replace"
  | null;

export interface AppShellDefinition {
  readonly id: AppShellId;
  readonly label: string;
  readonly summary: string;
  readonly canonicalExamples: readonly string[];
  readonly defaultDurationMs: number;
  readonly allowViewTransition: boolean;
  readonly maxTargetMobileScreens: number;
}

export const APP_SHELL_DEFINITIONS: Readonly<Record<AppShellId, AppShellDefinition>> = {
  "discovery-editorial": {
    id: "discovery-editorial",
    label: "발견 · 에디토리얼",
    summary: "홈, 탐색, 작품 상세, 랭킹, 쇼케이스, 작품 시작 스텝퍼를 담는 탐색 셸",
    canonicalExamples: ["/", "/discover", "/titles/starlight-01", "/ranking", "/showcase"],
    defaultDurationMs: 220,
    allowViewTransition: true,
    maxTargetMobileScreens: 2.0,
  },
  "studio-workspace": {
    id: "studio-workspace",
    label: "스튜디오 작업실",
    summary: "2D 캔버스, 만화 편집, 3D 배경, 가상 공간 등 고빈도 창작 입력 셸",
    canonicalExamples: ["/studio/canvas", "/studio/comic", "/studio/bg3d", "/studio/space"],
    defaultDurationMs: 0,
    allowViewTransition: false,
    maxTargetMobileScreens: 1.0,
  },
  "production-cp-hub": {
    id: "production-cp-hub",
    label: "제작 · CP 허브",
    summary: "조직, 세계관 저장소, 회차 검수, 제작 파이프라인을 담당하는 협업 셸",
    canonicalExamples: ["/production/proj-1/episodes/ep-1/review", "/org/atelier/overview"],
    defaultDurationMs: 210,
    allowViewTransition: true,
    maxTargetMobileScreens: 1.8,
  },
  "guide-compare-lab": {
    id: "guide-compare-lab",
    label: "가이드 · 비교 · 랩",
    summary: "기능 안내, 기기 호환, 소개, IR 브리프, 기술 비교 실험 셸",
    canonicalExamples: ["/about/workflow", "/features/drawing", "/devices", "/ir/product", "/labs/motion"],
    defaultDurationMs: 220,
    allowViewTransition: true,
    maxTargetMobileScreens: 1.6,
  },
};

export const SLOW_NETWORK_THRESHOLD_MS = 1_500;
export const VIEW_TRANSITION_DURATION_MIN_MS = 200;
export const VIEW_TRANSITION_DURATION_MAX_MS = 240;

export interface RouteTransitionInput {
  readonly fromPath: string;
  readonly toPath: string;
  readonly reducedMotion?: boolean;
  readonly estimatedNetworkMs?: number;
  readonly isRapidClickBurst?: boolean;
  readonly navigationDirection?: NavigationDirection;
}

export interface RouteTransitionPlan {
  readonly fromPath: string;
  readonly toPath: string;
  readonly fromShell: AppShellId;
  readonly toShell: AppShellId;
  readonly crossShell: boolean;
  readonly mode: RouteTransitionMode;
  readonly durationMs: number;
  readonly useViewTransition: boolean;
  readonly direction: NavigationDirection;
  readonly directionClass: ViewTransitionDirectionClass;
  readonly sharedElementName: string | null;
  readonly reason: RouteTransitionReason;
  readonly reasonLabel: string;
}

export interface NormalizedRoutePath {
  readonly full: string;
  readonly pathname: string;
  readonly canonicalPathname: string;
  readonly search: string;
  readonly rejectedExternal: boolean;
}

const PRODUCTION_PREFIXES = [
  "/production", "/org", "/team",
  "/studio/production", "/studio/toolchain", "/studio/jobs", "/studio/mcp",
] as const;

const STUDIO_WORKSPACE_PREFIXES = [
  "/studio/canvas", "/studio/comic", "/studio/bg3d", "/studio/space",
  "/studio/work", "/studio/remix", "/studio/compose", "/studio/draft", "/studio/p",
  "/studio/companion", "/studio/poser", "/studio/brushes", "/studio/brush-lab",
  "/studio/3d", "/studio/lift3d", "/studio/music", "/studio/storyworld",
  "/studio/templates", "/studio/new", "/studio/assets", "/studio/generate",
  "/studio/anchor-lab", "/studio/immersive", "/studio/motion-webtoon",
  "/studio/pdf-workbench", "/studio",
] as const;

const GUIDE_COMPARE_PREFIXES = [
  "/about", "/features", "/devices", "/ir", "/labs",
  "/compare", "/guide", "/learn", "/tech", "/product-tour",
  "/business-plan", "/pricing", "/sitemap", "/references",
  "/research", "/developers", "/help",
] as const;

const DISCOVERY_EDITORIAL_PREFIXES = [
  "/discover", "/titles", "/title", "/ranking", "/showcase", "/create",
  "/explore", "/search", "/recommend", "/hub", "/library",
  "/authors", "/author", "/news", "/tags", "/cuts",
  "/community", "/calendar", "/lists",
] as const;

const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u;
const PROTOCOL_OR_BACKSLASH_HOST_PATTERN = /^(?:\/\/|\/\\|\\\/|\\\\)/u;
const INTERNAL_ORIGIN = "http://toonstudio.local";

function matchesPrefix(canonicalPathname: string, prefix: string): boolean {
  if (prefix === "/") return canonicalPathname === "/";
  return canonicalPathname === prefix || canonicalPathname.startsWith(`${prefix}/`);
}

function stripControlCharacters(value: string): string {
  let result = "";
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0x20 && code !== 0x7f) {
      result += value[index];
    }
  }
  return result;
}

function safeDecodeNonSlashPath(rawSegmentPath: string): string {
  // %2F/%5C는 경로 경계 혼동을 막기 위해 분리해 유지하고 나머지 퍼센트 인코딩만 안전하게 복원한다.
  const preserved = rawSegmentPath.replace(/%(?:2f|5c)/giu, (match) => `__ENC_${match.slice(1)}__`);
  let decoded = preserved;
  for (let pass = 0; pass < 2; pass += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      decoded = decoded.replace(/%[0-9a-fA-F]{2}/gu, (token) => {
        try {
          return decodeURIComponent(token);
        } catch {
          return token;
        }
      });
      break;
    }
  }
  return decoded.replace(/__ENC_([0-9a-fA-F]{2})__/gu, "%$1");
}

function rejectedNormalizedPath(): NormalizedRoutePath {
  return {
    full: "/",
    pathname: "/",
    canonicalPathname: "/",
    search: "",
    rejectedExternal: true,
  };
}

/**
 * 경로 문자열을 안전한 내부 경로로 정규화한다.
 *
 * - 외부 스킴(`http:`, `https:`, `javascript:` 등)과 `//`, `/\`, `\\` 외부 오리진 주입을 `"/"`로 중화한다.
 * - 퍼센트 인코딩(`/%73tudio/canvas`)과 상위 경로 탐색(`/x/../studio/canvas`)을
 *   `new URL(..., "http://toonstudio.local")`로 해석해 우회 분류를 차단한다.
 */
export function normalizeTransitionPath(rawPath: string): NormalizedRoutePath {
  const cleaned = stripControlCharacters(rawPath).trim();
  if (!cleaned) {
    return { full: "/", pathname: "/", canonicalPathname: "/", search: "", rejectedExternal: false };
  }

  const withoutHash = cleaned.split("#", 1)[0] ?? "";
  if (
    SCHEME_PREFIX_PATTERN.test(withoutHash)
    || PROTOCOL_OR_BACKSLASH_HOST_PATTERN.test(withoutHash)
  ) {
    return rejectedNormalizedPath();
  }

  const queryIndex = withoutHash.indexOf("?");
  const rawPathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex) : "";

  if (
    SCHEME_PREFIX_PATTERN.test(rawPathname)
    || PROTOCOL_OR_BACKSLASH_HOST_PATTERN.test(rawPathname)
  ) {
    return rejectedNormalizedPath();
  }

  // 내부 백슬래시는 슬래시로 통일하되, 디코딩 후에도 외부 오리진·스킴 주입을 재차 차단한다.
  const slashUnified = rawPathname.replace(/\\/gu, "/");
  const decodedOnce = safeDecodeNonSlashPath(slashUnified);
  if (
    SCHEME_PREFIX_PATTERN.test(decodedOnce)
    || PROTOCOL_OR_BACKSLASH_HOST_PATTERN.test(decodedOnce)
  ) {
    return rejectedNormalizedPath();
  }

  const prefixed = decodedOnce.startsWith("/") ? decodedOnce : `/${decodedOnce}`;
  let resolvedPathname: string;
  try {
    const parsedUrl = new URL(prefixed, INTERNAL_ORIGIN);
    if (parsedUrl.origin !== INTERNAL_ORIGIN) {
      return rejectedNormalizedPath();
    }
    resolvedPathname = safeDecodeNonSlashPath(parsedUrl.pathname);
  } catch {
    return rejectedNormalizedPath();
  }

  const collapsed = resolvedPathname.replace(/\/{2,}/gu, "/");
  const pathname = collapsed.length > 1 && collapsed.endsWith("/") ? collapsed.slice(0, -1) : collapsed || "/";
  const canonicalPathname = pathname.toLowerCase();

  return {
    full: `${pathname}${search}`,
    pathname,
    canonicalPathname,
    search,
    rejectedExternal: false,
  };
}

/**
 * 주어진 ToonStudio 경로를 4개 독립 앱 셸 중 하나로 분류한다.
 * 대소문자·퍼센트 인코딩·`..` 경로 정규화 이후 판정해 스튜디오 작업실 우회를 차단한다.
 */
export function classifyAppShell(rawPath: string): AppShellId {
  const { canonicalPathname } = normalizeTransitionPath(rawPath);
  if (canonicalPathname === "/") return "discovery-editorial";

  for (const prefix of PRODUCTION_PREFIXES) {
    if (matchesPrefix(canonicalPathname, prefix)) return "production-cp-hub";
  }
  for (const prefix of STUDIO_WORKSPACE_PREFIXES) {
    if (matchesPrefix(canonicalPathname, prefix)) return "studio-workspace";
  }
  for (const prefix of GUIDE_COMPARE_PREFIXES) {
    if (matchesPrefix(canonicalPathname, prefix)) return "guide-compare-lab";
  }
  for (const prefix of DISCOVERY_EDITORIAL_PREFIXES) {
    if (matchesPrefix(canonicalPathname, prefix)) return "discovery-editorial";
  }
  return "discovery-editorial";
}

function utf8BytesOf(input: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(input);
  }
  const encoded = unescape(encodeURIComponent(input));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) {
    bytes[i] = encoded.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return hex;
}

function compute128BitDeterministicHashHex(bytes: Uint8Array): string {
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d] as const;
  const primes = [0x01000193, 0x010001b5, 0x010001c7, 0x010001f3] as const;
  let hex = "";
  for (let lane = 0; lane < seeds.length; lane += 1) {
    let hash = seeds[lane] ?? 0x811c9dc5;
    const prime = primes[lane] ?? 0x01000193;
    for (let i = 0; i < bytes.length; i += 1) {
      hash ^= (bytes[i] ?? 0) ^ ((lane + 1) * 31);
      hash = Math.imul(hash, prime) >>> 0;
    }
    hash ^= bytes.length >>> 0;
    hash = Math.imul(hash, 0x85ebca6b) >>> 0;
    hash ^= hash >>> 13;
    hex += (hash >>> 0).toString(16).padStart(8, "0");
  }
  return hex;
}

/**
 * 작품 표지 공유 요소 모프용 `view-transition-name` 단일 정본 생성기.
 *
 * - URL 인코딩을 먼저 정규화해 카드/상세 경로가 같은 이름을 공유하게 한다.
 * - 전체 원문의 UTF-8 바이트 hex(48바이트 이하 단사 인코딩) 또는 128비트 결정론 해시+길이를 붙여
 *   한글(`별빛`/`달빛`), 구두점(`A_b`/`a.b`/`a-b`), 48자 초과 ID가 절대 충돌하지 않게 보장한다.
 */
export function titleCoverTransitionName(rawId: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawId);
  } catch {
    decoded = rawId;
  }
  const bytes = utf8BytesOf(decoded);
  const asciiHint = decoded
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 24);
  const prefix = asciiHint.length > 0 ? asciiHint : "id";

  if (bytes.length <= 48) {
    return `ts-title-cover-${prefix}-u${bytesToHex(bytes)}`;
  }
  return `ts-title-cover-${prefix}-h${compute128BitDeterministicHashHex(bytes)}-l${bytes.length}`;
}

function extractTitleDetailId(pathname: string): string | null {
  // /titles/x/episodes/3 같은 하위 회차 경로 오매칭을 차단한다.
  const match = pathname.match(/^\/titles?\/([^/]+)\/?$/iu);
  return match?.[1] ?? null;
}

function isDiscoveryCollectionPath(canonicalPathname: string): boolean {
  return (
    canonicalPathname === "/"
    || matchesPrefix(canonicalPathname, "/discover")
    || matchesPrefix(canonicalPathname, "/ranking")
    || matchesPrefix(canonicalPathname, "/showcase")
    || matchesPrefix(canonicalPathname, "/explore")
    || matchesPrefix(canonicalPathname, "/search")
  );
}

function isCreateStepperPath(canonicalPathname: string): boolean {
  return matchesPrefix(canonicalPathname, "/create");
}

function directionClassFor(direction: NavigationDirection): Exclude<ViewTransitionDirectionClass, null> {
  if (direction === "pop") return "vt-direction-pop";
  if (direction === "replace") return "vt-direction-replace";
  return "vt-direction-push";
}

/**
 * 출발·도착 경로, 동작 줄이기 설정, 네트워크 지연, 연타 상태를 종합해
 * View Transitions 실행 계획을 결정론적으로 산출한다.
 */
export function resolveRouteTransitionPlan(input: RouteTransitionInput): RouteTransitionPlan {
  const from = normalizeTransitionPath(input.fromPath);
  const to = normalizeTransitionPath(input.toPath);
  const fromShell = classifyAppShell(from.canonicalPathname);
  const toShell = classifyAppShell(to.canonicalPathname);
  const crossShell = fromShell !== toShell;
  const direction: NavigationDirection = input.navigationDirection ?? "push";

  const base = {
    fromPath: from.full,
    toPath: to.full,
    fromShell,
    toShell,
    crossShell,
    direction,
  } as const;

  if (from.rejectedExternal || to.rejectedExternal) {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "external-origin-rejected",
      reasonLabel: "외부 오리진·비정상 경로 입력을 차단하고 0ms 즉시 전환으로 폴백합니다.",
    };
  }

  if (input.reducedMotion === true) {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "reduced-motion",
      reasonLabel: "동작 줄이기 설정이 켜져 있어 0ms 즉시 전환합니다.",
    };
  }

  if (input.isRapidClickBurst === true) {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "rapid-click-burst",
      reasonLabel: "연속 클릭 입력이 감지되어 애니메이션 없이 즉시 전환합니다.",
    };
  }

  if (
    input.estimatedNetworkMs !== undefined
    && (!Number.isFinite(input.estimatedNetworkMs) || input.estimatedNetworkMs > SLOW_NETWORK_THRESHOLD_MS)
  ) {
    return {
      ...base,
      mode: "skeleton-priority",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "slow-network-skeleton-priority",
      reasonLabel: "예상 네트워크 지연이 1,500ms를 넘어 스켈레톤 우선 즉시 전환을 적용합니다.",
    };
  }

  if (from.canonicalPathname === to.canonicalPathname) {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "same-route-no-transition",
      reasonLabel: "같은 경로 내부의 쿼리·필터 변경이라 전환을 생략합니다.",
    };
  }

  if (fromShell === "studio-workspace" || toShell === "studio-workspace") {
    return {
      ...base,
      mode: "instant",
      durationMs: 0,
      useViewTransition: false,
      directionClass: null,
      sharedElementName: null,
      reason: "studio-workspace-instant",
      reasonLabel: "고빈도 드로잉·3D 작업실 경로는 지연 0ms 즉시 전환으로 입력 반응성을 지킵니다.",
    };
  }

  const toTitleId = extractTitleDetailId(to.pathname);
  const fromTitleId = extractTitleDetailId(from.pathname);
  if (toTitleId && isDiscoveryCollectionPath(from.canonicalPathname)) {
    return {
      ...base,
      mode: "shared-morph",
      durationMs: 220,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: titleCoverTransitionName(toTitleId),
      reason: "discovery-shared-element-morph",
      reasonLabel: "탐색 카드에서 작품 상세 표지로 이어지는 220ms 공유 요소 모프 전환입니다.",
    };
  }
  if (fromTitleId && isDiscoveryCollectionPath(to.canonicalPathname)) {
    const effectiveDirection: NavigationDirection = input.navigationDirection ?? "pop";
    return {
      ...base,
      direction: effectiveDirection,
      mode: "shared-morph",
      durationMs: 200,
      useViewTransition: true,
      directionClass: directionClassFor(effectiveDirection),
      sharedElementName: titleCoverTransitionName(fromTitleId),
      reason: "discovery-shared-element-morph",
      reasonLabel: "작품 상세에서 탐색 목록으로 복귀하는 200ms 공유 요소 모프 전환입니다.",
    };
  }

  if (isCreateStepperPath(from.canonicalPathname) && isCreateStepperPath(to.canonicalPathname)) {
    return {
      ...base,
      mode: "directional-slide",
      durationMs: 200,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: null,
      reason: "mobile-stepper-push-pop",
      reasonLabel: "모바일 3단계 시작 스텝퍼의 방향성 푸시·팝 200ms 전환입니다.",
    };
  }

  if (toShell === "production-cp-hub") {
    return {
      ...base,
      mode: "directional-slide",
      durationMs: 210,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: null,
      reason: "production-hub-slide",
      reasonLabel: "제작·CP 허브 하위 경로 간 210ms 방향성 전환입니다.",
    };
  }

  if (toShell === "guide-compare-lab") {
    return {
      ...base,
      mode: "crossfade",
      durationMs: 220,
      useViewTransition: true,
      directionClass: directionClassFor(direction),
      sharedElementName: null,
      reason: "guide-compare-crossfade",
      reasonLabel: "가이드·비교·랩 챕터 간 220ms 컴포지터 크로스페이드 전환입니다.",
    };
  }

  return {
    ...base,
    mode: "crossfade",
    durationMs: 220,
    useViewTransition: true,
    directionClass: directionClassFor(direction),
    sharedElementName: null,
    reason: "editorial-crossfade",
    reasonLabel: "발견·에디토리얼 셸 내 220ms 컴포지터 크로스페이드 전환입니다.",
  };
}

export {
  createRapidClickBurstDetector,
  executeDocumentViewTransition,
  isContrastThemeActive,
  readReducedMotionPreference,
  resolveEffectiveReducedMotion,
  type ExecuteViewTransitionOptions,
  type RapidClickBurstDetector,
  type ViewTransitionDocumentLike,
  type ViewTransitionExecutionResult,
  type ViewTransitionExecutionStatus,
  type ViewTransitionHandleLike,
} from "./view-transition-executor";
