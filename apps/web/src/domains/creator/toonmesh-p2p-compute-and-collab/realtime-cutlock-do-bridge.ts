/**
 * Cloudflare Durable Objects(`realtime.toonstudio.cloud`) 실시간 컷-락(Cut-Lock) 협업실 브리지.
 *
 * - Wave 164(`wasm64-wave164-cut-lock-lease-and-episode-burndown-orchestrator`)의
 *   상호 배제 리스·단조 펜싱 토큰·만료 회수·순서 무관 패치 병합·번다운 분석을
 *   Durable Objects JSON 프로토콜 봉투로 직결한다.
 * - 손상된 JSON, 16 KiB 초과 프레임, 바이너리/래스터 필드 혼입, 타 룸 메시지,
 *   구버전 펜싱 토큰 좀비 패치를 모두 Fail-Closed로 차단한다.
 */

import {
  STUDIO_PRODUCTION_STAGES,
  acquireCutStageLease,
  computeEpisodeBurndownReport,
  createCutLockLeaseState,
  createSampleStudioBurndownScenario,
  makeCutStageSlotKey,
  mergeCutStagePatches,
  reclaimExpiredLeases,
  releaseCutStageLease,
  renewCutStageLease,
  type CutLockLeaseState,
  type CutStageLeaseRecord,
  type CutStagePatch,
  type EpisodeBurndownReport,
  type EpisodeCutStageWorkItem,
  type MergedCutStageSlotState,
  type StudioProductionStage,
} from "../wasm64-wave164-cut-lock-lease-and-episode-burndown-orchestrator";

import { canonicalizeToonMeshJson, sha256ToonMeshHex } from "./toonmesh-canary-and-credit-ledger";
import {
  REALTIME_CUTLOCK_HOST,
  REALTIME_CUTLOCK_MAX_FRAME_BYTES,
  REALTIME_CUTLOCK_PROTOCOL_VERSION,
  type CreateCutLockDoRoomOptions,
  type CutLockDoBroadcastEnvelope,
  type CutLockDoDecodeResult,
  type CutLockDoEnvelope,
  type CutLockDoErrorCode,
  type CutLockDoMessageKind,
  type CutLockDoProcessResult,
  type CutLockDoRoomState,
} from "./toonmesh-types";

const FORBIDDEN_MEDIA_KEYS: readonly string[] = [
  "pixelBytes", "imageBase64", "audioBase64", "videoBase64", "binaryPayload", "rasterBuffer",
];
const VALID_PATCH_OP_KINDS: readonly string[] = [
  "stroke-batch", "flat-fill", "cel-shading", "background-render", "balloon-typeset", "qa-signoff",
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}
function isPosNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}
function isNonNegNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}
function isValidStage(v: unknown): v is StudioProductionStage {
  if (typeof v !== "string") return false;
  for (let i = 0; i < STUDIO_PRODUCTION_STAGES.length; i += 1) {
    if (STUDIO_PRODUCTION_STAGES[i] === v) return true;
  }
  return false;
}
function isValidPatchOpKind(v: unknown): boolean {
  if (typeof v !== "string") return false;
  for (let i = 0; i < VALID_PATCH_OP_KINDS.length; i += 1) {
    if (VALID_PATCH_OP_KINDS[i] === v) return true;
  }
  return false;
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
}

function containsForbiddenMediaField(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (containsForbiddenMediaField(value[i], depth + 1)) return true;
    }
    return false;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    for (let j = 0; j < FORBIDDEN_MEDIA_KEYS.length; j += 1) {
      if (k === FORBIDDEN_MEDIA_KEYS[j]) return true;
    }
    if (containsForbiddenMediaField(obj[k], depth + 1)) return true;
  }
  return false;
}

export function makeCutLockDoRoomKey(workId: string, roomId: string): string {
  return `work:${workId}:room:${roomId}`;
}

export function buildRealtimeCutLockWebSocketUrl(workId: string, roomId: string): string {
  return `wss://${REALTIME_CUTLOCK_HOST}/v1/rooms/${encodeURIComponent(workId)}/${encodeURIComponent(roomId)}`;
}

function computeRoomStateHash(
  roomKey: string,
  leaseState: CutLockLeaseState,
  mergedSlots: Readonly<Record<string, MergedCutStageSlotState>>,
): string {
  return sha256ToonMeshHex(
    `cutlock-do-state/v1|${canonicalizeToonMeshJson({
      roomKey,
      nextFencingToken: leaseState.nextFencingToken,
      activeLeases: leaseState.activeLeases,
      highestGrantedTokenBySlot: leaseState.highestGrantedTokenBySlot,
      mergedSlots,
    })}`,
  );
}

