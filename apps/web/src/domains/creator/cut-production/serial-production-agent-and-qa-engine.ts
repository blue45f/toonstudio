import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";

import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";
import type { StoryboardCutSpec } from "./cut-script-consistency-workbench-engine";
import type { SerialWorldviewWikiReport } from "./serial-worldview-wiki-engine";

export const PRODUCTION_TRACK_IDS = [
  "webtoon-serial",
  "enterprise-shortform",
  "drama-storyboard",
  "animation-animatic",
  "webnovel-qa",
] as const;

export type ProductionTrackId = (typeof PRODUCTION_TRACK_IDS)[number];

export const PRODUCTION_TRACK_LABELS: Readonly<Record<ProductionTrackId, string>> = Object.freeze({
  "webtoon-serial": "웹툰 연재",
  "enterprise-shortform": "기업 쇼폼·릴스",
  "drama-storyboard": "드라마 스토리보드",
  "animation-animatic": "애니메이션 애니매틱",
  "webnovel-qa": "웹소설·원고 검수",
});

export const SERIAL_EPISODE_STAGES = [
  "script",
  "storyboard",
  "lineart",
  "coloring",
  "lettering",
  "qa-ready",
] as const;

export type SerialEpisodeStage = (typeof SERIAL_EPISODE_STAGES)[number];

export const SERIAL_EPISODE_STAGE_LABELS: Readonly<Record<SerialEpisodeStage, string>> = Object.freeze({
  script: "대본·소설",
  storyboard: "콘티",
  lineart: "선화",
  coloring: "채색",
  lettering: "식자·로컬화",
  "qa-ready": "검수 단계",
});

export const SERIAL_PRODUCTION_BOARD_NAMESPACE = "studio-serial-production-board";
export const SERIAL_PRODUCTION_BOARD_KEY = "episodes";
export const SERIAL_BOARD_MAX_EPISODES = 48;
export const SHARED_WORLDVIEW_MAX_BYTES = 2 * 1024 * 1024;
export const SHARED_WORLDVIEW_KIND = "toonstudio-shared-worldview-bible";
const BOARD_SCHEMA_MARKER = 1;
const UTF8_ENCODER = new TextEncoder();

export type SerialProductionBoardDb = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;

export type SerialQaStatus = "ready" | "blocked" | "unverified";

export interface SerialProductionEpisodeRecord {
  readonly id: string;
  readonly episodeNumber: number;
  readonly titleKo: string;
  readonly trackId: ProductionTrackId;
  readonly stage: SerialEpisodeStage;
  readonly dueDateIso: string;
  readonly cutCount: number;
  readonly assignedRoleKo: string;
  readonly linkedAssetCount: number;
  readonly qaScore: number;
  readonly qaStatus: SerialQaStatus;
  readonly notesKo: string;
  readonly updatedAtIso: string;
}

export interface UpsertSerialEpisodeInput {
  readonly id?: string;
  readonly episodeNumber: number;
  readonly titleKo: string;
  readonly trackId: ProductionTrackId;
  readonly stage?: SerialEpisodeStage;
  readonly preserveExistingStage?: boolean;
  readonly dueDateIso?: string;
  readonly cutCount: number;
  readonly assignedRoleKo?: string;
  readonly linkedAssetCount?: number;
  readonly qaScore?: number;
  readonly qaStatus?: SerialQaStatus;
  readonly notesKo?: string;
}

export interface ProductionQaFinding {
  readonly code: string;
  readonly severity: "blocker" | "warn" | "info";
  readonly messageKo: string;
}

export interface ProductionQaReport {
  readonly trackId: ProductionTrackId;
  readonly score: number;
  readonly readyForDelivery: boolean;
  readonly blockerCount: number;
  readonly warningCount: number;
  readonly findings: readonly ProductionQaFinding[];
  readonly summaryKo: string;
}

export interface EnterpriseTrackDeliverablePack {
  readonly trackId: ProductionTrackId;
  readonly trackLabelKo: string;
  readonly titleKo: string;
  readonly cutCount: number;
  readonly estimatedDurationSec: number;
  readonly markdown: string;
  readonly json: Record<string, unknown>;
}

export interface AutonomousAgentStepLog {
  readonly id: string;
  readonly labelKo: string;
  readonly status: "done" | "warn";
  readonly detailKo: string;
}

export interface AutonomousProductionAgentResult {
  readonly trackId: ProductionTrackId;
  readonly steps: readonly AutonomousAgentStepLog[];
  readonly qaReport: ProductionQaReport;
  readonly deliverable: EnterpriseTrackDeliverablePack;
  readonly suggestedEpisode: UpsertSerialEpisodeInput;
  readonly summaryKo: string;
}

