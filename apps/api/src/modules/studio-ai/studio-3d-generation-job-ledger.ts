import { createHash } from "node:crypto";

export const STUDIO_3D_GENERATION_JOB_VERSION = 1 as const;

export class Studio3dRequestConflictError extends Error {}

export type Studio3dGenerationJobState =
  | "queued"
  | "uploading"
  | "generating-geometry"
  | "generating-texture"
  | "downloading"
  | "validating"
  | "importing"
  | "ready"
  | "failed"
  | "cancelled"
  | "expired";

export type Studio3dGenerationMode =
  | "text-to-3d"
  | "image-to-3d"
  | "multiview-to-3d"
  | "texture-only";

export interface Studio3dGenerationJobRequestSummary {
  readonly mode: Studio3dGenerationMode;
  readonly promptHash?: string;
  readonly inputContentHashes: readonly string[];
  readonly sourceAssetRevisionId?: string;
  readonly provider: string;
  readonly model: string;
  readonly tier: string;
  readonly meshMode?: string;
  readonly targetFaceCount?: number;
  readonly material?: string;
  readonly textureMode?: string;
  readonly textureResolution?: number;
  readonly seed?: number;
  readonly symmetry?: boolean;
  readonly pose?: string;
  readonly transport: "server" | "byok";
  readonly organizationId?: string;
}

export interface Studio3dGenerationArtifactRevision {
  readonly id: string;
  readonly modelId: string;
  readonly contentHashSha256: string;
  readonly byteLength: number;
  readonly mimeType: string;
  readonly objectKey: string;
  readonly validationVersion: string;
  readonly createdAtMs: number;
  readonly sourceJobId: string;
}

export interface Studio3dGenerationJobRecord {
  readonly version: typeof STUDIO_3D_GENERATION_JOB_VERSION;
  readonly id: string;
  readonly userId: string;
  readonly idempotencyKeyHash: string;
  readonly requestHash: string;
  readonly request: Studio3dGenerationJobRequestSummary;
  readonly state: Studio3dGenerationJobState;
  readonly generation: number;
  readonly providerSubscriptionKeyHash?: string;
  readonly providerTaskId?: string;
  readonly providerRequestIdHash?: string;
  readonly estimatedCredits: number;
  readonly actualCredits?: number;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly deadlineAtMs: number;
  readonly cancellationRequestedAtMs?: number;
  readonly terminalReason?: string;
  readonly artifactRevision?: Studio3dGenerationArtifactRevision;
}

export interface Studio3dGenerationQuota {
  readonly maxConcurrentJobs: number;
  readonly dailyCreditBudget: number;
  readonly monthlyCreditBudget: number;
}

export interface Studio3dGenerationUsageSnapshot {
  readonly concurrentJobs: number;
  readonly dailyCredits: number;
  readonly monthlyCredits: number;
}

export interface Studio3dGenerationJobStore {
  withUserLock<T>(userId: string, operation: () => Promise<T>): Promise<T>;
  getById(jobId: string): Promise<Studio3dGenerationJobRecord | undefined>;
  getByIdempotencyHash(userId: string, hash: string): Promise<Studio3dGenerationJobRecord | undefined>;
  put(record: Studio3dGenerationJobRecord): Promise<void>;
  listByUser(userId: string): Promise<readonly Studio3dGenerationJobRecord[]>;
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function stableObject(value: unknown): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("3D job request contains a non-finite number.");
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) return value.map(stableObject);
  if (!value || typeof value !== "object") throw new TypeError("3D job request contains an unsupported value.");
  const object = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(object).sort()) {
    if (object[key] !== undefined) output[key] = stableObject(object[key]);
  }
  return output;
}

function stableJson(value: unknown): string {
  return JSON.stringify(stableObject(value));
}

function boundedString(value: string, field: string, max = 240): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > max) throw new TypeError(`${field} is invalid.`);
  return normalized;
}

function boundedCredits(value: number, field: string, min = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > 1_000_000) {
    throw new RangeError(`${field} is outside the supported range.`);
  }
  return Math.round(value * 1_000) / 1_000;
}