function buildBurndown(room: CutLockDoRoomState, nowMs: number): EpisodeBurndownReport {
  return computeEpisodeBurndownReport({
    episodeId: room.leaseState.episodeId,
    episodeTitleKo: room.episodeTitleKo,
    totalWindowHours: room.totalWindowHours,
    elapsedHours: room.elapsedHours,
    deadlineRemainingHours: room.deadlineRemainingHours,
    workdayHours: room.workdayHours,
    assistants: room.assistants,
    workItems: room.workItems,
    leaseState: room.leaseState,
    nowMs,
  });
}

function buildBroadcastEnvelope(
  room: CutLockDoRoomState,
  sourceKind: CutLockDoMessageKind,
  emittedAtMs: number,
  burndown: EpisodeBurndownReport,
  mergeStateSha256Hex: string | null,
): CutLockDoBroadcastEnvelope {
  const keys = Object.keys(room.leaseState.activeLeases).sort();
  const activeLeases = keys.map((k) => {
    const rec: CutStageLeaseRecord = room.leaseState.activeLeases[k];
    return {
      cutId: rec.cutId,
      stage: rec.stage,
      holderId: rec.holderId,
      fencingToken: rec.fencingToken,
      expiresAtMs: rec.expiresAtMs,
    };
  });
  return {
    protocol: REALTIME_CUTLOCK_PROTOCOL_VERSION,
    host: REALTIME_CUTLOCK_HOST,
    roomKey: room.roomKey,
    episodeId: room.leaseState.episodeId,
    broadcastSeq: room.lastBroadcastSeq,
    sourceKind,
    emittedAtMs,
    activeLeaseCount: activeLeases.length,
    activeLeases,
    mergedSlotCount: Object.keys(room.mergedSlots).length,
    mergeStateSha256Hex,
    roomStateSha256Hex: room.stateSha256Hex,
    burndownSummary: {
      completionRatio: burndown.completionRatio,
      remainingEffortHours: burndown.remainingEffortHours,
      projectedFinishHours: burndown.projectedFinishHours,
      riskTier: burndown.riskTier,
      bottleneckStages: burndown.bottleneckStages,
    },
  };
}

/** Cloudflare Durable Objects 컷-락 협업실 상태를 초기화한다. */
export function createCutLockDoRoomState(options: CreateCutLockDoRoomOptions): CutLockDoRoomState {
  const leaseState = createCutLockLeaseState({
    episodeId: options.episodeId,
    assistants: options.assistants,
    defaultLeaseTtlMs: options.defaultLeaseTtlMs,
    enforceSkillMatch: options.enforceSkillMatch,
  });
  const roomKey = makeCutLockDoRoomKey(options.workId, options.roomId);
  const mergedSlots: Readonly<Record<string, MergedCutStageSlotState>> = {};
  return {
    workId: options.workId,
    roomId: options.roomId,
    roomKey,
    endpointUrl: buildRealtimeCutLockWebSocketUrl(options.workId, options.roomId),
    episodeTitleKo: options.episodeTitleKo,
    totalWindowHours: options.totalWindowHours,
    elapsedHours: options.elapsedHours,
    deadlineRemainingHours: options.deadlineRemainingHours,
    workdayHours: options.workdayHours ?? 8,
    assistants: [...options.assistants],
    workItems: options.workItems.map((item) => ({ ...item })),
    leaseState,
    mergedSlots,
    lastBroadcastSeq: 0,
    stateSha256Hex: computeRoomStateHash(roomKey, leaseState, mergedSlots),
  };
}

