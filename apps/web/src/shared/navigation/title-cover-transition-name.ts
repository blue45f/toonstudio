/**
 * 작품 표지 공유 요소 View Transition 이름 생성 및 안전한 활성화 가드.
 *
 * - `shared` 경계에 두어 `TitleCard`, `RankingPage`, `TitleDetailHero`, `RouteEnterMotion`,
 *   그리고 `view-transition-policy`가 도메인 역참조 없이 동일한 정본 이름과 가드를 공유한다.
 * - 그리드 카드에 정적으로 `view-transition-name`을 모두 걸면 동일 작품 중복 노출 시
 *   브라우저 View Transition이 중단되므로, 클릭 시점에만 활성 표지에 동적 부여한다.
 */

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

export function canUseSafeCoverViewTransition(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  if (typeof (document as Document & { startViewTransition?: unknown }).startViewTransition !== "function") {
    return false;
  }
  if (document.documentElement.dataset.designTheme === "contrast") return false;
  if (typeof window.matchMedia === "function") {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    if (window.matchMedia("(forced-colors: active)").matches) return false;
  }
  return true;
}

let activeCoverElement: HTMLElement | null = null;
let coverTransitionArmedAt = 0;

function clearActiveCoverElement() {
  if (!activeCoverElement) return;
  activeCoverElement.style.viewTransitionName = "";
  activeCoverElement = null;
}

/**
 * 클릭 직전에 활성 표지 1개에만 `view-transition-name`을 동적 부여한다.
 * 이전 활성 표지를 먼저 정리해 동일 DOM 내 중복 `view-transition-name` 충돌을 차단한다.
 */
export function armTitleCoverTransition(element: HTMLElement | null, slug: string): void {
  clearActiveCoverElement();
  if (!element || !slug || !canUseSafeCoverViewTransition()) return;
  element.style.viewTransitionName = titleCoverTransitionName(slug);
  activeCoverElement = element;
  coverTransitionArmedAt = Date.now();
  document.documentElement.dataset.tsCoverVtAt = String(coverTransitionArmedAt);
  window.setTimeout(() => {
    if (activeCoverElement === element) {
      clearActiveCoverElement();
    }
  }, 600);
}

/** 공유 요소 표지 전환이 방금 시작되었으면 1회 소비해 본문 중복 바운스를 억제한다. */
export function consumeCoverViewTransitionInFlight(): boolean {
  if (coverTransitionArmedAt <= 0) return false;
  const fresh = Date.now() - coverTransitionArmedAt < 900;
  coverTransitionArmedAt = 0;
  return fresh;
}
