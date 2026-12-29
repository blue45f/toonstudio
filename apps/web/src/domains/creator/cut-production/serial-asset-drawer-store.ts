import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";

import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { SerialExtractedAssetPack } from "../serial-asset-automation/serial-asset-automation-types";

export const SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE = "studio-serial-asset-drawer-v12";
export const SERIAL_ASSET_DRAWER_SQLITE_KEY = "library-v1";
export const SERIAL_ASSET_DRAWER_MAX_ENTRIES = 24;
export const SERIAL_ASSET_DRAWER_MAX_PREVIEW_CHARS = 48 * 1024;
const DRAWER_SCHEMA_VERSION = 1;

export type SerialAssetDrawerDatabase = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;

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

async function openDrawerDatabase(): Promise<SerialAssetDrawerDatabase> {
  return requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
}

function decodeDrawerEntries(raw: string | null): readonly SerialAssetDrawerEntry[] {
  if (raw === null) return [];
  if (raw.length > 2 * 1024 * 1024) throw new Error("에셋 서랍 저장 한도를 초과했어요.");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("에셋 서랍 SQLite 데이터가 손상됐어요.");
  }
  const envelope = parsed as Record<string, unknown>;
  if (envelope.schemaVersion !== DRAWER_SCHEMA_VERSION || !Array.isArray(envelope.entries)
      || envelope.entries.length > SERIAL_ASSET_DRAWER_MAX_ENTRIES) {
    throw new Error("에셋 서랍 SQLite 형식이 올바르지 않아요.");
  }
  const entries: SerialAssetDrawerEntry[] = [];
  const ids = new Set<string>();
  for (const item of envelope.entries) {
    const clean = sanitizeEntry(item);
    if (!clean || ids.has(clean.id) || JSON.stringify(clean) !== JSON.stringify(item)) {
      throw new Error("에셋 서랍 항목이 손상됐어요.");
    }
    ids.add(clean.id);
    entries.push(clean);
  }
  return entries;
}

/** SQLite/OPFS만 사용하고, 실패한 저장을 성공으로 표시하지 않는다. */
export async function loadSerialAssetDrawerEntries(database?: SerialAssetDrawerDatabase): Promise<readonly SerialAssetDrawerEntry[]> {
  const target = database ?? await openDrawerDatabase();
  return decodeDrawerEntries(await target.kvGet(SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE, SERIAL_ASSET_DRAWER_SQLITE_KEY));
}

async function mutateDrawer(
  update: (entries: readonly SerialAssetDrawerEntry[]) => readonly SerialAssetDrawerEntry[],
  database?: SerialAssetDrawerDatabase,
): Promise<readonly SerialAssetDrawerEntry[]> {
  const target = database ?? await openDrawerDatabase();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const raw = await target.kvGet(SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE, SERIAL_ASSET_DRAWER_SQLITE_KEY);
    const next = update(decodeDrawerEntries(raw));
    const payload: StoredDrawerEnvelope = { schemaVersion: DRAWER_SCHEMA_VERSION, entries: next };
    if (await target.kvCompareAndSet(SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE, SERIAL_ASSET_DRAWER_SQLITE_KEY, raw, JSON.stringify(payload))) {
      return next;
    }
  }
  throw new Error("에셋 서랍이 변경됐어요. 다시 시도해 주세요.");
}

/** 스타일 DNA 패키지를 로컬 서랍 맨 앞에 추가하고 최대 24개까지 유지한다. */
export async function saveSerialAssetDrawerEntry(
  pack: SerialExtractedAssetPack,
  extra?: SaveSerialAssetDrawerExtra,
  database?: SerialAssetDrawerDatabase,
): Promise<readonly SerialAssetDrawerEntry[]> {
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
  const clean = sanitizeEntry(previewDataUrl ? { ...base, previewDataUrl } : base);
  if (!clean) throw new Error("에셋 서랍 항목을 만들지 못했어요.");
  return mutateDrawer((existing) => [clean, ...existing].slice(0, SERIAL_ASSET_DRAWER_MAX_ENTRIES), database);
}

/** 지정 ID 항목을 로컬 서랍에서 삭제한다. */
export async function deleteSerialAssetDrawerEntry(id: string, database?: SerialAssetDrawerDatabase): Promise<readonly SerialAssetDrawerEntry[]> {
  return mutateDrawer((existing) => existing.filter((entry) => entry.id !== id), database);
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
