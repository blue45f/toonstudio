/**
 * 신뢰 출처(Origin) 검증 · 안전 숫자 클램프 · 구형 스마트폰 QR 팔레트/3D 조명 리모컨 세션 보안 모듈.
 *
 * - 128비트 CSPRNG(`crypto.getRandomValues`)로 예측 불가능한 QR 세션 ID를 생성한다.
 * - 세션 토큰은 쿼리 문자열이 아닌 URL 프래그먼트(`#session=...`)에만 배치해 로그/Referer 유출을 막는다.
 * - 30초 페어링 핸드셰이크 TTL과 페어링 완료 후 장시간 명령 세션 수명(기본 8시간)을 분리하고,
 *   세션별 격리 채널명(`toonstudio-hardware-remote-v1:<sessionId>`)·단조 증가 `seq`로 재전송을 차단한다.
 */

import QRCode from "qrcode";

import type { StudioHardwareCommand, StudioHardwareToolId } from "../hardware-command-bus";

export const DEFAULT_TRUSTED_STUDIO_ORIGIN = "https://www.toonstudio.cloud";
export const ALLOWED_STUDIO_HOSTS: ReadonlySet<string> = new Set([
  "www.toonstudio.cloud",
  "toonstudio.cloud",
]);
const ALLOWED_DEV_LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

export const QR_PAIRING_TTL_SECONDS = 30;
export const QR_PAIRED_SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
export const QR_REMOTE_CHANNEL_NAME = "toonstudio-hardware-remote-v1";

/** 비유한(NaN/±Infinity) 입력을 하한(`min`)이 아닌 안전한 기본값(기본: 구간 내 0)으로 폴백하는 클램프. */
export function clampFinite(
  value: number,
  min: number,
  max: number,
  fallback = Math.min(max, Math.max(min, 0)),
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function roundFinite(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * URL 출처를 `new URL()`로 엄격 파싱해 HTTPS + 허용 호스트만 통과시킨다(fail-closed).
 * 사용자 인증 정보(`user@host`)·비허용 도메인·평문 HTTP(명시적 dev localhost 제외)는 모두 기본 출처로 교체한다.
 */
export function sanitizeTrustedStudioOrigin(
  rawOrigin?: string,
  options?: { readonly allowDevLocalhost?: boolean },
): string {
  if (typeof rawOrigin !== "string" || rawOrigin.trim().length === 0) {
    return DEFAULT_TRUSTED_STUDIO_ORIGIN;
  }
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.username !== "" || parsed.password !== "") {
      return DEFAULT_TRUSTED_STUDIO_ORIGIN;
    }
    if (parsed.protocol === "https:" && ALLOWED_STUDIO_HOSTS.has(parsed.host)) {
      return parsed.origin;
    }
    if (
      options?.allowDevLocalhost === true &&
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      ALLOWED_DEV_LOCAL_HOSTNAMES.has(parsed.hostname)
    ) {
      return parsed.origin;
    }
    return DEFAULT_TRUSTED_STUDIO_ORIGIN;
  } catch {
    return DEFAULT_TRUSTED_STUDIO_ORIGIN;
  }
}

export interface QrPhonePairingSession {
  readonly sessionId: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly ttlSeconds: number;
  readonly pairedAtMs: number | null;
  readonly pairedUntilMs: number | null;
  readonly channelName: string;
  readonly pairingUrl: string;
  readonly qrMatrixCells: readonly (readonly (0 | 1)[])[];
}