export interface SharedWorldviewBibleBundle {
  readonly bundleKind: typeof SHARED_WORLDVIEW_KIND;
  readonly exportedAtIso: string;
  readonly titleKo: string;
  readonly inferredEraKo: string;
  readonly soundtrackCueKo: string;
  readonly stylePaletteHexes: readonly string[];
  readonly characters: readonly {
    readonly nameKo: string;
    readonly speechStyleKo: "존댓말" | "반말" | "혼용";
    readonly dominantToneKo: string;
    readonly traitTags: readonly string[];
  }[];
  readonly worldRules: readonly {
    readonly category: "시대" | "장소" | "소품" | "복선";
    readonly labelKo: string;
    readonly noteKo: string;
  }[];
  readonly worldContextText: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const TRACK_SET = new Set<string>(PRODUCTION_TRACK_IDS);
const STAGE_SET = new Set<string>(SERIAL_EPISODE_STAGES);
const RULE_CATEGORY_SET = new Set<string>(["시대", "장소", "소품", "복선"]);
const SPEECH_STYLE_SET = new Set<string>(["존댓말", "반말", "혼용"]);
const RIGHTS_LABEL_KO: Readonly<Record<StudioLift3dLibraryRights, string>> = Object.freeze({
  owned: "직접 제작",
  "public-domain": "퍼블릭 도메인",
  unknown: "미확인",
});

let episodeIdCounter = 0;

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).byteLength;
}

function isDisallowedCharCode(code: number, singleLine: boolean): boolean {
  if (code >= 0 && code <= 8) return true;
  if (code === 11 || code === 12) return true;
  if (code >= 14 && code <= 31) return true;
  if (code >= 127 && code <= 159) return true;
  if (code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return true;
  if (singleLine && (code === 9 || code === 10 || code === 13)) return true;
  return false;
}

function sanitizeText(value: unknown, maxLen: number, fallback = "", singleLine = true): string {
  if (typeof value !== "string") return fallback;
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    if (!isDisallowedCharCode(value.charCodeAt(i), singleLine)) out += value[i];
  }
  const trimmed = out.trim();
  let cleaned = trimmed.slice(0, maxLen);
  if (cleaned.length > 0) {
    const lastCode = cleaned.charCodeAt(cleaned.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      cleaned = cleaned.slice(0, -1).trimEnd();
    }
  }
  return cleaned || fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeDueDate(value: unknown): string {
  const text = sanitizeText(value, 16);
  if (!ISO_DATE_RE.test(text)) return "";
  const [y, m, d] = text.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d ? text : "";
}

function normalizeIsoTimestamp(value: unknown, fallback: string): string {
  const text = sanitizeText(value, 40);
  if (!text || !Number.isFinite(Date.parse(text))) return fallback;
  return text;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeQaStatus(status: unknown, track: ProductionTrackId, score: number, cuts: number): SerialQaStatus {
  if (status === "blocked") return "blocked";
  if (status !== "ready") return "unverified";
  return score >= 70 && (track === "webnovel-qa" || cuts > 0) ? "ready" : "blocked";
}

function sanitizeEpisodeRecord(raw: unknown): SerialProductionEpisodeRecord | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeText(raw.id, 120);
  const titleKo = sanitizeText(raw.titleKo, 100);
  const updatedAtIso = normalizeIsoTimestamp(raw.updatedAtIso, "");
  const trackId = typeof raw.trackId === "string" && TRACK_SET.has(raw.trackId) ? (raw.trackId as ProductionTrackId) : null;
  const stage = typeof raw.stage === "string" && STAGE_SET.has(raw.stage) ? (raw.stage as SerialEpisodeStage) : null;
  if (!id || !titleKo || !updatedAtIso || !trackId || !stage) return null;
  const cutCount = clampInt(raw.cutCount, 0, 500, 0);
  const qaScore = clampInt(raw.qaScore, 0, 100, 0);
  return {
    id,
    episodeNumber: clampInt(raw.episodeNumber, 1, 9999, 1),
    titleKo,
    trackId,
    stage,
    dueDateIso: normalizeDueDate(raw.dueDateIso),
    cutCount,
    assignedRoleKo: sanitizeText(raw.assignedRoleKo, 40, "담당 미지정"),
    linkedAssetCount: clampInt(raw.linkedAssetCount, 0, 500, 0),
    qaScore,
    qaStatus: normalizeQaStatus(raw.qaStatus, trackId, qaScore, cutCount),
    notesKo: sanitizeText(raw.notesKo, 240, "", false),
    updatedAtIso,
  };
}

function createEpisodeId(): string {
  episodeIdCounter += 1;
  const cryptoApi = (globalThis as { readonly crypto?: { readonly randomUUID?: () => string } }).crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return `ep-${cryptoApi.randomUUID()}`;
  return `ep-${Date.now().toString(36)}-${episodeIdCounter.toString(36)}`;
}

async function openBoardDb(): Promise<SerialProductionBoardDb> {
  return requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
}

type DecodeBoardResult =
  | { readonly ok: true; readonly episodes: SerialProductionEpisodeRecord[] }
  | { readonly ok: false; readonly reason: string };

function decodeBoard(raw: string | null): DecodeBoardResult {
  if (raw === null) return { ok: true, episodes: [] };
  if (raw.length > SHARED_WORLDVIEW_MAX_BYTES || utf8ByteLength(raw) > SHARED_WORLDVIEW_MAX_BYTES) {
    return { ok: false, reason: "연재 회차 보드 저장 용량(2MB)을 초과했어요. 기존 데이터를 보호하기 위해 자동 덮어쓰기를 중단했어요." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "연재 회차 보드 데이터가 손상됐어요. 기존 데이터를 보호하기 위해 자동 덮어쓰기를 중단했어요." };
  }
  if (!isPlainRecord(parsed) || parsed.schemaMarker !== BOARD_SCHEMA_MARKER || !Array.isArray(parsed.episodes)) {
    return { ok: false, reason: "지원하지 않는 연재 회차 보드 형식이에요. 기존 데이터를 보호하기 위해 자동 덮어쓰기를 중단했어요." };
  }
  const out: SerialProductionEpisodeRecord[] = [];
  const seen = new Set<string>();
  for (const item of parsed.episodes) {
    const clean = sanitizeEpisodeRecord(item);
    if (!clean || seen.has(clean.id)) {
      return { ok: false, reason: "연재 회차 보드 항목이 손상됐어요. 기존 데이터를 보호하기 위해 자동 덮어쓰기를 중단했어요." };
    }
    seen.add(clean.id);
    out.push(clean);
  }
  return { ok: true, episodes: out };
}

async function mutateBoard(
  update: (current: readonly SerialProductionEpisodeRecord[]) => readonly SerialProductionEpisodeRecord[],
  database?: SerialProductionBoardDb,
): Promise<readonly SerialProductionEpisodeRecord[]> {
  const target = database ?? await openBoardDb();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const raw = await target.kvGet(SERIAL_PRODUCTION_BOARD_NAMESPACE, SERIAL_PRODUCTION_BOARD_KEY);
    const decoded = decodeBoard(raw);
    if (!decoded.ok) throw new Error(decoded.reason);
    const next = update(decoded.episodes);
    if (next === decoded.episodes) return decoded.episodes;
    const serialized = JSON.stringify({ schemaMarker: BOARD_SCHEMA_MARKER, episodes: next });
    if (utf8ByteLength(serialized) > SHARED_WORLDVIEW_MAX_BYTES) {
      throw new Error("연재 회차 보드 저장 용량(2MB)을 초과했어요.");
    }
    const ok = await target.kvCompareAndSet(
      SERIAL_PRODUCTION_BOARD_NAMESPACE,
      SERIAL_PRODUCTION_BOARD_KEY,
      raw,
      serialized,
    );
    if (ok) return next;
  }
  throw new Error("연재 회차 보드가 동시에 변경됐어요. 다시 시도해 주세요.");
}