/** UI 및 통합 테스트용 Wave 164 기반 샘플 Durable Objects 컷-락 협업실 상태를 생성한다. */
export function createSampleCutLockDoRoomState(nowMs?: number): CutLockDoRoomState {
  const scenario = createSampleStudioBurndownScenario(nowMs !== undefined ? { nowMs } : undefined);
  let room = createCutLockDoRoomState({
    workId: "work-rain-042",
    roomId: "studio-ep-042",
    episodeId: scenario.episodeId,
    episodeTitleKo: scenario.episodeTitleKo,
    totalWindowHours: scenario.totalWindowHours,
    elapsedHours: scenario.elapsedHours,
    deadlineRemainingHours: scenario.deadlineRemainingHours,
    workdayHours: scenario.workdayHours,
    defaultLeaseTtlMs: scenario.defaultLeaseTtlMs,
    assistants: scenario.assistants,
    workItems: scenario.workItems,
  });
  let leaseState = room.leaseState;
  for (let i = 0; i < scenario.initialLeaseRequests.length; i += 1) {
    leaseState = acquireCutStageLease(leaseState, scenario.initialLeaseRequests[i]).state;
  }
  room = { ...room, leaseState, stateSha256Hex: computeRoomStateHash(room.roomKey, leaseState, room.mergedSlots) };
  return room;
}

/** Cut-Lock Durable Objects 메시지 봉투를 16 KiB 상한 및 프로토콜 검증 후 JSON 직렬화한다. */
export function encodeCutLockDoEnvelope(envelope: CutLockDoEnvelope): string {
  if (envelope.protocol !== REALTIME_CUTLOCK_PROTOCOL_VERSION || envelope.host !== REALTIME_CUTLOCK_HOST) {
    throw new Error("유효하지 않은 Cut-Lock Durable Objects 프로토콜 헤더입니다.");
  }
  if (envelope.roomKey !== makeCutLockDoRoomKey(envelope.workId, envelope.roomId)) {
    throw new Error("roomKey가 workId/roomId 조합과 일치하지 않습니다.");
  }
  if (containsForbiddenMediaField(envelope)) {
    throw new Error("Durable Objects 제어 프레임에 바이너리·래스터 필드를 실을 수 없습니다.");
  }
  const encoded = canonicalizeToonMeshJson(envelope);
  if (utf8ByteLength(encoded) > REALTIME_CUTLOCK_MAX_FRAME_BYTES) {
    throw new Error(`Cut-Lock DO 프레임 크기(${REALTIME_CUTLOCK_MAX_FRAME_BYTES}B) 상한을 초과했습니다.`);
  }
  return encoded;
}

function isValidCutStagePatch(v: unknown): v is CutStagePatch {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.patchId) &&
    isNonEmptyString(v.cutId) &&
    isValidStage(v.stage) &&
    isNonEmptyString(v.authorId) &&
    isPosNum(v.fencingToken) &&
    Math.floor(v.fencingToken) === v.fencingToken &&
    isNonNegNum(v.baseRevision) &&
    isNonNegNum(v.submittedAtMs) &&
    isValidPatchOpKind(v.opKind) &&
    isNonEmptyString(v.layerPath) &&
    isNonEmptyString(v.payloadDigestHex) &&
    isNonNegNum(v.progressDeltaHours) &&
    typeof v.summaryKo === "string"
  );
}