const VALID_3D_GENERATION_MODES: ReadonlySet<Studio3dGenerationMode> = new Set([
  "text-to-3d",
  "image-to-3d",
  "multiview-to-3d",
  "texture-only",
]);

const NON_TERMINAL = new Set<Studio3dGenerationJobState>([
  "queued",
  "uploading",
  "generating-geometry",
  "generating-texture",
  "downloading",
  "validating",
  "importing",
]);

// 사용량이 차감된 파일은 저장소의 영수증을 먼저 확인한 뒤에만 만료한다.
export function awaitingModelReceipt(record: Studio3dGenerationJobRecord): boolean {
  return ["downloading", "validating", "importing"].includes(record.state)
    && record.request.provider === "varco-3d" && record.providerSubscriptionKeyHash === sha256("studio");
}

export function projectJobDeadline(record: Studio3dGenerationJobRecord, now: number): Studio3dGenerationJobRecord {
  if (!NON_TERMINAL.has(record.state) || record.deadlineAtMs > now || awaitingModelReceipt(record)) return record;
  return Object.freeze({
    ...record, state: "expired" as const, updatedAtMs: Math.max(record.updatedAtMs, record.deadlineAtMs),
    generation: record.generation + 1, terminalReason: "deadline-exceeded",
  });
}

function transitionSet(
  ...states: Studio3dGenerationJobState[]
): ReadonlySet<Studio3dGenerationJobState> {
  return new Set(states);
}

const TRANSITIONS: Readonly<
  Record<Studio3dGenerationJobState, ReadonlySet<Studio3dGenerationJobState>>
> = Object.freeze({
  queued: transitionSet("uploading", "cancelled", "failed", "expired"),
  uploading: transitionSet(
    "generating-geometry",
    "cancelled",
    "failed",
    "expired",
  ),
  "generating-geometry": transitionSet(
    "generating-texture",
    "downloading",
    "cancelled",
    "failed",
    "expired",
  ),
  "generating-texture": transitionSet(
    "downloading",
    "cancelled",
    "failed",
    "expired",
  ),
  downloading: transitionSet("validating", "cancelled", "failed", "expired"),
  validating: transitionSet("importing", "failed", "cancelled", "expired"),
  importing: transitionSet("ready", "failed", "cancelled", "expired"),
  ready: transitionSet(),
  failed: transitionSet(),
  cancelled: transitionSet(),
  expired: transitionSet(),
});

function validateRequest(request: Studio3dGenerationJobRequestSummary): Studio3dGenerationJobRequestSummary {
  if (!VALID_3D_GENERATION_MODES.has(request.mode)) {
    throw new TypeError(`Unsupported 3D generation mode: ${String(request.mode)}.`);
  }
  if (!request.inputContentHashes.every((hash) => /^[a-f0-9]{16,128}$/u.test(hash))) {
    throw new TypeError("3D generation input hashes are invalid.");
  }
  if (request.mode === "text-to-3d" && !request.promptHash) {
    throw new TypeError("text-to-3D requires a prompt hash.");
  }
  if (request.mode === "image-to-3d" && request.inputContentHashes.length !== 1) {
    throw new TypeError("image-to-3D requires exactly one image hash.");
  }
  if (request.mode === "multiview-to-3d" && (request.inputContentHashes.length < 2 || request.inputContentHashes.length > 5)) {
    throw new TypeError("multiview-to-3D requires two to five image hashes.");
  }
  if (request.mode === "texture-only") {
    const imageCount = request.inputContentHashes.length;
    const validStyle = request.provider === "meshy-3d"
      ? (Boolean(request.promptHash) && imageCount === 0) || (!request.promptHash && imageCount === 1)
      : imageCount === 1;
    if (!request.sourceAssetRevisionId || !validStyle) {
      throw new TypeError("texture-only generation requires a source asset and a valid provider-specific style input.");
    }
  }
  if (request.seed !== undefined && (!Number.isSafeInteger(request.seed) || request.seed < 0 || request.seed > 65_535)) {
    throw new RangeError("3D generation seed must be 0-65535.");
  }
  if (request.targetFaceCount !== undefined && (!Number.isSafeInteger(request.targetFaceCount) || request.targetFaceCount < 500 || request.targetFaceCount > 2_000_000)) {
    throw new RangeError("3D generation face count is outside the supported range.");
  }
  return Object.freeze({
    ...request,
    provider: boundedString(request.provider, "provider"),
    model: boundedString(request.model, "model"),
    tier: boundedString(request.tier, "tier"),
    inputContentHashes: Object.freeze([...request.inputContentHashes]),
  });
}