/** 이 기기의 SQLite OPFS에 저장된 연재 회차 보드를 읽어 온다. */
export async function loadSerialProductionBoard(
  database?: SerialProductionBoardDb,
): Promise<readonly SerialProductionEpisodeRecord[]> {
  const target = database ?? await openBoardDb();
  const decoded = decodeBoard(await target.kvGet(SERIAL_PRODUCTION_BOARD_NAMESPACE, SERIAL_PRODUCTION_BOARD_KEY));
  if (!decoded.ok) throw new Error(decoded.reason);
  return decoded.episodes;
}

/** 회차를 추가하거나 동일 ID/회차번호+트랙 항목을 갱신한다. 48화 초과 시 예외를 던진다. */
export async function upsertSerialProductionEpisode(
  input: UpsertSerialEpisodeInput,
  database?: SerialProductionBoardDb,
): Promise<readonly SerialProductionEpisodeRecord[]> {
  const nowIso = new Date().toISOString();
  const normalizedInputId = sanitizeText(input.id, 120);
  const trackId: ProductionTrackId = TRACK_SET.has(input.trackId) ? input.trackId : "webtoon-serial";
  const requestedStage: SerialEpisodeStage | null =
    typeof input.stage === "string" && STAGE_SET.has(input.stage) ? (input.stage as SerialEpisodeStage) : null;
  const episodeNumber = clampInt(input.episodeNumber, 1, 9999, 1);
  const titleKo = sanitizeText(input.titleKo, 100, `${episodeNumber}화`);
  return mutateBoard((current) => {
    const matchIdx = normalizedInputId
      ? current.findIndex((item) => item.id === normalizedInputId)
      : current.findIndex((item) => item.episodeNumber === episodeNumber && item.trackId === trackId);
    const existing = matchIdx >= 0 ? current[matchIdx] : undefined;
    if (!existing && current.length >= SERIAL_BOARD_MAX_EPISODES) {
      throw new Error(`연재 회차 보드는 최대 ${SERIAL_BOARD_MAX_EPISODES}화까지 저장할 수 있어요. 완료된 회차를 먼저 정리해 주세요.`);
    }
    const nextStage: SerialEpisodeStage = input.preserveExistingStage && existing
      ? existing.stage
      : requestedStage ?? existing?.stage ?? "script";
    const cutCount = clampInt(input.cutCount, 0, 500, existing?.cutCount ?? 0);
    const qaScore = clampInt(input.qaScore, 0, 100, existing?.qaScore ?? 0);
    // Old or explicitly edited rows have no current verification unless the
    // caller supplies the current report. Keep workflow history separate.
    const qaStatus = normalizeQaStatus(input.qaStatus, trackId, qaScore, cutCount);
    if (nextStage === "qa-ready" && existing?.stage !== "qa-ready" && qaStatus !== "ready") {
      throw new Error("현재 자동 검수를 먼저 통과해야 검수 단계로 이동할 수 있어요.");
    }
    const record: SerialProductionEpisodeRecord = {
      id: existing?.id ?? (normalizedInputId || createEpisodeId()),
      episodeNumber,
      titleKo,
      trackId,
      stage: nextStage,
      dueDateIso: input.dueDateIso !== undefined
        ? normalizeDueDate(input.dueDateIso)
        : existing?.dueDateIso ?? "",
      cutCount,
      assignedRoleKo: input.assignedRoleKo !== undefined
        ? sanitizeText(input.assignedRoleKo, 40, "담당 미지정")
        : existing?.assignedRoleKo ?? "담당 미지정",
      linkedAssetCount: clampInt(input.linkedAssetCount, 0, 500, existing?.linkedAssetCount ?? 0),
      qaScore,
      qaStatus,
      notesKo: input.notesKo !== undefined ? sanitizeText(input.notesKo, 240, "", false) : existing?.notesKo ?? "",
      updatedAtIso: nowIso,
    };
    const rest = current.filter((item) => item.id !== record.id);
    return [record, ...rest].sort((a, b) => a.episodeNumber - b.episodeNumber || a.titleKo.localeCompare(b.titleKo, "ko"));
  }, database);
}