/** Durable Objects JSON 프레임을 Fail-Closed로 파싱·검증한다. */
export function decodeCutLockDoEnvelope(raw: string): CutLockDoDecodeResult {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { ok: false, errorCode: "malformed-json", reasonKo: "빈 프레임이거나 문자열이 아닙니다." };
  }
  if (utf8ByteLength(raw) > REALTIME_CUTLOCK_MAX_FRAME_BYTES) {
    return {
      ok: false,
      errorCode: "frame-too-large",
      reasonKo: `프레임 크기가 허용 상한(${REALTIME_CUTLOCK_MAX_FRAME_BYTES}바이트)을 초과했습니다.`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, errorCode: "malformed-json", reasonKo: "JSON 파싱에 실패해 프레임을 차단했습니다." };
  }
  if (!isRecord(parsed)) {
    return { ok: false, errorCode: "invalid-envelope", reasonKo: "루트 프레임이 JSON 객체가 아닙니다." };
  }
  if (containsForbiddenMediaField(parsed)) {
    return {
      ok: false,
      errorCode: "binary-media-forbidden",
      reasonKo: "Durable Objects 제어 채널에 이미지·래스터 바이너리 필드가 감지되어 차단했습니다.",
    };
  }
  if (parsed.protocol !== REALTIME_CUTLOCK_PROTOCOL_VERSION || parsed.host !== REALTIME_CUTLOCK_HOST) {
    return {
      ok: false,
      errorCode: "invalid-protocol",
      reasonKo: `허용되지 않은 프로토콜 또는 호스트(${String(parsed.host ?? "")})입니다.`,
    };
  }
  if (
    !isNonEmptyString(parsed.workId) ||
    !isNonEmptyString(parsed.roomId) ||
    !isNonEmptyString(parsed.roomKey) ||
    parsed.roomKey !== makeCutLockDoRoomKey(parsed.workId, parsed.roomId) ||
    !isNonEmptyString(parsed.episodeId) ||
    !isNonEmptyString(parsed.senderId) ||
    !isPosNum(parsed.seq) ||
    !isNonNegNum(parsed.sentAtMs) ||
    !isRecord(parsed.payload)
  ) {
    return { ok: false, errorCode: "invalid-envelope", reasonKo: "봉투 필수 헤더 또는 roomKey 바인딩이 누락·손상되었습니다." };
  }

  const header = {
    protocol: REALTIME_CUTLOCK_PROTOCOL_VERSION,
    host: REALTIME_CUTLOCK_HOST,
    workId: parsed.workId,
    roomId: parsed.roomId,
    roomKey: parsed.roomKey,
    episodeId: parsed.episodeId,
    senderId: parsed.senderId,
    seq: parsed.seq,
    sentAtMs: parsed.sentAtMs,
  };
  const { kind, payload } = parsed;

  if (kind === "acquire-lease") {
    if (!isNonEmptyString(payload.cutId) || !isValidStage(payload.stage) || !isNonEmptyString(payload.assistantId) || !isNonNegNum(payload.nowMs)) {
      return { ok: false, errorCode: "invalid-payload", reasonKo: "acquire-lease 페이로드가 유효하지 않습니다." };
    }
    const leaseDurationMs = isPosNum(payload.leaseDurationMs) ? payload.leaseDurationMs : undefined;
    return {
      ok: true,
      envelope: {
        ...header,
        kind: "acquire-lease",
        payload: { cutId: payload.cutId, stage: payload.stage, assistantId: payload.assistantId, nowMs: payload.nowMs, ...(leaseDurationMs !== undefined ? { leaseDurationMs } : {}) },
      },
    };
  }
  if (kind === "renew-lease" || kind === "release-lease") {
    if (!isNonEmptyString(payload.cutId) || !isValidStage(payload.stage) || !isNonEmptyString(payload.assistantId) || !isPosNum(payload.fencingToken) || !isNonNegNum(payload.nowMs)) {
      return { ok: false, errorCode: "invalid-payload", reasonKo: `${kind} 페이로드에 유효한 펜싱 토큰이 없습니다.` };
    }
    if (kind === "renew-lease") {
      const extendDurationMs = isPosNum(payload.extendDurationMs) ? payload.extendDurationMs : undefined;
      return {
        ok: true,
        envelope: {
          ...header,
          kind: "renew-lease",
          payload: { cutId: payload.cutId, stage: payload.stage, assistantId: payload.assistantId, fencingToken: payload.fencingToken, nowMs: payload.nowMs, ...(extendDurationMs !== undefined ? { extendDurationMs } : {}) },
        },
      };
    }
    return {
      ok: true,
      envelope: {
        ...header,
        kind: "release-lease",
        payload: { cutId: payload.cutId, stage: payload.stage, assistantId: payload.assistantId, fencingToken: payload.fencingToken, nowMs: payload.nowMs },
      },
    };
  }
  if (kind === "reclaim-expired" || kind === "sync-snapshot") {
    if (!isNonNegNum(payload.nowMs)) {
      return { ok: false, errorCode: "invalid-payload", reasonKo: `${kind} 페이로드의 시각(nowMs)이 올바르지 않습니다.` };
    }
    return { ok: true, envelope: { ...header, kind, payload: { nowMs: payload.nowMs } } };
  }
  if (kind === "merge-patches") {
    if (!isNonNegNum(payload.nowMs) || !Array.isArray(payload.patches)) {
      return { ok: false, errorCode: "invalid-payload", reasonKo: "merge-patches 페이로드 형식이 잘못되었습니다." };
    }
    const validatedPatches: CutStagePatch[] = [];
    for (let i = 0; i < payload.patches.length; i += 1) {
      const candidate = payload.patches[i];
      if (!isValidCutStagePatch(candidate)) {
        return { ok: false, errorCode: "invalid-payload", reasonKo: `merge-patches[${i}] 패치 스키마가 유효하지 않습니다.` };
      }
      validatedPatches.push(candidate);
    }
    return { ok: true, envelope: { ...header, kind: "merge-patches", payload: { nowMs: payload.nowMs, patches: validatedPatches } } };
  }
  return { ok: false, errorCode: "invalid-payload", reasonKo: `지원하지 않는 메시지 종류(${String(kind)})입니다.` };
}

