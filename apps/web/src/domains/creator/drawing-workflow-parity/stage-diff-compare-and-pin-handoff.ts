/**
 * 제작 단계 나란히 비교(Stage Diff Compare) & 가상 스튜디오 회의록 → 캔버스 핀 → 어시스턴트 티켓 핸드오프.
 *
 * 러프 콘티·선화·밑색·최종 렌더 단계 간 동기화 뷰포트와 불변 스냅샷 지문 비교,
 * 그리고 회의록의 멱등적 핀 티켓 변환 계약을 제공한다.
 */

export type ProductionStage =
  | "rough_storyboard"
  | "line_art"
  | "flat_color"
  | "final_render";

export type CompareViewMode = "side_by_side" | "split_curtain" | "onion_overlay";

export type AssistantAssigneeRole =
  | "line_assistant"
  | "color_assistant"
  | "bg3d_assistant"
  | "lettering_assistant"
  | "director";

export interface StageSnapshotRecord {
  readonly stage: ProductionStage;
  readonly revision: number;
  readonly contentHash: string;
  readonly layerHashes: Readonly<Record<string, string>>;
  readonly updatedAtIso: string;
  readonly authorName: string;
}

export interface CompareViewportState {
  readonly zoom: number;
  readonly panX: number;
  readonly panY: number;
  readonly splitCurtainRatio: number;
}

export interface StageFingerprintDiff {
  readonly leftHash: string;
  readonly rightHash: string;
  readonly identical: boolean;
  readonly addedLayers: readonly string[];
  readonly removedLayers: readonly string[];
  readonly changedLayers: readonly string[];
  readonly unchangedLayers: readonly string[];
  readonly diffDigest: string;
}

export interface StageCompareSession {
  readonly sessionId: string;
  readonly cutId: string;
  readonly left: StageSnapshotRecord;
  readonly right: StageSnapshotRecord;
  readonly viewMode: CompareViewMode;
  readonly syncLocked: boolean;
  readonly leftViewport: CompareViewportState;
  readonly rightViewport: CompareViewportState;
  readonly fingerprintDiff: StageFingerprintDiff;
}

export interface CreateStageCompareInput {
  readonly sessionId: string;
  readonly cutId: string;
  readonly left: StageSnapshotRecord;
  readonly right: StageSnapshotRecord;
  readonly viewMode?: CompareViewMode;
  readonly syncLocked?: boolean;
  readonly initialViewport?: Partial<CompareViewportState>;
}