function utcDayKey(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

function utcMonthKey(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 7);
}

export class InMemoryStudio3dGenerationJobStore implements Studio3dGenerationJobStore {
  readonly #records = new Map<string, Studio3dGenerationJobRecord>();
  readonly #locks = new Map<string, Promise<void>>();

  async withUserLock<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.#locks.get(userId) ?? Promise.resolve();
    let release: (() => void) | undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.#locks.set(userId, previous.then(() => current));
    await previous;
    try {
      return await operation();
    } finally {
      release?.();
      if (this.#locks.get(userId) === current) this.#locks.delete(userId);
    }
  }

  async getById(jobId: string): Promise<Studio3dGenerationJobRecord | undefined> {
    return this.#records.get(jobId);
  }

  async getByIdempotencyHash(userId: string, hash: string): Promise<Studio3dGenerationJobRecord | undefined> {
    return [...this.#records.values()].find(
      (record) => record.userId === userId && record.idempotencyKeyHash === hash,
    );
  }

  async put(record: Studio3dGenerationJobRecord): Promise<void> {
    this.#records.set(record.id, record);
  }

  async listByUser(userId: string): Promise<readonly Studio3dGenerationJobRecord[]> {
    return [...this.#records.values()]
      .filter((record) => record.userId === userId)
      .sort((left, right) => right.createdAtMs - left.createdAtMs);
  }
}

export class Studio3dGenerationJobLedger {
  constructor(
    private readonly store: Studio3dGenerationJobStore,
    private readonly quotaForUser: (userId: string) => Promise<Studio3dGenerationQuota>,
    private readonly now: () => number = Date.now,
  ) {}

  async usage(userId: string): Promise<Studio3dGenerationUsageSnapshot> {
    const now = this.now();
    const records = await this.store.listByUser(userId);
    return Object.freeze({
      concurrentJobs: records.filter((record) => NON_TERMINAL.has(record.state)).length,
      dailyCredits: records
        .filter((record) => utcDayKey(record.createdAtMs) === utcDayKey(now))
        .reduce((sum, record) => sum + (record.actualCredits ?? record.estimatedCredits), 0),
      monthlyCredits: records
        .filter((record) => utcMonthKey(record.createdAtMs) === utcMonthKey(now))
        .reduce((sum, record) => sum + (record.actualCredits ?? record.estimatedCredits), 0),
    });
  }

