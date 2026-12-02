/** 작품 표지 공유 요소 View Transition 이름 생성 및 안전한 활성화 가드. */

function utf8BytesOf(input: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(input);
  const encoded = unescape(encodeURIComponent(input));
  return Uint8Array.from(encoded, (ch) => ch.charCodeAt(0));
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) hex += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  return hex;
}

function hash128Hex(bytes: Uint8Array): string {
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d] as const;
  const primes = [0x01000193, 0x010001b5, 0x010001c7, 0x010001f3] as const;
  let hex = "";
  for (let lane = 0; lane < 4; lane += 1) {
    let h = seeds[lane]!;
    const p = primes[lane]!;
    for (let i = 0; i < bytes.length; i += 1) h = Math.imul(h ^ (bytes[i] ?? 0) ^ ((lane + 1) * 31), p) >>> 0;
    h = Math.imul(h ^ (bytes.length >>> 0), 0x85ebca6b) >>> 0;
    hex += ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, "0");
  }
  return hex;
}

export function titleCoverTransitionName(rawId: string): string {
  let decoded = rawId;
  try { decoded = decodeURIComponent(rawId); } catch { /* keep raw */ }
  const bytes = utf8BytesOf(decoded);
  const prefix = decoded.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 24) || "id";
  return bytes.length <= 48
    ? `ts-title-cover-${prefix}-u${bytesToHex(bytes)}`
    : `ts-title-cover-${prefix}-h${hash128Hex(bytes)}-l${bytes.length}`;
}

export function canUseSafeCoverViewTransition(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  if (typeof (document as Document & { startViewTransition?: unknown }).startViewTransition !== "function") return false;
  if (document.documentElement.dataset.designTheme === "contrast") return false;
  if (typeof window.matchMedia === "function" && (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
    || window.matchMedia("(forced-colors: active)").matches
  )) return false;
  return true;
}

let activeCoverElement: HTMLElement | null = null;
let coverTransitionArmedAt = 0;

function clearActiveCoverElement() {
  if (!activeCoverElement) return;
  activeCoverElement.style.viewTransitionName = "";
  activeCoverElement = null;
}

export function armTitleCoverTransition(element: HTMLElement | null, slug: string): void {
  clearActiveCoverElement();
  if (!element || !slug || !canUseSafeCoverViewTransition()) return;
  element.style.viewTransitionName = titleCoverTransitionName(slug);
  activeCoverElement = element;
  coverTransitionArmedAt = Date.now();
  document.documentElement.dataset.tsCoverVtAt = String(coverTransitionArmedAt);
  window.setTimeout(() => { if (activeCoverElement === element) clearActiveCoverElement(); }, 600);
}

export function consumeCoverViewTransitionInFlight(): boolean {
  if (coverTransitionArmedAt <= 0) return false;
  const fresh = Date.now() - coverTransitionArmedAt < 900;
  coverTransitionArmedAt = 0;
  return fresh;
}