export interface QrOklchSwatchPayload {
  readonly kind: "palette-swatch";
  readonly sessionId: string;
  readonly seq: number;
  readonly labelKo: string;
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export interface QrLightAnglePayload {
  readonly kind: "light-angle";
  readonly sessionId: string;
  readonly seq: number;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly intensity: number;
}

export interface QrQuickActionPayload<TAction extends string = string> {
  readonly kind: "quick-action";
  readonly sessionId: string;
  readonly seq: number;
  readonly action: TAction;
  readonly currentTool?: StudioHardwareToolId;
  readonly baseTool?: StudioHardwareToolId;
}

export type QrPhoneRemoteEvent<TAction extends string = string> =
  | QrOklchSwatchPayload
  | QrLightAnglePayload
  | QrQuickActionPayload<TAction>;

export interface QrPhoneCommandResult {
  readonly accepted: boolean;
  readonly nextSeq: number;
  readonly busCommand: StudioHardwareCommand | null;
  readonly swatchCssOklch?: string;
  readonly lightRig?: { readonly azimuthDeg: number; readonly elevationDeg: number; readonly intensity: number };
  readonly summaryKo: string;
}

function generateCsprngQrSessionId(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("CSPRNG(crypto.getRandomValues)가 없는 환경에서는 QR 페어링 세션을 발급할 수 없습니다.");
  }
  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return `qr-${hex}`;
}

function buildFallbackQrMatrix(seedText: string, size = 21): readonly (readonly (0 | 1)[])[] {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const rows: (readonly (0 | 1)[])[] = [];
  for (let r = 0; r < size; r += 1) {
    const cols: (0 | 1)[] = [];
    for (let c = 0; c < size; c += 1) {
      const inFinder = (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
      if (inFinder) {
        const lr = r < 7 ? r : r - (size - 7);
        const lc = c < 7 ? c : c - (size - 7);
        const dark = lr === 0 || lr === 6 || lc === 0 || lc === 6 || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
        cols.push(dark ? 1 : 0);
      } else {
        hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
        cols.push(((hash >>> 24) & 1) as 0 | 1);
      }
    }
    rows.push(Object.freeze(cols));
  }
  return Object.freeze(rows);
}

function buildQrMatrixPreview(pairingUrl: string): readonly (readonly (0 | 1)[])[] {
  try {
    const qr = QRCode.create(pairingUrl, { errorCorrectionLevel: "M" });
    const size = qr.modules.size;
    const rows: (readonly (0 | 1)[])[] = [];
    for (let r = 0; r < size; r += 1) {
      const cols: (0 | 1)[] = [];
      for (let c = 0; c < size; c += 1) {
        cols.push((qr.modules.get(r, c) ? 1 : 0) as 0 | 1);
      }
      rows.push(Object.freeze(cols));
    }
    return Object.freeze(rows);
  } catch {
    return buildFallbackQrMatrix(pairingUrl);
  }
}

/** 128비트 CSPRNG 기반 30초 페어링 세션과 프래그먼트(`#session=...`) URL을 생성한다. */
export function createQrPhonePairingSession(
  origin = DEFAULT_TRUSTED_STUDIO_ORIGIN,
  nowMs = Date.now(),
  options?: { readonly allowDevLocalhost?: boolean },
): QrPhonePairingSession {
  const safeOrigin = sanitizeTrustedStudioOrigin(origin, options);
  const safeNow = Number.isFinite(nowMs) ? Math.trunc(nowMs) : Date.now();
  const sessionId = generateCsprngQrSessionId();
  const expiresAtMs = safeNow + QR_PAIRING_TTL_SECONDS * 1000;
  const channelName = `${QR_REMOTE_CHANNEL_NAME}:${sessionId}`;
  // 세션 토큰은 서버 로그·Referer 유출을 막기 위해 URL fragment(#)에만 배치한다.
  const pairingUrl = `${safeOrigin}/studio/tools-companion#session=${encodeURIComponent(sessionId)}&mode=qr-palette`;

  return Object.freeze({
    sessionId,
    createdAtMs: safeNow,
    expiresAtMs,
    ttlSeconds: QR_PAIRING_TTL_SECONDS,
    pairedAtMs: null,
    pairedUntilMs: null,
    channelName,
    pairingUrl,
    qrMatrixCells: buildQrMatrixPreview(pairingUrl),
  });
}

/** 페어링 핸드셰이크 TTL(30초) 만료 여부를 fail-closed로 판정한다(비유한·역행 시각·변조 TTL 모두 만료 처리). */
export function isQrPhoneSessionExpired(
  session: QrPhonePairingSession | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!session || typeof session !== "object") return true;
  const valid =
    Number.isFinite(nowMs) &&
    Number.isFinite(session.createdAtMs) &&
    Number.isFinite(session.expiresAtMs) &&
    session.expiresAtMs - session.createdAtMs === QR_PAIRING_TTL_SECONDS * 1000 &&
    nowMs >= session.createdAtMs &&
    nowMs < session.expiresAtMs;
  return !valid;
}

