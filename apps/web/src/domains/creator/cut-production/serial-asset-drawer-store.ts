import type { SerialExtractedAssetPack } from "../serial-asset-automation/serial-asset-automation-types";

export const SERIAL_ASSET_DRAWER_STORAGE_KEY = "toonstudio.serial-asset-drawer.store";
export const SERIAL_ASSET_DRAWER_MAX_ENTRIES = 24;
export const SERIAL_ASSET_DRAWER_MAX_PREVIEW_CHARS = 48 * 1024;
const DRAWER_SCHEMA_VERSION = 1;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface SerialAssetDrawerEntry {
  readonly id: string;
  readonly labelKo: string;
  readonly savedAtIso: string;
  readonly paletteHexes: readonly string[];
  readonly lineWeightPx: number;
  readonly lineColorHex: string;
  readonly celShadingScore: number;
  readonly contrastRatio: number;
  readonly horizonYRatio: number;
  readonly directingPromptHint: string;
  readonly angleLabelsKo: readonly string[];
  readonly previewDataUrl?: string;
}

export interface SaveSerialAssetDrawerExtra { readonly angleLabelsKo?: readonly string[]; readonly previewDataUrl?: string; }
interface StoredDrawerEnvelope { readonly schemaVersion: 1; readonly entries: readonly SerialAssetDrawerEntry[]; }

let idCounter = 0;

function resolveStorage(explicit?: StorageLike): StorageLike | null {
  if (explicit) return explicit;
  try {
    const candidate = (globalThis as { readonly localStorage?: StorageLike }).localStorage;
    return candidate && typeof candidate.getItem === "function" && typeof candidate.setItem === "function" ? candidate : null;
  } catch (error) {
    void error;
    return null;
  }
}

const clampRange = (v: number, min: number, max: number, fb: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb);
const roundTo = (v: number, d: number): number => { const f = 10 ** d; return Math.round(v * f) / f; };
const sanitizeText = (v: unknown, maxLen: number, fb = ""): string => (typeof v === "string" ? v.trim().slice(0, maxLen) || fb : fb);

function sanitizeStringList(value: unknown, maxItems: number, maxLen: number): readonly string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (trimmed) out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

const ALLOWED_HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const ALLOWED_PREVIEW_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u;

function parseFiniteNumber(value: unknown): number {
  return typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
}

function sanitizeHexList(value: unknown, maxItems: number): readonly string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (ALLOWED_HEX_RE.test(trimmed)) out.push(trimmed.toUpperCase());
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizePreviewDataUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= SERIAL_ASSET_DRAWER_MAX_PREVIEW_CHARS && ALLOWED_PREVIEW_DATA_URL_RE.test(trimmed)
    ? trimmed
    : undefined;
}

function sanitizeEntry(raw: unknown): SerialAssetDrawerEntry | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = sanitizeText(obj.id, 120);
  const labelKo = sanitizeText(obj.labelKo, 80);
  const savedAtIso = sanitizeText(obj.savedAtIso, 40);
  if (!id || !labelKo || !savedAtIso) return null;
  const previewDataUrl = sanitizePreviewDataUrl(obj.previewDataUrl);
  const rawLineColor = sanitizeText(obj.lineColorHex, 16, "#1E1C24");
  const base: SerialAssetDrawerEntry = {
    id,
    labelKo,
    savedAtIso,
    paletteHexes: sanitizeHexList(obj.paletteHexes, 12),
    lineWeightPx: roundTo(clampRange(parseFiniteNumber(obj.lineWeightPx), 0.2, 20, 1.5), 2),
    lineColorHex: ALLOWED_HEX_RE.test(rawLineColor) ? rawLineColor.toUpperCase() : "#1E1C24",
    celShadingScore: Math.round(clampRange(parseFiniteNumber(obj.celShadingScore), 0, 100, 50)),
    contrastRatio: roundTo(clampRange(parseFiniteNumber(obj.contrastRatio), 1, 21, 4.5), 2),
    horizonYRatio: roundTo(clampRange(parseFiniteNumber(obj.horizonYRatio), 0, 1, 0.5), 3),
    directingPromptHint: sanitizeText(obj.directingPromptHint, 2000),
    angleLabelsKo: sanitizeStringList(obj.angleLabelsKo, 12, 40),
  };
  return previewDataUrl ? { ...base, previewDataUrl } : base;
}