/** 지정 회차를 다음 제작 단계로 한 칸 이동한다. 대상이 없으면 불필요한 쓰기를 건너뛴다. */
export async function advanceSerialEpisodeStage(
  episodeId: string,
  database?: SerialProductionBoardDb,
): Promise<readonly SerialProductionEpisodeRecord[]> {
  const nowIso = new Date().toISOString();
  return mutateBoard((current) => {
    let changed = false;
    const next = current.map((item) => {
      if (item.id !== episodeId) return item;
      const idx = SERIAL_EPISODE_STAGES.indexOf(item.stage);
      const nextStage = SERIAL_EPISODE_STAGES[Math.min(SERIAL_EPISODE_STAGES.length - 1, idx + 1)]!;
      if (nextStage === item.stage) return item;
      if (nextStage === "qa-ready" && item.qaStatus !== "ready") {
        throw new Error("현재 자동 검수를 먼저 통과해야 검수 단계로 이동할 수 있어요.");
      }
      changed = true;
      return { ...item, stage: nextStage, updatedAtIso: nowIso };
    });
    return changed ? next : current;
  }, database);
}

/** 지정 회차를 연재 보드에서 삭제한다. 대상이 없으면 불필요한 쓰기를 건너뛴다. */
export async function removeSerialProductionEpisode(
  episodeId: string,
  database?: SerialProductionBoardDb,
): Promise<readonly SerialProductionEpisodeRecord[]> {
  return mutateBoard((current) => {
    const filtered = current.filter((item) => item.id !== episodeId);
    return filtered.length === current.length ? current : filtered;
  }, database);
}

