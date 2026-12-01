/**
 * Cloudflare Durable Objects(`realtime.toonstudio.cloud`) 실시간 컷-락(Cut-Lock) 협업실 브리지.
 *
 * - 서버 권위 시각(`serverNowMs`) 강제로 클라이언트 `nowMs` 시계 조작 차단
 * - `leaseDurationMs`/`extendDurationMs` TTL 상한(`MAX_CUTLOCK_LEASE_TTL_MS = 30분`) 검증·클램프
 * - 인증 발신자(`sessionAssistantId`) 결속, 발신자별 단조 증가 `seq` 재전송 차단
 * - 공개 브로드캐스트에서 `fencingToken` 완전 제거(리스 소유자 응답에만 반환)
 * - JSON 중첩 깊이 초과(`depth > 8`) 시 Fail-Closed 차단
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
  MAX_CUTLOCK_LEASE_TTL_MS,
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
  type ProcessCutLockRoomOptions,
} from "./toonmesh-types";

const FORBIDDEN_MEDIA_KEYS: readonly string[] = [
  "pixelBytes", "imageBase64", "audioBase64", "videoBase64", "binaryPayload", "rasterBuffer",
];
const VALID_PATCH_OP_KINDS: readonly string[] = [
  "stroke-batch", "flat-fill", "cel-shading", "background-render", "balloon-typeset", "qa-signoff",
];

function hasOwn(obj: Readonly<Record<string, unknown>>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}
function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}
function isPosInt(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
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

function validateOptionalTtlMs(raw: unknown): { readonly ok: true; readonly value?: number } | { readonly ok: false } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > MAX_CUTLOCK_LEASE_TTL_MS) {
    return { ok: false };
  }
  return { ok: true, value: Math.min(MAX_CUTLOCK_LEASE_TTL_MS, Math.floor(raw)) };
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { bytes += 4; i += 1; } else { bytes += 3; }
    } else bytes += 3;
  }
  return bytes;
}

/** Fail-Closed: 중첩 깊이 > 8 이거나 바이너리·래스터 필드가 감지되면 즉시 차단(`true`)한다. */
function containsForbiddenMediaField(value: unknown, depth = 0): boolean {
  if (depth > 8) return true;
  if (value === null || typeof value !== "object") return false;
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

/** 공개 브로드캐스트 봉투 생성 — `fencingToken`은 타 참가자에게 절대 노출하지 않는다. */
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
    return { cutId: rec.cutId, stage: rec.stage, holderId: rec.holderId, expiresAtMs: rec.expiresAtMs };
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
  const safeDefaultTtl =
    options.defaultLeaseTtlMs !== undefined && Number.isFinite(options.defaultLeaseTtlMs) && options.defaultLeaseTtlMs > 0
      ? Math.min(MAX_CUTLOCK_LEASE_TTL_MS, Math.floor(options.defaultLeaseTtlMs))
      : MAX_CUTLOCK_LEASE_TTL_MS;
  const leaseState = createCutLockLeaseState({
    episodeId: options.episodeId,
    assistants: options.assistants,
    defaultLeaseTtlMs: safeDefaultTtl,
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
    lastSeqBySender: {},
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
  if (!isPosInt(envelope.seq)) {
    throw new Error("seq는 1 이상의 안전한 정수여야 합니다.");
  }
  if (containsForbiddenMediaField(envelope)) {
    throw new Error("Durable Objects 제어 프레임에 바이너리·래스터 필드 또는 과도한 중첩을 실을 수 없습니다.");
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
    isPosInt(v.fencingToken) &&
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
    return { ok: false, errorCode: "frame-too-large", reasonKo: `프레임 크기가 허용 상한(${REALTIME_CUTLOCK_MAX_FRAME_BYTES}바이트)을 초과했습니다.` };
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
    return { ok: false, errorCode: "binary-media-forbidden", reasonKo: "금지된 바이너리 필드 또는 허용 중첩 깊이 초과가 감지되어 차단했습니다." };
  }
  if (parsed.protocol !== REALTIME_CUTLOCK_PROTOCOL_VERSION || parsed.host !== REALTIME_CUTLOCK_HOST) {
    return { ok: false, errorCode: "invalid-protocol", reasonKo: `허용되지 않은 프로토콜 또는 호스트(${String(parsed.host ?? "")})입니다.` };
  }
  if (
    !isNonEmptyString(parsed.workId) ||
    !isNonEmptyString(parsed.roomId) ||
    !isNonEmptyString(parsed.roomKey) ||
    parsed.roomKey !== makeCutLockDoRoomKey(parsed.workId, parsed.roomId) ||
    !isNonEmptyString(parsed.episodeId) ||
    !isNonEmptyString(parsed.senderId) ||
    !isPosInt(parsed.seq) ||
    !isNonNegNum(parsed.sentAtMs) ||
    !isRecord(parsed.payload)
  ) {
    return { ok: false, errorCode: "invalid-envelope", reasonKo: "봉투 필수 헤더, seq 또는 roomKey 바인딩이 유효하지 않습니다." };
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
    const ttl = validateOptionalTtlMs(payload.leaseDurationMs);
    if (!ttl.ok) {
      return { ok: false, errorCode: "invalid-ttl", reasonKo: `리스 TTL은 1ms~${MAX_CUTLOCK_LEASE_TTL_MS}ms 범위여야 합니다.` };
    }
    return {
      ok: true,
      envelope: {
        ...header,
        kind: "acquire-lease",
        payload: { cutId: payload.cutId, stage: payload.stage, assistantId: payload.assistantId, nowMs: payload.nowMs, ...(ttl.value !== undefined ? { leaseDurationMs: ttl.value } : {}) },
      },
    };
  }
  if (kind === "renew-lease" || kind === "release-lease") {
    if (!isNonEmptyString(payload.cutId) || !isValidStage(payload.stage) || !isNonEmptyString(payload.assistantId) || !isPosInt(payload.fencingToken) || !isNonNegNum(payload.nowMs)) {
      return { ok: false, errorCode: "invalid-payload", reasonKo: `${kind} 페이로드에 유효한 펜싱 토큰이 없습니다.` };
    }
    if (kind === "renew-lease") {
      const ttl = validateOptionalTtlMs(payload.extendDurationMs);
      if (!ttl.ok) {
        return { ok: false, errorCode: "invalid-ttl", reasonKo: `연장 TTL은 1ms~${MAX_CUTLOCK_LEASE_TTL_MS}ms 범위여야 합니다.` };
      }
      return {
        ok: true,
        envelope: {
          ...header,
          kind: "renew-lease",
          payload: { cutId: payload.cutId, stage: payload.stage, assistantId: payload.assistantId, fencingToken: payload.fencingToken, nowMs: payload.nowMs, ...(ttl.value !== undefined ? { extendDurationMs: ttl.value } : {}) },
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
    const nextSlot = hasOwn(nextMergedSlots, slotKey) ? nextMergedSlots[slotKey] : null;
    if (nextSlot === null) return { ...item };
    const prevAccum = hasOwn(previousMergedSlots, slotKey) ? previousMergedSlots[slotKey].accumulatedProgressHours : 0;
    const incremental = Math.max(0, nextSlot.accumulatedProgressHours - prevAccum);
    if (incremental <= 0) return { ...item };
    const nextCompleted = Math.min(Math.max(0, item.estimatedHours), Math.max(0, item.completedHours) + incremental);
    return { ...item, completedHours: Math.round(nextCompleted * 100) / 100 };
  });
}

function isAuthorizedSender(envelope: CutLockDoEnvelope, sessionAssistantId: string): boolean {
  if (envelope.senderId !== sessionAssistantId) return false;
  if (envelope.kind === "acquire-lease" || envelope.kind === "renew-lease" || envelope.kind === "release-lease") {
    return envelope.payload.assistantId === sessionAssistantId;
  }
  if (envelope.kind === "merge-patches") {
    for (let i = 0; i < envelope.payload.patches.length; i += 1) {
      if (envelope.payload.patches[i].authorId !== sessionAssistantId) return false;
    }
  }
  return true;
}

function finalizeLeaseAction(
  roomState: CutLockDoRoomState,
  nextLeaseState: CutLockLeaseState,
  nextSeqMap: Readonly<Record<string, number>>,
  kind: CutLockDoMessageKind,
  authoritativeNowMs: number,
  ok: boolean,
  errorCode: CutLockDoErrorCode,
  reasonKo: string,
  holderFencingToken: number | null,
  extra: Pick<CutLockDoProcessResult, "acquireResult" | "renewResult" | "releaseResult" | "reclaimResult">,
): CutLockDoProcessResult {
  const nextRoom: CutLockDoRoomState = {
    ...roomState,
    leaseState: nextLeaseState,
    lastSeqBySender: nextSeqMap,
    lastBroadcastSeq: ok ? roomState.lastBroadcastSeq + 1 : roomState.lastBroadcastSeq,
    stateSha256Hex: computeRoomStateHash(roomState.roomKey, nextLeaseState, roomState.mergedSlots),
  };
  const burndownReport = buildBurndown(nextRoom, authoritativeNowMs);
  return {
    ok,
    errorCode,
    reasonKo,
    authoritativeNowMs,
    holderFencingToken,
    roomState: nextRoom,
    broadcastEnvelope: ok ? buildBroadcastEnvelope(nextRoom, kind, authoritativeNowMs, burndownReport, null) : null,
    burndownReport,
    ...extra,
  };
}

/**
 * 수신된 Durable Objects 컷-락 봉투를 서버 권위 시각·발신자 인증·단조 seq 검증 후 Wave 164 상태 머신으로 처리한다.
 */
export function processCutLockRoomEnvelope(
  roomState: CutLockDoRoomState,
  rawOrEnvelope: string | CutLockDoEnvelope,
  options?: ProcessCutLockRoomOptions,
): CutLockDoProcessResult {
  const authoritativeNowMs =
    options?.serverNowMs !== undefined && Number.isFinite(options.serverNowMs) && options.serverNowMs >= 0
      ? Math.floor(options.serverNowMs)
      : Date.now();

  const decoded: CutLockDoDecodeResult =
    typeof rawOrEnvelope === "string"
      ? decodeCutLockDoEnvelope(rawOrEnvelope)
      : decodeCutLockDoEnvelope(canonicalizeToonMeshJson(rawOrEnvelope));

  if (!decoded.ok) {
    return {
      ok: false,
      errorCode: decoded.errorCode,
      reasonKo: decoded.reasonKo,
      authoritativeNowMs,
      holderFencingToken: null,
      roomState,
      broadcastEnvelope: null,
      burndownReport: buildBurndown(roomState, authoritativeNowMs),
    };
  }

  const envelope = decoded.envelope;
  if (envelope.roomKey !== roomState.roomKey || envelope.episodeId !== roomState.leaseState.episodeId) {
    return {
      ok: false,
      errorCode: "room-mismatch",
      reasonKo: `수신 룸(${envelope.roomKey})이 현재 협업실(${roomState.roomKey})과 일치하지 않아 차단했습니다.`,
      authoritativeNowMs,
      holderFencingToken: null,
      roomState,
      broadcastEnvelope: null,
      burndownReport: buildBurndown(roomState, authoritativeNowMs),
    };
  }

  // 인증된 발신자 신원 결속 검증 (lastSeqBySender 갱신보다 먼저 수행해 타인 seq 고갈 DoS 차단)
  if (options?.sessionAssistantId !== undefined && !isAuthorizedSender(envelope, options.sessionAssistantId)) {
    return {
      ok: false,
      errorCode: "unauthorized-sender",
      reasonKo: `인증 세션(${options.sessionAssistantId})과 요청 발신자·패치 작성자가 일치하지 않아 차단했습니다.`,
      authoritativeNowMs,
      holderFencingToken: null,
      roomState,
      broadcastEnvelope: null,
      burndownReport: buildBurndown(roomState, authoritativeNowMs),
    };
  }

  // 발신자별 단조 증가 seq 강제 (캡처 프레임 재전송 차단)
  const prevSeq = hasOwn(roomState.lastSeqBySender, envelope.senderId) ? roomState.lastSeqBySender[envelope.senderId] : 0;
  if (!isPosInt(envelope.seq) || envelope.seq <= prevSeq) {
    return {
      ok: false,
      errorCode: "replayed-sequence",
      reasonKo: `발신자(${envelope.senderId}) 시퀀스(${envelope.seq} <= ${prevSeq}) 재전송 프레임을 차단했습니다.`,
      authoritativeNowMs,
      holderFencingToken: null,
      roomState,
      broadcastEnvelope: null,
      burndownReport: buildBurndown(roomState, authoritativeNowMs),
    };
  }
  const nextSeqMap = { ...roomState.lastSeqBySender, [envelope.senderId]: envelope.seq };

  if (envelope.kind === "acquire-lease") {
    const safeTtl = envelope.payload.leaseDurationMs !== undefined
      ? Math.min(MAX_CUTLOCK_LEASE_TTL_MS, envelope.payload.leaseDurationMs)
      : undefined;
    const res = acquireCutStageLease(roomState.leaseState, {
      ...envelope.payload,
      nowMs: authoritativeNowMs,
      ...(safeTtl !== undefined ? { leaseDurationMs: safeTtl } : {}),
    });
    return finalizeLeaseAction(
      roomState, res.state, nextSeqMap, envelope.kind, authoritativeNowMs, res.ok,
      res.ok ? "none" : "lease-rejected",
      res.ok ? `${envelope.payload.cutId} 컷 리스 발급 완료.` : `컷-락 발급 거부(${res.reason ?? "unknown"}).`,
      res.ok ? (res.lease?.fencingToken ?? null) : null,
      { acquireResult: res },
    );
  }
  if (envelope.kind === "renew-lease") {
    const safeTtl = envelope.payload.extendDurationMs !== undefined
      ? Math.min(MAX_CUTLOCK_LEASE_TTL_MS, envelope.payload.extendDurationMs)
      : undefined;
    const res = renewCutStageLease(roomState.leaseState, {
      ...envelope.payload,
      nowMs: authoritativeNowMs,
      ...(safeTtl !== undefined ? { extendDurationMs: safeTtl } : {}),
    });
    return finalizeLeaseAction(
      roomState, res.state, nextSeqMap, envelope.kind, authoritativeNowMs, res.ok,
      res.ok ? "none" : res.reason === "stale-fencing-token" ? "stale-fencing-token" : "lease-rejected",
      res.ok ? `${envelope.payload.cutId} 리스 만료 시각을 연장했습니다.` : `리스 연장 거부(${res.reason ?? "unknown"}).`,
      res.ok ? (res.lease?.fencingToken ?? null) : null,
      { renewResult: res },
    );
  }
  if (envelope.kind === "release-lease") {
    const res = releaseCutStageLease(roomState.leaseState, { ...envelope.payload, nowMs: authoritativeNowMs });
    return finalizeLeaseAction(
      roomState, res.state, nextSeqMap, envelope.kind, authoritativeNowMs, res.ok,
      res.ok ? "none" : res.reason === "stale-fencing-token" ? "stale-fencing-token" : "lease-rejected",
      res.ok ? `${envelope.payload.cutId} 리스를 반납해 다른 어시스턴트가 이어받을 수 있게 했습니다.` : `리스 반납 거부(${res.reason ?? "unknown"}).`,
      null,
      { releaseResult: res },
    );
  }
  if (envelope.kind === "reclaim-expired") {
    const res = reclaimExpiredLeases(roomState.leaseState, authoritativeNowMs);
    return finalizeLeaseAction(
      roomState, res.state, nextSeqMap, envelope.kind, authoritativeNowMs, true, "none",
      res.reclaimedCount > 0 ? `만료된 컷-락 리스 ${res.reclaimedCount}건을 자동 회수했습니다.` : "만료된 컷-락 리스가 없습니다.",
      null,
      { reclaimResult: res },
    );
  }
  if (envelope.kind === "merge-patches") {
    const mergeResult = mergeCutStagePatches(roomState.leaseState, envelope.payload.patches, {
      nowMs: authoritativeNowMs,
      initialMergedSlots: roomState.mergedSlots,
    });
    const updatedWorkItems = applySlotProgressDeltas(roomState.workItems, roomState.mergedSlots, mergeResult.mergedSlots);
    const hasApplied = mergeResult.mergedCleanCount > 0;
    const nextRoom: CutLockDoRoomState = {
      ...roomState,
      workItems: updatedWorkItems,
      mergedSlots: mergeResult.mergedSlots,
      lastSeqBySender: nextSeqMap,
      lastBroadcastSeq: hasApplied ? roomState.lastBroadcastSeq + 1 : roomState.lastBroadcastSeq,
      stateSha256Hex: computeRoomStateHash(roomState.roomKey, roomState.leaseState, mergeResult.mergedSlots),
    };
    const burndownReport = buildBurndown(nextRoom, authoritativeNowMs);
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
      authoritativeNowMs,
      holderFencingToken: null,
      roomState: nextRoom,
      broadcastEnvelope: hasApplied
        ? buildBroadcastEnvelope(nextRoom, envelope.kind, authoritativeNowMs, burndownReport, mergeResult.mergeStateSha256Hex)
        : null,
      burndownReport,
      mergeResult,
    };
  }

  return finalizeLeaseAction(
    roomState, roomState.leaseState, nextSeqMap, "sync-snapshot", authoritativeNowMs, true, "none",
    "현재 협업실 컷-락 상태와 번다운 요약을 동기화했습니다.",
    null,
    {},
  );
}