  async create(input: {
    readonly userId: string;
    readonly idempotencyKey: string;
    readonly request: Studio3dGenerationJobRequestSummary;
    readonly modelViews?: {
      readonly surface: "nc-openapi" | "studio";
      readonly views: readonly (string | null)[];
    };
    readonly estimatedCredits: number;
    readonly deadlineMs?: number;
  }): Promise<{ readonly record: Studio3dGenerationJobRecord; readonly duplicate: boolean }> {
    const userId = boundedString(input.userId, "userId");
    const key = boundedString(input.idempotencyKey, "idempotencyKey", 200);
    const request = validateRequest(input.request);
    // 방향과 API 종류는 멱등성 판정에만 쓰고 공개 작업 요약에는 남기지 않는다.
    const requestHash = sha256(stableJson(input.modelViews
      ? { summary: request, surface: input.modelViews.surface, views: input.modelViews.views }
      : request));
    const idempotencyKeyHash = sha256(`${userId}\u0000${key}`);
    const estimatedCredits = boundedCredits(input.estimatedCredits, "estimatedCredits", 1);
    return this.store.withUserLock(userId, async () => {
      const existing = await this.store.getByIdempotencyHash(userId, idempotencyKeyHash);
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new Studio3dRequestConflictError("idempotency key was reused for a different 3D request.");
        }
        return Object.freeze({ record: existing, duplicate: true });
      }
      const quota = await this.quotaForUser(userId);
      if (
        !Number.isFinite(quota.maxConcurrentJobs) ||
        quota.maxConcurrentJobs < 1 ||
        !Number.isFinite(quota.dailyCreditBudget) ||
        quota.dailyCreditBudget < 0 ||
        !Number.isFinite(quota.monthlyCreditBudget) ||
        quota.monthlyCreditBudget < 0
      ) {
        throw new Error("3D generation quota configuration is invalid.");
      }
      const usage = await this.usage(userId);
      if (usage.concurrentJobs >= quota.maxConcurrentJobs) throw new Error("3D generation concurrency limit reached.");
      if (usage.dailyCredits + estimatedCredits > quota.dailyCreditBudget) throw new Error("daily 3D generation credit budget exceeded.");
      if (usage.monthlyCredits + estimatedCredits > quota.monthlyCreditBudget) throw new Error("monthly 3D generation credit budget exceeded.");
      const now = this.now();
      const id = `3djob_${sha256(`${userId}\u0000${idempotencyKeyHash}\u0000${requestHash}`).slice(0, 24)}`;
      const record: Studio3dGenerationJobRecord = Object.freeze({
        version: STUDIO_3D_GENERATION_JOB_VERSION,
        id,
        userId,
        idempotencyKeyHash,
        requestHash,
        request,
        state: "queued",
        generation: 0,
        estimatedCredits,
        createdAtMs: now,
        updatedAtMs: now,
        deadlineAtMs: now + Math.max(60_000, Math.min(input.deadlineMs ?? 20 * 60_000, 60 * 60_000)),
      });
      await this.store.put(record);
      return Object.freeze({ record, duplicate: false });
    });
  }

  async transition(input: {
    readonly jobId: string;
    readonly expectedGeneration: number;
    readonly state: Studio3dGenerationJobState;
    readonly terminalReason?: string;
    readonly submissionRejected?: boolean;
  }): Promise<Studio3dGenerationJobRecord> {
    const current = await this.require(input.jobId);
    return this.store.withUserLock(current.userId, async () => {
      const record = await this.require(input.jobId);
      if (record.generation !== input.expectedGeneration) throw new Error("stale 3D generation job update.");
      if (!TRANSITIONS[record.state].has(input.state)) throw new Error(`invalid 3D generation transition: ${record.state} -> ${input.state}`);
      if (record.cancellationRequestedAtMs !== undefined && input.state !== "cancelled" && input.state !== "failed") {
        throw new Error("cancelled 3D generation job cannot advance.");
      }
      const now = this.now();
      const next = Object.freeze({
        ...record,
        state: input.state,
        generation: record.generation + 1,
        updatedAtMs: now,
        ...(input.submissionRejected && input.state === "failed" && record.state === "uploading" && !record.providerTaskId
          ? { actualCredits: 0 } : {}),
        ...(input.terminalReason ? { terminalReason: input.terminalReason.slice(0, 240) } : {}),
      });
      await this.store.put(next);
      return next;
    });
  }

  // 다운로드마다 한도가 차감되는 작업은 원장 갱신이 커밋된 호출만 내보낼 수 있다.
  async advanceModelExport(
    snapshot: Studio3dGenerationJobRecord,
    state: "downloading" | "validating" | "importing" | "failed" | "cancelled" | "expired",
    options: { signal?: AbortSignal; terminalReason?: string } = {},
  ): Promise<Studio3dGenerationJobRecord | undefined> {
    return this.store.withUserLock(snapshot.userId, async () => {
      const record = await this.require(snapshot.id);
      if (record.userId !== snapshot.userId || record.generation !== snapshot.generation ||
        record.cancellationRequestedAtMs !== undefined || !TRANSITIONS[record.state].has(state)) return;
      const now = this.now();
      if (options.signal?.aborted) return;
      const expired = state === "expired" || (state === "downloading" && now >= record.deadlineAtMs);
      const next = Object.freeze({
        ...record,
        generation: record.generation + 1,
        updatedAtMs: now,
        state: expired ? "expired" as const : state,
        // 파일 수신과 보관에 각각 최대 1분을 남긴다. 기한 전에 선점한 전송만 보호한다.
        ...(!expired && state === "downloading" ? { deadlineAtMs: Math.max(record.deadlineAtMs, now + 120_000) } : {}),
        ...(expired ? { terminalReason: "deadline-exceeded" } : {}),
        ...(options.terminalReason ? { terminalReason: options.terminalReason.slice(0, 240) } : {}),
      });
      await this.store.put(next);
      return next;
    });
  }

  // 선점 직후 요청이 중단되어 아직 공급자를 호출하지 않았을 때만 원래 생성 단계로 돌린다.
  async releaseUnsentModelExport(
    previous: Studio3dGenerationJobRecord,
  ): Promise<Studio3dGenerationJobRecord> {
    return this.store.withUserLock(previous.userId, async () => {
      const current = await this.require(previous.id);
      if (current.state !== "downloading" || current.generation !== previous.generation + 1 ||
        current.cancellationRequestedAtMs !== undefined || !TRANSITIONS[previous.state].has("downloading")) return current;
      const next = Object.freeze({
        ...current, state: previous.state, deadlineAtMs: previous.deadlineAtMs, generation: current.generation + 1, updatedAtMs: this.now(),
      });
      await this.store.put(next);
      return next;
    });
  }

  async recordProviderIdentity(input: {
    readonly jobId: string;
    readonly expectedGeneration: number;
    readonly subscriptionKey: string;
    readonly taskId: string;
    readonly requestId?: string;
  }): Promise<Studio3dGenerationJobRecord> {
    const current = await this.require(input.jobId);
    return this.store.withUserLock(current.userId, async () => {
      const record = await this.require(input.jobId);
      if (record.generation !== input.expectedGeneration || record.state === "cancelled") {
        throw new Error("stale provider identity update.");
      }
      const next = Object.freeze({
        ...record,
        generation: record.generation + 1,
        updatedAtMs: this.now(),
        providerSubscriptionKeyHash: sha256(input.subscriptionKey),
        providerTaskId: boundedString(input.taskId, "taskId"),
        ...(input.requestId ? { providerRequestIdHash: sha256(input.requestId) } : {}),
      });
      await this.store.put(next);
      return next;
    });
  }

  async requestCancellation(jobId: string): Promise<Studio3dGenerationJobRecord> {
    const current = await this.require(jobId);
    return this.store.withUserLock(current.userId, async () => {
      const record = await this.require(jobId);
      if (!NON_TERMINAL.has(record.state)) return record;
      const next = Object.freeze({
        ...record,
        generation: record.generation + 1,
        cancellationRequestedAtMs: this.now(),
        updatedAtMs: this.now(),
      });
      await this.store.put(next);
      return next;
    });
  }

  async internalizeArtifact(input: {
    readonly jobId: string;
    readonly expectedGeneration: number;
    readonly bytes: Uint8Array;
    readonly mimeType: string;
    readonly objectKey: string;
    readonly validationVersion: string;
    readonly modelId: string;
    readonly actualCredits: number;
    readonly persistArtifact?: (artifact: {
      readonly revision: Studio3dGenerationArtifactRevision;
      readonly bytes: Uint8Array;
    }) => Promise<void>;
  }): Promise<Studio3dGenerationJobRecord> {
    const current = await this.require(input.jobId);
    return this.store.withUserLock(current.userId, async () => {
      const record = await this.require(input.jobId);
      if (record.generation !== input.expectedGeneration) throw new Error("stale 3D artifact result.");
      if (record.cancellationRequestedAtMs !== undefined || record.state === "cancelled") {
        throw new Error("late 3D artifact cannot be attached after cancellation.");
      }
      if (record.state !== "importing") throw new Error("3D artifact can be internalized only during importing.");
      if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength < 20 || input.bytes.byteLength > 500 * 1024 * 1024) {
        throw new RangeError("3D artifact byte length is invalid.");
      }
      const mimeType = boundedString(input.mimeType, "mimeType", 120).toLowerCase();
      if (!mimeType.includes("gltf") && !mimeType.includes("model") && mimeType !== "application/octet-stream") {
        throw new TypeError("3D artifact MIME type is unsupported.");
      }
      const contentHashSha256 = sha256(input.bytes);
      const createdAtMs = this.now();
      const artifactRevision = Object.freeze({
        id: `3drev_${sha256(record.id + "\u0000" + contentHashSha256).slice(0, 24)}`,
        modelId: boundedString(input.modelId, "modelId"),
        contentHashSha256,
        byteLength: input.bytes.byteLength,
        mimeType,
        objectKey: boundedString(input.objectKey, "objectKey", 1_024),
        validationVersion: boundedString(input.validationVersion, "validationVersion", 120),
        createdAtMs,
        sourceJobId: record.id,
      });
      const storedArtifact = Object.freeze({
        revision: artifactRevision,
        bytes: new Uint8Array(input.bytes),
      });
      await input.persistArtifact?.(storedArtifact);
      return this.#ready(record, artifactRevision, input.actualCredits, createdAtMs);
    });
  }

  // 저장된 모델을 연결할 때에도 소유자와 취소 여부를 다시 확인한다.
  async attachModelExport(
    snapshot: Studio3dGenerationJobRecord,
    revision: Studio3dGenerationArtifactRevision,
  ): Promise<Studio3dGenerationJobRecord> {
    return this.store.withUserLock(snapshot.userId, async () => {
      const record = await this.require(snapshot.id);
      if (record.userId !== snapshot.userId || revision.sourceJobId !== record.id) {
        throw new Error("3D generation artifact ownership mismatch.");
      }
      if (record.generation !== snapshot.generation || record.state !== "importing" ||
        record.cancellationRequestedAtMs !== undefined) return record;
      return this.#ready(record, revision, record.estimatedCredits);
    });
  }

  async #ready(
    record: Studio3dGenerationJobRecord,
    artifactRevision: Studio3dGenerationArtifactRevision,
    actualCredits: number,
    updatedAtMs = this.now(),
  ): Promise<Studio3dGenerationJobRecord> {
    const next = Object.freeze({
      ...record,
      state: "ready" as const,
      generation: record.generation + 1,
      updatedAtMs,
      actualCredits: boundedCredits(actualCredits, "actualCredits"),
      artifactRevision,
    });
    await this.store.put(next);
    return next;
  }

  async expireOverdueJobs(userId: string): Promise<readonly Studio3dGenerationJobRecord[]> {
    return this.store.withUserLock(userId, async () => {
      const now = this.now();
      const records = await this.store.listByUser(userId);
      const expired: Studio3dGenerationJobRecord[] = [];
      for (const record of records) {
        const next = projectJobDeadline(record, now);
        if (next === record) continue;
        await this.store.put(next);
        expired.push(next);
      }
      return Object.freeze(expired);
    });
  }

  async requireOwned(userId: string, jobId: string): Promise<Studio3dGenerationJobRecord> {
    const record = await this.require(jobId);
    if (record.userId !== userId) throw new Error("3D generation job does not belong to the user.");
    return record;
  }

  async require(jobId: string): Promise<Studio3dGenerationJobRecord> {
    const record = await this.store.getById(boundedString(jobId, "jobId"));
    if (!record) throw new Error("3D generation job was not found.");
    return record;
  }

  async list(userId: string): Promise<readonly Studio3dGenerationJobRecord[]> {
    return this.store.listByUser(boundedString(userId, "userId"));
  }
}