function applySlotProgressDeltas(
  workItems: readonly EpisodeCutStageWorkItem[],
  previousMergedSlots: Readonly<Record<string, MergedCutStageSlotState>>,
  nextMergedSlots: Readonly<Record<string, MergedCutStageSlotState>>,
): readonly EpisodeCutStageWorkItem[] {
  return workItems.map((item) => {
    const slotKey = makeCutStageSlotKey(item.cutId, item.stage);
    const nextSlot = Object.prototype.hasOwnProperty.call(nextMergedSlots, slotKey) ? nextMergedSlots[slotKey] : null;
    if (nextSlot === null) return { ...item };
    const prevAccum = Object.prototype.hasOwnProperty.call(previousMergedSlots, slotKey)
      ? previousMergedSlots[slotKey].accumulatedProgressHours
      : 0;
    const incremental = Math.max(0, nextSlot.accumulatedProgressHours - prevAccum);
    if (incremental <= 0) return { ...item };
    const nextCompleted = Math.min(Math.max(0, item.estimatedHours), Math.max(0, item.completedHours) + incremental);
    return { ...item, completedHours: Math.round(nextCompleted * 100) / 100 };
  });
}

function finalizeLeaseAction(
  roomState: CutLockDoRoomState,
  nextLeaseState: CutLockLeaseState,
  kind: CutLockDoMessageKind,
  nowMs: number,
  ok: boolean,
  errorCode: CutLockDoErrorCode,
  reasonKo: string,
  extra: Pick<CutLockDoProcessResult, "acquireResult" | "renewResult" | "releaseResult" | "reclaimResult">,
): CutLockDoProcessResult {
  const nextRoom: CutLockDoRoomState = {
    ...roomState,
    leaseState: nextLeaseState,
    lastBroadcastSeq: ok ? roomState.lastBroadcastSeq + 1 : roomState.lastBroadcastSeq,
    stateSha256Hex: computeRoomStateHash(roomState.roomKey, nextLeaseState, roomState.mergedSlots),
  };
  const burndownReport = buildBurndown(nextRoom, nowMs);
  return {
    ok,
    errorCode,
    reasonKo,
    roomState: nextRoom,
    broadcastEnvelope: ok ? buildBroadcastEnvelope(nextRoom, kind, nowMs, burndownReport, null) : null,
    burndownReport,
    ...extra,
  };
}

/**
 * 수신된 Durable Objects 컷-락 봉투를 Wave 164 상태 머신으로 처리하고,
 * 브로드캐스트 봉투와 최신 회차 번다운 리포트를 반환한다.
 */