export interface SyncStageViewportPatch {
  readonly sourcePane?: "left" | "right";
  readonly zoom?: number;
  readonly panX?: number;
  readonly panY?: number;
  readonly splitCurtainRatio?: number;
  readonly viewMode?: CompareViewMode;
  readonly syncLocked?: boolean;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 16;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function freezeSnapshot(record: StageSnapshotRecord): StageSnapshotRecord {
  if (!record.contentHash.trim()) {
    throw new Error(`Stage ${record.stage} snapshot contentHash must not be empty`);
  }
  if (!Number.isInteger(record.revision) || record.revision < 0) {
    throw new RangeError(`Stage ${record.stage} revision must be a non-negative integer`);
  }
  const clonedLayers: Record<string, string> = {};
  for (const key of Object.keys(record.layerHashes).sort()) {
    clonedLayers[key] = record.layerHashes[key]!;
  }
  return Object.freeze({
    stage: record.stage,
    revision: record.revision,
    contentHash: record.contentHash.trim(),
    layerHashes: Object.freeze(clonedLayers),
    updatedAtIso: record.updatedAtIso,
    authorName: record.authorName,
  });
}

function computeFingerprintDiff(
  left: StageSnapshotRecord,
  right: StageSnapshotRecord,
): StageFingerprintDiff {
  const leftKeys = new Set(Object.keys(left.layerHashes));
  const rightKeys = new Set(Object.keys(right.layerHashes));
  const allKeys = [...new Set([...leftKeys, ...rightKeys])].sort();

  const addedLayers: string[] = [];
  const removedLayers: string[] = [];
  const changedLayers: string[] = [];
  const unchangedLayers: string[] = [];

  for (const key of allKeys) {
    const inLeft = leftKeys.has(key);
    const inRight = rightKeys.has(key);
    if (!inLeft && inRight) {
      addedLayers.push(key);
    } else if (inLeft && !inRight) {
      removedLayers.push(key);
    } else if (left.layerHashes[key] !== right.layerHashes[key]) {
      changedLayers.push(key);
    } else {
      unchangedLayers.push(key);
    }
  }

  const identical =
    left.contentHash === right.contentHash &&
    addedLayers.length === 0 &&
    removedLayers.length === 0 &&
    changedLayers.length === 0;

  const digestSource = [
    left.stage,
    left.contentHash,
    right.stage,
    right.contentHash,
    `+${addedLayers.join(",")}`,
    `-${removedLayers.join(",")}`,
    `~${changedLayers.join(",")}`,
  ].join("|");

  return Object.freeze({
    leftHash: left.contentHash,
    rightHash: right.contentHash,
    identical,
    addedLayers: Object.freeze(addedLayers),
    removedLayers: Object.freeze(removedLayers),
    changedLayers: Object.freeze(changedLayers),
    unchangedLayers: Object.freeze(unchangedLayers),
    diffDigest: `diff_${fnv1aHex(digestSource)}`,
  });
}

function normalizeViewport(input?: Partial<CompareViewportState>): CompareViewportState {
  const zoom = clamp(input?.zoom ?? 1, MIN_ZOOM, MAX_ZOOM);
  const panX = Number.isFinite(input?.panX) ? round4(input!.panX!) : 0;
  const panY = Number.isFinite(input?.panY) ? round4(input!.panY!) : 0;
  const splitCurtainRatio = clamp(input?.splitCurtainRatio ?? 0.5, 0, 1);
  return Object.freeze({
    zoom: round4(zoom),
    panX,
    panY,
    splitCurtainRatio: round4(splitCurtainRatio),
  });
}

/**
 * 두 제작 단계의 불변 스냅샷을 나란히 비교하는 세션을 생성한다.
 */
export function createStageCompareSession(
  input: CreateStageCompareInput,
): StageCompareSession {
  if (!input.sessionId.trim() || !input.cutId.trim()) {
    throw new Error("sessionId and cutId must not be empty");
  }
  const left = freezeSnapshot(input.left);
  const right = freezeSnapshot(input.right);
  const initial = normalizeViewport(input.initialViewport);
  const fingerprintDiff = computeFingerprintDiff(left, right);

  return Object.freeze({
    sessionId: input.sessionId.trim(),
    cutId: input.cutId.trim(),
    left,
    right,
    viewMode: input.viewMode ?? "split_curtain",
    syncLocked: input.syncLocked ?? true,
    leftViewport: initial,
    rightViewport: initial,
    fingerprintDiff,
  });
}

/**
 * 비교 뷰포트(줌·팬·스플릿 커튼 비율 0..1)를 불변으로 동기화 갱신한다.
 */
export function syncStageCompareViewport(
  session: StageCompareSession,
  patch: SyncStageViewportPatch,
): StageCompareSession {
  const nextSyncLocked = patch.syncLocked ?? session.syncLocked;
  const nextViewMode = patch.viewMode ?? session.viewMode;
  const source = patch.sourcePane ?? "left";
  const base = source === "right" ? session.rightViewport : session.leftViewport;

  const updatedPane = normalizeViewport({
    zoom: patch.zoom ?? base.zoom,
    panX: patch.panX ?? base.panX,
    panY: patch.panY ?? base.panY,
    splitCurtainRatio: patch.splitCurtainRatio ?? base.splitCurtainRatio,
  });

  const nextLeft =
    nextSyncLocked || source === "left"
      ? updatedPane
      : normalizeViewport({
          ...session.leftViewport,
          splitCurtainRatio: updatedPane.splitCurtainRatio,
        });

  const nextRight =
    nextSyncLocked || source === "right"
      ? updatedPane
      : normalizeViewport({
          ...session.rightViewport,
          splitCurtainRatio: updatedPane.splitCurtainRatio,
        });

  return Object.freeze({
    ...session,
    viewMode: nextViewMode,
    syncLocked: nextSyncLocked,
    leftViewport: nextLeft,
    rightViewport: nextRight,
  });
}

export interface MeetingNoteHandoffInput {
  readonly meetingId: string;
  readonly episodeId: string;
  readonly cutId: string;
  readonly transcriptText: string;
  readonly defaultStage?: ProductionStage;
  readonly defaultAssigneeRole?: AssistantAssigneeRole;
  readonly defaultPinCoords?: { readonly x: number; readonly y: number };
  readonly existingIdempotencyKeys?: readonly string[];
}

export interface BoundCanvasPinComment {
  readonly pinId: string;
  readonly cutId: string;
  readonly x: number;
  readonly y: number;
  readonly stage: ProductionStage;
  readonly comment: string;
}

export interface AssistantHandoffTicket {
  readonly ticketId: string;
  readonly idempotencyKey: string;
  readonly sourceMeetingId: string;
  readonly episodeId: string;
  readonly cutId: string;
  readonly stage: ProductionStage;
  readonly assigneeRole: AssistantAssigneeRole;
  readonly priority: "high" | "normal";
  readonly status: "open";
  readonly summary: string;
  readonly canvasPin: BoundCanvasPinComment;
}

export interface MeetingNoteHandoffResult {
  readonly ok: boolean;
  readonly errorCode?: "EMPTY_MEETING_NOTE" | "INVALID_IDENTIFIER";
  readonly tickets: readonly AssistantHandoffTicket[];
  readonly skippedDuplicateKeys: readonly string[];
}

const COORD_PAIR_RE = /\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/u;
const LEADING_BULLET_RE = /^\s*(?:[-*•·]|\d+[.)])\s*/u;