function createDrawerEntryId(): string {
  idCounter += 1;
  const cryptoApi = (globalThis as { readonly crypto?: { readonly randomUUID?: () => string } }).crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return `drawer-${cryptoApi.randomUUID()}`;
  return `drawer-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function persistEntries(storage: StorageLike, entries: readonly SerialAssetDrawerEntry[]): boolean {
  const payload: StoredDrawerEnvelope = { schemaVersion: DRAWER_SCHEMA_VERSION, entries };
  try {
    storage.setItem(SERIAL_ASSET_DRAWER_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch (error) {
    void error;
    const stripped = entries.map(({ previewDataUrl: _ignored, ...rest }) => { void _ignored; return rest; });
    try {
      storage.setItem(SERIAL_ASSET_DRAWER_STORAGE_KEY, JSON.stringify({ schemaVersion: DRAWER_SCHEMA_VERSION, entries: stripped } satisfies StoredDrawerEnvelope));
      return true;
    } catch (retryError) {
      void retryError;
      return false;
    }
  }
}

/** 로컬 서랍에 저장된 연재 스타일 DNA 항목을 최신순으로 읽는다. */
export function loadSerialAssetDrawerEntries(storage?: StorageLike): readonly SerialAssetDrawerEntry[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  let raw: string | null;
  try { raw = target.getItem(SERIAL_ASSET_DRAWER_STORAGE_KEY); } catch (error) { void error; return []; }
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch (error) { void error; return []; }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
  const envelope = parsed as Record<string, unknown>;
  if (envelope.schemaVersion !== DRAWER_SCHEMA_VERSION || !Array.isArray(envelope.entries)) return [];
  const entries: SerialAssetDrawerEntry[] = [];
  for (const item of envelope.entries) {
    const clean = sanitizeEntry(item);
    if (clean) entries.push(clean);
    if (entries.length >= SERIAL_ASSET_DRAWER_MAX_ENTRIES) break;
  }
  return entries;
}

/** 스타일 DNA 패키지를 로컬 서랍 맨 앞에 추가하고 최대 24개까지 유지한다. */
export function saveSerialAssetDrawerEntry(
  pack: SerialExtractedAssetPack,
  extra?: SaveSerialAssetDrawerExtra,
  storage?: StorageLike,
): readonly SerialAssetDrawerEntry[] {
  const existing = loadSerialAssetDrawerEntries(storage);
  const previewDataUrl = sanitizePreviewDataUrl(extra?.previewDataUrl);
  const base: SerialAssetDrawerEntry = {
    id: createDrawerEntryId(),
    labelKo: sanitizeText(pack.labelKo, 80, "연재 컷 기준 시트"),
    savedAtIso: new Date().toISOString(),
    paletteHexes: sanitizeStringList(pack.paletteHexes, 12, 16),
    lineWeightPx: roundTo(clampRange(pack.styleDna.estimatedLineWeightPx, 0.2, 20, 1.5), 2),
    lineColorHex: sanitizeText(pack.styleDna.lineColorHex, 16, "#1E1C24"),
    celShadingScore: Math.round(clampRange(pack.styleDna.celShadingScore, 0, 100, 50)),
    contrastRatio: roundTo(clampRange(pack.styleDna.contrastRatio, 1, 21, 4.5), 2),
    horizonYRatio: roundTo(clampRange(pack.perspective.horizonYRatio, 0, 1, 0.5), 3),
    directingPromptHint: sanitizeText(pack.directingPromptHint, 2000),
    angleLabelsKo: sanitizeStringList(extra?.angleLabelsKo, 12, 40),
  };
  const next = [previewDataUrl ? { ...base, previewDataUrl } : base, ...existing].slice(0, SERIAL_ASSET_DRAWER_MAX_ENTRIES);
  const target = resolveStorage(storage);
  if (!target) return next;
  return persistEntries(target, next) ? loadSerialAssetDrawerEntries(target) : existing;
}

/** 지정 ID 항목을 로컬 서랍에서 삭제한다. */
export function deleteSerialAssetDrawerEntry(id: string, storage?: StorageLike): readonly SerialAssetDrawerEntry[] {
  const existing = loadSerialAssetDrawerEntries(storage);
  const next = existing.filter((entry) => entry.id !== id);
  const target = resolveStorage(storage);
  if (!target) return next;
  return persistEntries(target, next) ? loadSerialAssetDrawerEntries(target) : existing;
}

/** 서랍 항목을 다음 회차 컷 작화에 바로 넘길 `SerialExtractedAssetPack`으로 복원한다. */
export function drawerEntryToSerialAssetPack(entry: SerialAssetDrawerEntry): SerialExtractedAssetPack {
  const lineColorHex = sanitizeText(entry.lineColorHex, 16, "#1E1C24");
  const paletteHexes = entry.paletteHexes.length > 0 ? [...entry.paletteHexes] : [lineColorHex];
  const primaryColorHex = paletteHexes[0]!;
  const secondaryColorHex =
    paletteHexes.find((hex) => hex !== primaryColorHex && hex !== lineColorHex)
    ?? paletteHexes.find((hex) => hex !== primaryColorHex)
    ?? null;
  const horizonYRatio = roundTo(clampRange(entry.horizonYRatio, 0, 1, 0.5), 3);
  const pitchDeg = Math.round(clampRange((0.5 - horizonYRatio) * 40 * 1.45, -55, 62, 0));
  const angleId = pitchDeg >= 42 ? "birds-eye" : pitchDeg >= 14 ? "high" : pitchDeg <= -36 ? "worms-eye" : pitchDeg <= -12 ? "low" : "eye-level";
  const perspective = Object.freeze({ perspectiveKind: "one-point" as const, horizonYRatio, pitchDeg, angleId, fovDegrees: 40, lensId: "standard" as const, confidence: 0.5 });
  const vanishingPoints = Object.freeze([Object.freeze({ xRatio: 0.5, yRatio: horizonYRatio, role: "center" as const })]);
  const contrastRatio = roundTo(clampRange(entry.contrastRatio, 1, 21, 4.5), 2);
  const celShadingScore = Math.round(clampRange(entry.celShadingScore, 0, 100, 50));
  const lineWeightPx = roundTo(clampRange(entry.lineWeightPx, 0.2, 20, 1.5), 2);
  const styleDna = Object.freeze({
    estimatedLineWeightPx: lineWeightPx,
    rmsContrast: roundTo(clampRange((contrastRatio - 1) / 20, 0, 1, 0.2), 3),
    contrastRatio,
    celShadingScore,
    primaryColorHex,
    secondaryColorHex,
    lineColorHex,
    opaqueSampleCount: 0,
    inkCoverageRatio: 0,
  });
  return Object.freeze({
    labelKo: entry.labelKo,
    styleDna,
    paletteHexes: Object.freeze(paletteHexes),
    backgroundPaletteHexes: Object.freeze([]),
    perspective,
    vanishingPoints,
    summaryKo: `${entry.labelKo}: 선 굵기 약 ${lineWeightPx}px, 대비 ${contrastRatio}:1, 셀 음영 ${celShadingScore}점`,
    directingPromptHint: entry.directingPromptHint,
    cutDirectingPayload: Object.freeze({
      paletteHexes: Object.freeze(paletteHexes),
      primaryColorHex,
      secondaryColorHex,
      lineColorHex,
      recommendedBrushWidthPx: lineWeightPx,
      contrastRatio,
      celShadingScore,
      perspective,
      vanishingPoints,
      directingPromptHint: entry.directingPromptHint,
    }),
    rightsDefault: Object.freeze({ status: "unknown" as const, commercialUse: false, provenanceKo: "스타일 DNA 서랍 복원 (원화 권리 확인 전)" }),
  });
}