export function processCutLockRoomEnvelope(
  roomState: CutLockDoRoomState,
  rawOrEnvelope: string | CutLockDoEnvelope,
): CutLockDoProcessResult {
  const decoded: CutLockDoDecodeResult =
    typeof rawOrEnvelope === "string"
      ? decodeCutLockDoEnvelope(rawOrEnvelope)
      : decodeCutLockDoEnvelope(canonicalizeToonMeshJson(rawOrEnvelope));

  if (!decoded.ok) {
    return {
      ok: false,
      errorCode: decoded.errorCode,
      reasonKo: decoded.reasonKo,
      roomState,
      broadcastEnvelope: null,
      burndownReport: buildBurndown(roomState, Date.now()),
    };
  }

  const envelope = decoded.envelope;
  if (envelope.roomKey !== roomState.roomKey || envelope.episodeId !== roomState.leaseState.episodeId) {
    return {
      ok: false,
      errorCode: "room-mismatch",
      reasonKo: `수신 룸(${envelope.roomKey})이 현재 협업실(${roomState.roomKey})과 일치하지 않아 차단했습니다.`,
      roomState,
      broadcastEnvelope: null,
      burndownReport: buildBurndown(roomState, envelope.sentAtMs),
    };
  }

  if (envelope.kind === "acquire-lease") {
    const res = acquireCutStageLease(roomState.leaseState, envelope.payload);
    return finalizeLeaseAction(
      roomState, res.state, envelope.kind, envelope.payload.nowMs, res.ok,
      res.ok ? "none" : "lease-rejected",
      res.ok ? `${envelope.payload.cutId} 컷 리스 발급 완료(펜싱 토큰 T${res.lease?.fencingToken ?? 0}).` : `컷-락 발급 거부(${res.reason ?? "unknown"}).`,
      { acquireResult: res },
    );
  }
  if (envelope.kind === "renew-lease") {
    const res = renewCutStageLease(roomState.leaseState, envelope.payload);
    return finalizeLeaseAction(
      roomState, res.state, envelope.kind, envelope.payload.nowMs, res.ok,
      res.ok ? "none" : res.reason === "stale-fencing-token" ? "stale-fencing-token" : "lease-rejected",
      res.ok ? `${envelope.payload.cutId} 리스 만료 시각을 연장했습니다(T${envelope.payload.fencingToken}).` : `리스 연장 거부(${res.reason ?? "unknown"}).`,
      { renewResult: res },
    );
  }
  if (envelope.kind === "release-lease") {
    const res = releaseCutStageLease(roomState.leaseState, envelope.payload);
    return finalizeLeaseAction(
      roomState, res.state, envelope.kind, envelope.payload.nowMs, res.ok,
      res.ok ? "none" : res.reason === "stale-fencing-token" ? "stale-fencing-token" : "lease-rejected",
      res.ok ? `${envelope.payload.cutId} 리스를 반납해 다른 어시스턴트가 이어받을 수 있게 했습니다.` : `리스 반납 거부(${res.reason ?? "unknown"}).`,
      { releaseResult: res },
    );
  }
  if (envelope.kind === "reclaim-expired") {
    const res = reclaimExpiredLeases(roomState.leaseState, envelope.payload.nowMs);
    return finalizeLeaseAction(
      roomState, res.state, envelope.kind, envelope.payload.nowMs, true, "none",
      res.reclaimedCount > 0 ? `만료된 컷-락 리스 ${res.reclaimedCount}건을 자동 회수했습니다.` : "만료된 컷-락 리스가 없습니다.",
      { reclaimResult: res },
    );
  }
  if (envelope.kind === "merge-patches") {
    const mergeResult = mergeCutStagePatches(roomState.leaseState, envelope.payload.patches, {
      nowMs: envelope.payload.nowMs,
      initialMergedSlots: roomState.mergedSlots,
    });
    const updatedWorkItems = applySlotProgressDeltas(roomState.workItems, roomState.mergedSlots, mergeResult.mergedSlots);
    const hasApplied = mergeResult.mergedCleanCount > 0;
    const nextRoom: CutLockDoRoomState = {
      ...roomState,
      workItems: updatedWorkItems,
      mergedSlots: mergeResult.mergedSlots,
      lastBroadcastSeq: hasApplied ? roomState.lastBroadcastSeq + 1 : roomState.lastBroadcastSeq,
      stateSha256Hex: computeRoomStateHash(roomState.roomKey, roomState.leaseState, mergeResult.mergedSlots),
    };
    const burndownReport = buildBurndown(nextRoom, envelope.payload.nowMs);
    const allClean = mergeResult.rejectedCount === 0;
    const errorCode: CutLockDoErrorCode = allClean
      ? "none"
      : mergeResult.staleTokenRejectionCount > 0
        ? "stale-fencing-token"
        : "patch-rejected";
    return {
      ok: allClean,
      errorCode,
      reasonKo: allClean
        ? `패치 ${mergeResult.mergedCleanCount}건을 충돌 없이 병합했습니다.`
        : mergeResult.staleTokenRejectionCount > 0
          ? `구버전 펜싱 토큰 좀비 패치 ${mergeResult.staleTokenRejectionCount}건을 차단했습니다(정상 병합 ${mergeResult.mergedCleanCount}건).`
          : `유효하지 않은 리스 패치 ${mergeResult.rejectedCount}건을 거부했습니다.`,
      roomState: nextRoom,
      broadcastEnvelope: hasApplied
        ? buildBroadcastEnvelope(nextRoom, envelope.kind, envelope.payload.nowMs, burndownReport, mergeResult.mergeStateSha256Hex)
        : null,
      burndownReport,
      mergeResult,
    };
  }

  return finalizeLeaseAction(
    roomState, roomState.leaseState, "sync-snapshot", envelope.payload.nowMs, true, "none",
    "현재 협업실 컷-락 상태와 번다운 요약을 동기화했습니다.",
    {},
  );
}