/** 30초 핸드셰이크 유효 시간 안에 페어링을 확정하고 별도 명령 세션 수명(기본 8시간)을 부여한다. */
export function completeQrPhonePairingHandshake(
  session: QrPhonePairingSession,
  nowMs = Date.now(),
  pairedLifetimeMs = QR_PAIRED_SESSION_LIFETIME_MS,
): QrPhonePairingSession | null {
  if (isQrPhoneSessionExpired(session, nowMs)) return null;
  const safeLifetime = Math.round(clampFinite(pairedLifetimeMs, 60_000, 24 * 60 * 60 * 1000, QR_PAIRED_SESSION_LIFETIME_MS));
  const safeNow = Math.trunc(nowMs);
  return Object.freeze({
    ...session,
    pairedAtMs: safeNow,
    pairedUntilMs: safeNow + safeLifetime,
  });
}

/** 페어링 확정된 명령 세션이 활성 수명(`pairedUntilMs`) 이내인지 fail-closed로 검사한다. */
export function isQrPhonePairedSessionActive(
  session: QrPhonePairingSession | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!session || typeof session !== "object") return false;
  if (session.pairedAtMs === null || session.pairedUntilMs === null) return false;
  return (
    Number.isFinite(nowMs) &&
    Number.isFinite(session.pairedAtMs) &&
    Number.isFinite(session.pairedUntilMs) &&
    session.pairedUntilMs > session.pairedAtMs &&
    nowMs >= session.pairedAtMs &&
    nowMs < session.pairedUntilMs
  );
}

export interface ParsedCompanionHashAndQuery {
  readonly searchWithHashFallback: string;
  readonly qrSessionId: string | null;
  readonly isQrPaletteMode: boolean;
  readonly isEinkRedlineMode: boolean;
  readonly einkEpisode: string;
  readonly einkPage: number;
}

export function parseCompanionQueryAndHash(
  pathname: string,
  search: string,
  hash: string,
): ParsedCompanionHashAndQuery {
  const queryParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const hashRaw = hash.startsWith("#") ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashRaw);

  const merged = new URLSearchParams(queryParams);
  for (const [key, value] of hashParams.entries()) {
    if (!merged.has(key)) {
      merged.set(key, value);
    }
  }
  const mergedStr = merged.toString();

  const rawMode = (hashParams.get("mode") ?? queryParams.get("mode") ?? "").trim();
  const rawHashSession = (hashParams.get("session") ?? "").trim();
  const rawQuerySession = (queryParams.get("session") ?? "").trim();
  const candidateSession = rawHashSession || rawQuerySession || null;
  const isQrSessionToken = candidateSession !== null && /^qr-[a-f0-9]{8,}$/iu.test(candidateSession);
  const isQrPaletteMode = rawMode === "qr-palette" || (isQrSessionToken && !queryParams.has("view"));

  const viewParam = queryParams.get("view") ?? "";
  const isEinkRedlineMode =
    viewParam === "eink-redline" ||
    (pathname.endsWith("/companion/review") &&
      queryParams.get("contrast") === "mono" &&
      queryParams.get("motion") === "none");

  const parsedPage = Number.parseInt(queryParams.get("page") ?? "1", 10);

  return {
    searchWithHashFallback: mergedStr ? `?${mergedStr}` : search,
    qrSessionId: candidateSession,
    isQrPaletteMode,
    isEinkRedlineMode,
    einkEpisode: (queryParams.get("episode") ?? "ep-01").slice(0, 48) || "ep-01",
    einkPage: Number.isFinite(parsedPage) && parsedPage > 0 ? Math.min(999, parsedPage) : 1,
  };
}