function inferStage(line: string, fallback: ProductionStage): ProductionStage {
  if (/콘티|러프|구도|스토리보드/u.test(line)) return "rough_storyboard";
  if (/선화|펜선|윤곽|잉크/u.test(line)) return "line_art";
  if (/밑색|채색|음영|피부톤|배색/u.test(line)) return "flat_color";
  if (/최종|렌더|식자|말풍선|후보정|마감|효과음/u.test(line)) return "final_render";
  return fallback;
}

function inferAssigneeRole(
  line: string,
  stage: ProductionStage,
  fallback: AssistantAssigneeRole,
): AssistantAssigneeRole {
  if (/식자|말풍선|대사|효과음|폰트/u.test(line)) return "lettering_assistant";
  if (/배경|3D|조명|투시|소품/u.test(line)) return "bg3d_assistant";
  if (/채색|밑색|음영|명암|색보정/u.test(line)) return "color_assistant";
  if (/선화|펜선|정리|클린업/u.test(line)) return "line_assistant";
  if (stage === "line_art") return "line_assistant";
  if (stage === "flat_color") return "color_assistant";
  return fallback;
}

function inferPriority(line: string): "high" | "normal" {
  return /긴급|필수|마감\s*전|오류|누락|즉시|반드시/u.test(line) ? "high" : "normal";
}

function normalizeForKey(text: string): string {
  return text.toLowerCase().replace(/\s+/gu, " ").trim();
}

/**
 * 가상 스튜디오 회의록 텍스트에서 실행 항목을 추출해
 * 정규화 좌표 `(x, y)` 캔버스 핀과 어시스턴트 티켓으로 멱등 변환한다.
 */
export function convertMeetingNoteToPinTicket(
  input: MeetingNoteHandoffInput,
): MeetingNoteHandoffResult {
  if (!input.meetingId.trim() || !input.episodeId.trim() || !input.cutId.trim()) {
    return {
      ok: false,
      errorCode: "INVALID_IDENTIFIER",
      tickets: [],
      skippedDuplicateKeys: [],
    };
  }

  const rawLines = input.transcriptText
    .split(/\r?\n/u)
    .map((line) => line.replace(LEADING_BULLET_RE, "").trim())
    .filter((line) => /[A-Za-z0-9가-힣]/u.test(line));

  if (rawLines.length === 0) {
    return {
      ok: false,
      errorCode: "EMPTY_MEETING_NOTE",
      tickets: [],
      skippedDuplicateKeys: [],
    };
  }

  const defaultStage: ProductionStage = input.defaultStage ?? "line_art";
  const defaultRole: AssistantAssigneeRole = input.defaultAssigneeRole ?? "line_assistant";
  const defaultX = clamp(input.defaultPinCoords?.x ?? 0.5, 0, 1);
  const defaultY = clamp(input.defaultPinCoords?.y ?? 0.5, 0, 1);

  const seenKeys = new Set(input.existingIdempotencyKeys ?? []);
  const tickets: AssistantHandoffTicket[] = [];
  const skippedDuplicateKeys: string[] = [];

  for (const rawLine of rawLines) {
    const coordMatch = COORD_PAIR_RE.exec(rawLine);
    const pinX = coordMatch ? round4(clamp(Number(coordMatch[1]), 0, 1)) : round4(defaultX);
    const pinY = coordMatch ? round4(clamp(Number(coordMatch[2]), 0, 1)) : round4(defaultY);
    const summary = rawLine.replace(COORD_PAIR_RE, "").replace(/\s{2,}/gu, " ").trim();
    if (!/[A-Za-z0-9가-힣]/u.test(summary)) continue;

    const stage = inferStage(summary, defaultStage);
    const assigneeRole = inferAssigneeRole(summary, stage, defaultRole);
    const priority = inferPriority(summary);

    const keySeed = [
      input.meetingId.trim(),
      input.episodeId.trim(),
      input.cutId.trim(),
      stage,
      pinX.toFixed(4),
      pinY.toFixed(4),
      normalizeForKey(summary),
    ].join("|");
    const digest = fnv1aHex(keySeed);
    const idempotencyKey = `handoff_${digest}`;

    if (seenKeys.has(idempotencyKey)) {
      skippedDuplicateKeys.push(idempotencyKey);
      continue;
    }
    seenKeys.add(idempotencyKey);

    tickets.push({
      ticketId: `tkt_${digest}`,
      idempotencyKey,
      sourceMeetingId: input.meetingId.trim(),
      episodeId: input.episodeId.trim(),
      cutId: input.cutId.trim(),
      stage,
      assigneeRole,
      priority,
      status: "open",
      summary,
      canvasPin: {
        pinId: `pin_${digest}`,
        cutId: input.cutId.trim(),
        x: pinX,
        y: pinY,
        stage,
        comment: summary,
      },
    });
  }

  if (tickets.length === 0 && skippedDuplicateKeys.length === 0) {
    return {
      ok: false,
      errorCode: "EMPTY_MEETING_NOTE",
      tickets: [],
      skippedDuplicateKeys: [],
    };
  }

  return {
    ok: true,
    tickets,
    skippedDuplicateKeys,
  };
}