function stripQuotedDialogue(text: string): string {
  return text.replace(/["“「][^"”」]*["”」]/gu, " ");
}

function countQuotedDialogueChars(text: string): number {
  let count = 0;
  for (const match of text.matchAll(/["“「]([^"”」]*)["”」]/gu)) {
    count += match[1]?.length ?? 0;
  }
  return count;
}

/** 웹소설·시나리오·기업 공정 트랙별 결정적 품질 검수를 수행한다. */
export function auditManuscriptAndProductionPack(input: {
  readonly scriptText: string;
  readonly novelText?: string;
  readonly cuts: readonly StoryboardCutSpec[];
  readonly trackId: ProductionTrackId;
  readonly worldRules: readonly string[];
  readonly hasLockedDna: boolean;
  readonly assetDrawerCount: number;
  readonly rightsStatus: StudioLift3dLibraryRights;
}): ProductionQaReport {
  const findings: ProductionQaFinding[] = [];
  const rawScript = input.scriptText.trim();
  const novelBody = (input.novelText ?? "").trim();

  if (!rawScript && !novelBody && input.cuts.length === 0) {
    findings.push({ code: "empty-manuscript", severity: "blocker", messageKo: "대본이나 소설 본문이 비어 있어 검수와 납품 시트를 만들 수 없어요." });
  } else if (input.trackId !== "webnovel-qa" && input.cuts.length === 0) {
    findings.push({ code: "no-parsed-cuts", severity: "blocker", messageKo: "분석된 컷이 없어요. `[컷 1]` 형식이나 대본을 입력해 주세요." });
  }
  if (input.trackId === "enterprise-shortform" && input.cuts.length > 0 && (input.cuts.length < 4 || input.cuts.length > 8)) {
    findings.push({ code: "shortform-cut-range", severity: "warn", messageKo: `기업 쇼폼 권장 분량은 4~8컷이에요(현재 ${input.cuts.length}컷). 훅과 CTA 호흡을 조정해 주세요.` });
  }
  if (input.trackId === "drama-storyboard" && input.cuts.length > 0 && (input.cuts.length < 6 || input.cuts.length > 14)) {
    findings.push({ code: "drama-cut-range", severity: "warn", messageKo: `드라마 스토리보드 권장 회차 단위는 6~14컷이에요(현재 ${input.cuts.length}컷).` });
  }
  if (input.trackId === "animation-animatic" && input.cuts.length > 0) {
    const distinctShots = new Set(input.cuts.map((c) => c.shotType)).size;
    if (distinctShots < 2 && input.cuts.length >= 3) {
      findings.push({ code: "animatic-shot-variety", severity: "warn", messageKo: "애니매틱 샷 종류가 단조로워요. 와이드·클로즈업·로우앵글을 섞어 리듬을 살려 주세요." });
    }
  }
  if (input.trackId === "webnovel-qa") {
    const narration = stripQuotedDialogue(novelBody || rawScript);
    const hasFirstPerson = /(?<![가-힣])(?:나는|내가|나의)(?=[\s.,!?]|$)/u.test(narration);
    const hasThirdPerson = /(?<![가-힣])(?:그는|그녀는|그의|그녀의)(?=[\s.,!?]|$)/u.test(narration);
    if (hasFirstPerson && hasThirdPerson) {
      findings.push({ code: "webnovel-pov-mix", severity: "warn", messageKo: "대사 밖 지문에 1인칭(나는·내가)과 3인칭(그는·그녀는) 시점이 섞여 있어요." });
    }
  }

  let longDialogueCount = 0;
  let missingSpeakerCount = 0;
  for (const cut of input.cuts) {
    if (cut.dialogue.length > 60) longDialogueCount += 1;
    if (cut.dialogue.length > 0 && !cut.speaker.trim()) missingSpeakerCount += 1;
  }
  if (longDialogueCount > 0) {
    findings.push({ code: "long-dialogue", severity: "warn", messageKo: `60자를 넘는 대사가 ${longDialogueCount}컷 있어요. 말풍선을 2개로 나누면 가독성이 좋아져요.` });
  }
  if (missingSpeakerCount > 0) {
    findings.push({ code: "missing-speaker", severity: "warn", messageKo: `화자가 지정되지 않은 대사가 ${missingSpeakerCount}컷 있어요.` });
  }
  if (input.worldRules.length === 0) {
    findings.push({ code: "world-rules-empty", severity: "info", messageKo: "세계관 규칙이 아직 없어요. 시대·장소·복선을 위키에 먼저 정리하면 검수 정확도가 높아져요." });
  }
  if (!input.hasLockedDna) {
    findings.push({
      code: "style-dna-unlocked",
      severity: input.trackId === "webtoon-serial" ? "warn" : "info",
      messageKo: "연재 화풍 DNA가 잠겨 있지 않아요. 선 굵기와 팔레트 편차를 줄이려면 기준 컷을 잠가 두세요.",
    });
  }
  if (input.rightsStatus === "unknown" && (input.trackId === "enterprise-shortform" || input.trackId === "drama-storyboard" || input.trackId === "animation-animatic")) {
    findings.push({ code: "rights-unknown", severity: "warn", messageKo: "3D 자산 권리가 '미확인' 상태예요. 상업 납품 전 권리 선언을 확인해 주세요." });
  }

  const blockerCount = findings.filter((f) => f.severity === "blocker").length;
  const warningCount = findings.filter((f) => f.severity === "warn").length;
  const infoCount = findings.filter((f) => f.severity === "info").length;
  const score = blockerCount > 0 ? 0 : Math.max(25, Math.min(100, 100 - warningCount * 10 - infoCount * 3 + (input.assetDrawerCount > 0 ? 2 : 0)));
  const readyForDelivery = blockerCount === 0 && score >= 70;
  return {
    trackId: input.trackId,
    score,
    readyForDelivery,
    blockerCount,
    warningCount,
    findings,
    summaryKo: `${PRODUCTION_TRACK_LABELS[input.trackId]} 검수 ${score}점 · 차단 ${blockerCount}건 · 주의 ${warningCount}건 · ${readyForDelivery ? "자동 제작안 검수 통과" : "보완 필요"}`,
  };
}

function formatTimecode(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
}

/** 기업 공정 트랙별 납품 시트(JSON·마크다운)를 조립한다. */
export function buildEnterpriseTrackDeliverablePack(input: {
  readonly trackId: ProductionTrackId;
  readonly titleKo: string;
  readonly cuts: readonly StoryboardCutSpec[];
  readonly novelText?: string;
  readonly qaReport: ProductionQaReport;
  readonly linkedAssetCount: number;
}): EnterpriseTrackDeliverablePack {
  const trackLabelKo = PRODUCTION_TRACK_LABELS[input.trackId];
  const titleKo = sanitizeText(input.titleKo, 100, "툰스튜디오 제작안");
  const cuts = input.cuts;

  let elapsed = 0;
  const sheetRows = cuts.map((cut, idx) => {
    const durationSec = input.trackId === "enterprise-shortform"
      ? (idx === 0 ? 3 : 4)
      : input.trackId === "animation-animatic"
        ? (cut.dialogue.length > 24 ? 4 : 3)
        : 5;
    const startSec = elapsed;
    elapsed += durationSec;
    return {
      index: cut.index,
      timecode: formatTimecode(startSec),
      durationSec,
      frames24fps: durationSec * 24,
      shotType: cut.shotType,
      locationKo: sanitizeText(cut.locationKo, 60, "주요 공간"),
      speaker: sanitizeText(cut.speaker, 40),
      dialogue: sanitizeText(cut.dialogue, 240),
      emotionKo: sanitizeText(cut.emotionKo, 40),
      roleKo: input.trackId === "enterprise-shortform"
        ? (idx === 0 ? "훅(0~3초)" : idx === cuts.length - 1 ? "CTA·엔딩" : "전개")
        : sanitizeText(cut.emotionKo, 40),
      props: cut.propHints.map((p) => sanitizeText(p, 40)).filter(Boolean),
    };
  });

  const cast = [...new Set(sheetRows.map((c) => c.speaker).filter(Boolean))];
  const locations = [...new Set(sheetRows.map((c) => c.locationKo).filter((l) => l && l !== "미지정 배경"))];
  const novelSource = (input.novelText ?? "").trim();
  const dialogueChars = input.trackId === "webnovel-qa" && novelSource.length > 0
    ? countQuotedDialogueChars(novelSource)
    : sheetRows.reduce((sum, c) => sum + c.dialogue.length, 0);
  const totalChars = Math.max(1, novelSource.length || cuts.reduce((sum, c) => sum + c.actionSummaryKo.length + c.dialogue.length, 0));
  const dialogueRatioPct = Math.round(Math.min(100, (dialogueChars / totalChars) * 100));

  const lines = [
    `# ${titleKo} — ${trackLabelKo} 납품 시트`,
    "- 자동 원고·제작안 검수 결과입니다. 실제 작화·납품 완료를 뜻하지 않아요.",
    `- 검수 점수: ${input.qaReport.score}점 (${input.qaReport.readyForDelivery ? "자동 제작안 검수 통과" : "보완 필요"})`,
    `- 총 컷 수: ${cuts.length}컷 · 예상 길이: ${elapsed}초 · 연결 에셋: ${input.linkedAssetCount}건`,
    "",
  ];
  if (input.trackId === "animation-animatic") {
    lines.push("## 24fps 애니매틱 노출 시트", ...sheetRows.map((r) => `- ${r.timecode} [컷 ${r.index}] ${r.shotType} · ${r.frames24fps}f (${r.durationSec}s) · ${r.emotionKo}${r.dialogue ? ` — ${r.speaker}: "${r.dialogue}"` : ""}`));
  } else if (input.trackId === "enterprise-shortform") {
    lines.push("## 9:16 쇼폼 구성(훅·전개·CTA)", ...sheetRows.map((r) => `- ${r.timecode} [${r.roleKo}] 컷 ${r.index} (${r.durationSec}s) · ${r.locationKo}${r.dialogue ? ` — "${r.dialogue}"` : ""}`));
  } else if (input.trackId === "drama-storyboard") {
    lines.push("## 출연진 콜시트 · 로케이션", `- 출연진: ${cast.join(", ") || "미지정"}`, `- 로케이션: ${locations.join(", ") || "미지정"}`, "", "## 씬·컷 표", ...sheetRows.map((r) => `- 씬 ${r.index} (${r.locationKo} / ${r.shotType}) · 소품: ${r.props.join(", ") || "없음"}`));
  } else if (input.trackId === "webnovel-qa") {
    lines.push("## 웹소설 원고 통계", `- 본문 길이: ${totalChars}자 · 대사 비중: ${dialogueRatioPct}%`, `- 등장인물: ${cast.join(", ") || "미지정"}`, `- 주요 검수 항목: ${input.qaReport.findings.map((f) => f.messageKo).join(" / ") || "이상 없음"}`);
  } else {
    lines.push("## 연재 컷 체크리스트", ...sheetRows.map((r) => `- [컷 ${r.index}] ${r.locationKo} · ${r.shotType} · ${r.emotionKo}${r.speaker ? ` · ${r.speaker}` : ""}`));
  }

  return {
    trackId: input.trackId,
    trackLabelKo,
    titleKo,
    cutCount: cuts.length,
    estimatedDurationSec: elapsed,
    markdown: lines.join("\n"),
    json: {
      schemaKind: "toonstudio-enterprise-deliverable",
      trackId: input.trackId,
      trackLabelKo,
      titleKo,
      estimatedDurationSec: elapsed,
      linkedAssetCount: input.linkedAssetCount,
      qaScore: input.qaReport.score,
      readyForDelivery: input.qaReport.readyForDelivery,
      verificationScope: "automated-manuscript-plan",
      productionCompletionVerified: false,
      cast,
      locations,
      dialogueRatioPct,
      rows: sheetRows,
      findings: input.qaReport.findings,
    },
  };
}

/** 5단계 결정적 자율 제작 에이전트를 실행해 검수 결과·납품 시트·보드 회차 스냅샷을 반환한다. */
export function runAutonomousProductionAgent(input: {
  readonly trackId: ProductionTrackId;
  readonly episodeNumber: number;
  readonly titleKo: string;
  readonly dueDateIso?: string;
  readonly assignedRoleKo?: string;
  readonly scriptText: string;
  readonly novelText?: string;
  readonly cuts: readonly StoryboardCutSpec[];
  readonly worldRules: readonly string[];
  readonly hasLockedDna: boolean;
  readonly assetDrawerCount: number;
  readonly rightsStatus: StudioLift3dLibraryRights;
}): AutonomousProductionAgentResult {
  const qaReport = auditManuscriptAndProductionPack(input);
  const deliverable = buildEnterpriseTrackDeliverablePack({
    trackId: input.trackId,
    titleKo: input.titleKo,
    cuts: input.cuts,
    novelText: input.novelText,
    qaReport,
    linkedAssetCount: input.assetDrawerCount,
  });
  const novelCharCount = (input.novelText ?? "").trim().length;
  const hasWebnovelBody = input.trackId === "webnovel-qa" && novelCharCount > 0;
  const steps: AutonomousAgentStepLog[] = [
    {
      id: "parse-script",
      labelKo: "1. 원고·대본 컷 구조 분석",
      status: input.cuts.length > 0 || hasWebnovelBody ? "done" : "warn",
      detailKo: input.cuts.length === 0 && hasWebnovelBody
        ? `소설 본문 ${novelCharCount}자 분석 완료`
        : hasWebnovelBody
          ? `총 ${input.cuts.length}컷 · 예상 길이 ${deliverable.estimatedDurationSec}초 파악 · 소설 본문 ${novelCharCount}자 분석 완료`
          : `총 ${input.cuts.length}컷 · 예상 길이 ${deliverable.estimatedDurationSec}초 파악`,
    },
    {
      id: "track-qa",
      labelKo: "2. 트랙별 품질 검수",
      status: qaReport.readyForDelivery ? "done" : "warn",
      detailKo: `점수 ${qaReport.score}점 (차단 ${qaReport.blockerCount} · 주의 ${qaReport.warningCount})`,
    },
    {
      id: "dna-rights-check",
      labelKo: "3. 화풍 DNA·에셋 서랍·권리 확인",
      status: input.hasLockedDna && input.rightsStatus !== "unknown" ? "done" : "warn",
      detailKo: `DNA ${input.hasLockedDna ? "잠금" : "미잠금"} · 에셋 ${input.assetDrawerCount}건 · 권리 ${RIGHTS_LABEL_KO[input.rightsStatus]}`,
    },
    {
      id: "build-deliverable",
      labelKo: "4. 납품 시트(JSON·마크다운) 조립",
      status: "done",
      detailKo: `${PRODUCTION_TRACK_LABELS[input.trackId]} 규격 시트 준비 완료`,
    },
    {
      id: "prepare-board-row",
      labelKo: "5. 연재 회차 보드 스냅샷 준비",
      status: "done",
      detailKo: `${input.episodeNumber}화 '${sanitizeText(input.titleKo, 40, `${input.episodeNumber}화`)}' 보드 반영 준비`,
    },
  ];
  const suggestedEpisode: UpsertSerialEpisodeInput = {
    episodeNumber: clampInt(input.episodeNumber, 1, 9999, 1),
    titleKo: sanitizeText(input.titleKo, 100, `${input.episodeNumber}화`),
    trackId: input.trackId,
    stage: input.cuts.length > 0 ? "storyboard" : "script",
    preserveExistingStage: true,
    ...(input.dueDateIso !== undefined ? { dueDateIso: input.dueDateIso } : {}),
    cutCount: input.cuts.length,
    assignedRoleKo: input.assignedRoleKo ?? "총괄 PD",
    linkedAssetCount: input.assetDrawerCount,
    qaScore: qaReport.score,
    qaStatus: qaReport.readyForDelivery ? "ready" : "blocked",
    notesKo: qaReport.summaryKo,
  };
  return {
    trackId: input.trackId,
    steps,
    qaReport,
    deliverable,
    suggestedEpisode,
    summaryKo: `자율 에이전트 5단계 완료 · ${qaReport.summaryKo}`,
  };
}

/** 작품 위키와 잠금 화풍 팔레트를 팀 공유용 세계관 바이블 JSON 번들로 내보낸다. */
export function exportSharedWorldviewBundle(
  report: SerialWorldviewWikiReport,
  stylePaletteHexes: readonly string[],
  worldContextText: string,
): SharedWorldviewBibleBundle {
  return {
    bundleKind: SHARED_WORLDVIEW_KIND,
    exportedAtIso: new Date().toISOString(),
    titleKo: sanitizeText(report.titleKo, 100, "공유 세계관 바이블"),
    inferredEraKo: sanitizeText(report.inferredEraKo, 60, "미지정"),
    soundtrackCueKo: sanitizeText(report.soundtrackCueKo, 160),
    stylePaletteHexes: stylePaletteHexes.filter((hex) => HEX_COLOR_RE.test(hex.trim())).slice(0, 12).map((h) => h.trim().toUpperCase()),
    characters: report.characters.slice(0, 40).map((c) => ({
      nameKo: sanitizeText(c.nameKo, 40),
      speechStyleKo: c.speechStyleKo,
      dominantToneKo: sanitizeText(c.dominantToneKo, 40),
      traitTags: c.traitTags.slice(0, 8).map((t) => sanitizeText(t, 24)).filter(Boolean),
    })),
    worldRules: report.worldRules.slice(0, 40).map((r) => ({
      category: r.category,
      labelKo: sanitizeText(r.labelKo, 80),
      noteKo: sanitizeText(r.noteKo, 180),
    })),
    worldContextText: sanitizeText(worldContextText, 12000, "", false),
  };
}

/** 팀 공유용 세계관 바이블 JSON을 UTF-8 바이트 크기와 스키마 기준으로 엄격히 검증·정제한다. */
export function parseSharedWorldviewBundle(rawJson: string): SharedWorldviewBibleBundle {
  if (rawJson.length > SHARED_WORLDVIEW_MAX_BYTES || utf8ByteLength(rawJson) > SHARED_WORLDVIEW_MAX_BYTES) {
    throw new Error("세계관 공유 파일은 최대 2MB까지 가져올 수 있어요.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("올바른 JSON 형식이 아니에요.");
  }
  if (!isPlainRecord(parsed) || parsed.bundleKind !== SHARED_WORLDVIEW_KIND) {
    throw new Error("툰스튜디오 세계관 바이블 형식이 아니에요.");
  }
  const titleKo = sanitizeText(parsed.titleKo, 100);
  if (!titleKo) throw new Error("세계관 제목이 비어 있어요.");
  const characters = Array.isArray(parsed.characters)
    ? parsed.characters.slice(0, 40).flatMap((item) => {
        if (!isPlainRecord(item)) return [];
        const nameKo = sanitizeText(item.nameKo, 40);
        if (!nameKo) return [];
        const rawSpeech = typeof item.speechStyleKo === "string" && SPEECH_STYLE_SET.has(item.speechStyleKo)
          ? (item.speechStyleKo as "존댓말" | "반말" | "혼용")
          : "혼용";
        return [{
          nameKo,
          speechStyleKo: rawSpeech,
          dominantToneKo: sanitizeText(item.dominantToneKo, 40, "기본"),
          traitTags: Array.isArray(item.traitTags) ? item.traitTags.slice(0, 8).map((t) => sanitizeText(t, 24)).filter(Boolean) : [],
        }];
      })
    : [];
  const worldRules = Array.isArray(parsed.worldRules)
    ? parsed.worldRules.slice(0, 40).flatMap((item) => {
        if (!isPlainRecord(item)) return [];
        const labelKo = sanitizeText(item.labelKo, 80);
        if (!labelKo) return [];
        const category = typeof item.category === "string" && RULE_CATEGORY_SET.has(item.category)
          ? (item.category as "시대" | "장소" | "소품" | "복선")
          : "복선";
        return [{ category, labelKo, noteKo: sanitizeText(item.noteKo, 180) }];
      })
    : [];
  const importedPalette = Array.isArray(parsed.stylePaletteHexes)
    ? parsed.stylePaletteHexes.filter((h): h is string => typeof h === "string" && HEX_COLOR_RE.test(h.trim())).slice(0, 12).map((h) => h.trim().toUpperCase())
    : [];
  const rebuiltContext = sanitizeText(parsed.worldContextText, 12000, "", false) || [
    ...characters.map((c) => `${c.nameKo}: ${c.dominantToneKo} (${c.speechStyleKo})`),
    ...worldRules.map((r) => `${r.category}: ${r.labelKo} - ${r.noteKo}`),
  ].join("\n");
  return {
    bundleKind: SHARED_WORLDVIEW_KIND,
    exportedAtIso: normalizeIsoTimestamp(parsed.exportedAtIso, new Date().toISOString()),
    titleKo,
    inferredEraKo: sanitizeText(parsed.inferredEraKo, 60, "미지정"),
    soundtrackCueKo: sanitizeText(parsed.soundtrackCueKo, 160),
    stylePaletteHexes: importedPalette,
    characters,
    worldRules,
    worldContextText: rebuiltContext,
  };
}
