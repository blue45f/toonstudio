import { operatorAiFundingEnabled } from "../../config/user-funded-ai-policy";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";

import {
  InMemoryStudio3dGenerationJobStore,
  Studio3dGenerationJobLedger,
  type Studio3dGenerationArtifactRevision,
  type Studio3dGenerationJobRecord,
  type Studio3dGenerationJobRequestSummary,
  type Studio3dGenerationJobStore,
} from "./studio-3d-generation-job-ledger";
import {
  InMemoryStudio3dGenerationProviderIdentityStore,
  PostgresStudio3dGenerationProviderIdentityStore,
  type Studio3dGenerationProviderIdentityStore,
} from "./studio-3d-generation-provider-identity-store";
import {
  PostgresStudio3dGenerationStore,
  type Studio3dGenerationArtifactStore,
  type Studio3dGenerationStoredArtifact,
} from "./studio-3d-generation-postgres-store";
import {
  STUDIO_3D_CREDIT_WALLET,
  beginStudio3dCreditCharge,
  settleStudio3dCreditCharge,
  type Studio3dCreditCharge,
  type Studio3dCreditWallet,
} from "./studio-3d-credit-charge";
import {
  PAID_OPERATIONS_SETTING_STORE,
  type PaidOperationsSettingStore,
} from "../membership-wallet/paid-operations-gate";
import { createHyper3dRodinProvider } from "./studio-hyper3d-rodin-provider";
import {
  STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
  Studio3dGenerationProviderError,
} from "./studio-3d-generation-provider";
import { createMeshy3dProvider, MESHY_3D_PROVIDER_ID, type Meshy3dFetch } from "./studio-meshy-provider";
import { createTripo3dProvider, TRIPO_3D_PROVIDER_ID, type Tripo3dFetch } from "./studio-tripo3d-provider";
import {
  createVarco3dProvider,
  VARCO_3D_PROVIDER_ID,
  type Varco3dFetch,
  type Varco3dSurface,
} from "./studio-varco3d-provider";
import {
  STUDIO_3D_INLINE_INPUT_MAX_BYTES,
  computeServerStudio3dEstimatedCredits,
  parseStudio3dEnvBudget,
  validateStudio3dGenerationCreateInput,
  type Studio3dGenerationBinaryInput,
  type Studio3dGenerationCreateInput,
} from "./studio-3d-generation-input";
import {
  CROSS_MCP_PIPELINE_IDS,
  CROSS_MCP_PIPELINE_PRESETS,
  CROSS_MCP_PIPELINE_SCHEMA_VERSION,
  INTENT_TO_CROSS_MCP_PIPELINE,
} from "./studio-3d-cross-mcp-pipelines";
import {
  resolveRightsBomSigningKey,
  verify3dRightsBomContractResult,
} from "./studio-3d-rights-bom-attestation";
import {
  RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION,
  SMART_3D_BROKER_SCHEMA_VERSION,
  STUDIO_3D_SMART_INTENTS,
  build3dAssetRightsBomAttestation,
  planCrossMcpTwoStagePipeline,
  planSmart3dGenerationRoute,
  type CrossMcpPipelinePlan,
  type CrossMcpPipelinePlanInput,
  type RightsBom3dAttestation,
  type RightsBom3dAttestationInput,
  type Smart3dRouteInput,
  type Smart3dRoutePlan,
} from "./studio-3d-smart-broker";

export {
  STUDIO_3D_INLINE_INPUT_MAX_BYTES,
  computeServerStudio3dEstimatedCredits,
  validateStudio3dGenerationCreateInput,
  type Studio3dGenerationBinaryInput,
  type Studio3dGenerationCreateInput,
};

type Studio3dProviderId =
  | "hyper3d-rodin"
  | typeof VARCO_3D_PROVIDER_ID
  | typeof TRIPO_3D_PROVIDER_ID
  | typeof MESHY_3D_PROVIDER_ID;

const PROVIDER_DEFAULTS: Readonly<Record<Studio3dProviderId, { readonly model: string; readonly tier: string }>> =
  Object.freeze({
    "hyper3d-rodin": { model: "Rodin Gen-2.5", tier: "Gen-2.5-Medium" },
    [VARCO_3D_PROVIDER_ID]: { model: "VARCO 3D", tier: "VARCO-3D-v2" },
    [TRIPO_3D_PROVIDER_ID]: { model: "Tripo v3.1", tier: "v3.1-20260211" },
    [MESHY_3D_PROVIDER_ID]: { model: "Meshy Latest", tier: "latest" },
  });


interface Studio3dProviderRuntime {
  submit(request: unknown, signal: AbortSignal): Promise<unknown>;
  poll(job: unknown, signal: AbortSignal): Promise<unknown>;
  download(job: unknown, signal: AbortSignal): Promise<unknown>;
  cancel?(job: unknown): Promise<void>;
}

class InMemoryArtifactStore implements Studio3dGenerationArtifactStore {
  readonly #artifacts = new Map<string, Studio3dGenerationStoredArtifact>();

  async putArtifact(artifact: Studio3dGenerationStoredArtifact): Promise<void> {
    this.#artifacts.set(artifact.revision.id, artifact);
  }

  async getArtifact(revisionId: string): Promise<Studio3dGenerationStoredArtifact | undefined> {
    return this.#artifacts.get(revisionId);
  }
}

function sha256(value: Uint8Array | string): string {
  return createHash("sha256").update(value).digest("hex");
}

function boundedString(value: unknown, field: string, max = 240): string {
  if (typeof value !== "string") throw new TypeError(`${field} must be a string.`);
  const normalized = value.trim();
  if (!normalized || normalized.length > max) throw new TypeError(`${field} is invalid.`);
  return normalized;
}

function base64Bytes(input: Studio3dGenerationBinaryInput, field: string, maxBytes: number): Uint8Array {
  const filename = boundedString(input.filename, `${field}.filename`, 180);
  if (filename.includes("/") || filename.includes("\\") || filename.includes("\0")) {
    throw new TypeError(`${field}.filename is invalid.`);
  }
  boundedString(input.mimeType, `${field}.mimeType`, 120);
  if (typeof input.dataBase64 !== "string" || input.dataBase64.length > Math.ceil(maxBytes * 4 / 3) + 16) {
    throw new RangeError(`${field} exceeds its encoded byte budget.`);
  }
  const bytes = Uint8Array.from(Buffer.from(input.dataBase64, "base64"));
  if (bytes.byteLength < 1 || bytes.byteLength > maxBytes) throw new RangeError(`${field} byte length is invalid.`);
  return bytes;
}

function providerIdentity(value: unknown, depth = 0): unknown | undefined {
  if (depth > 8 || !value || typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).map((key) => key.toLowerCase());
  if (keys.some((key) => key === "taskid" || key === "task_id" || key === "uuid" || key === "taskuuid")) return value;
  for (const entry of Object.values(object)) {
    const found = providerIdentity(entry, depth + 1);
    if (found) return found;
  }
  return undefined;
}

function providerIdentityString(identity: unknown, names: readonly string[]): string | undefined {
  if (!identity || typeof identity !== "object") return undefined;
  const object = identity as Record<string, unknown>;
  for (const [key, value] of Object.entries(object)) {
    if (names.includes(key.toLowerCase()) && typeof value === "string" && value.trim()) return value.trim();
  }
  for (const value of Object.values(object)) {
    const found = providerIdentityString(value, names);
    if (found) return found;
  }
  return undefined;
}

function providerState(value: unknown): string {
  const states: string[] = [];
  const visit = (entry: unknown, depth = 0): void => {
    if (depth > 7 || entry === undefined || entry === null) return;
    if (typeof entry === "string") {
      states.push(entry.toLowerCase());
      return;
    }
    if (Array.isArray(entry)) {
      entry.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof entry === "object") {
      for (const [key, item] of Object.entries(entry as Record<string, unknown>)) {
        if (/status|state|phase|message|error/iu.test(key)) visit(item, depth + 1);
      }
    }
  };
  visit(value);
  return states.join(" ");
}

function modelBinary(value: unknown, depth = 0): { readonly bytes: Uint8Array; readonly mimeType: string; readonly filename: string } | undefined {
  if (depth > 10 || !value || typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  if (object.bytes instanceof Uint8Array) {
    const mimeType = typeof object.mimeType === "string" ? object.mimeType : "application/octet-stream";
    const filename = typeof object.filename === "string" ? object.filename : "generated.glb";
    if (/gltf|model|octet-stream/iu.test(mimeType) || /\.(glb|gltf)$/iu.test(filename)) {
      return Object.freeze({ bytes: object.bytes, mimeType, filename });
    }
  }
  for (const entry of Object.values(object)) {
    const found = modelBinary(entry, depth + 1);
    if (found) return found;
  }
  return undefined;
}

function assertGlb(bytes: Uint8Array): void {
  if (bytes.byteLength < 20) throw new RangeError("generated GLB is too small.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
    throw new TypeError("generated artifact is not a GLB v2 container.");
  }
  if (view.getUint32(8, true) !== bytes.byteLength) throw new TypeError("generated GLB length is invalid.");
}

function sealKey(): Buffer {
  const secret = process.env.STUDIO_3D_JOB_SECRET?.trim()
    || process.env.SESSION_SECRET?.trim()
    || process.env.AUTH_SECRET?.trim();
  if (!secret) throw new ServiceUnavailableException("3D generation identity encryption is not configured.");
  return createHash("sha256").update(secret).digest();
}

function sealIdentity(identity: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(), iv, { authTagLength: 16 });
  const plaintext = Buffer.from(JSON.stringify(identity), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

function openIdentity(sealed: string): unknown {
  const payload = Buffer.from(sealed, "base64url");
  if (payload.byteLength < 29) throw new TypeError("sealed 3D provider identity is malformed.");
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", sealKey(), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")) as unknown;
}

@Injectable()
export class Studio3dGenerationService {
  readonly #jobStore: Studio3dGenerationJobStore;
  readonly #artifactStore: Studio3dGenerationArtifactStore;
  readonly #identityStore: Studio3dGenerationProviderIdentityStore;
  readonly #ledger: Studio3dGenerationJobLedger;
  readonly #ephemeralHmacKey = randomBytes(32).toString("hex");
  #varcoFetch: Varco3dFetch | undefined;
  #tripoFetch: Tripo3dFetch | undefined;
  #meshyFetch: Meshy3dFetch | undefined;

  constructor(
    @Optional() @Inject(STUDIO_3D_CREDIT_WALLET) private readonly creditWallet: Studio3dCreditWallet | null = null,
    @Optional() @Inject(PAID_OPERATIONS_SETTING_STORE) private readonly paidOperationsStore: PaidOperationsSettingStore | null = null,
  ) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (databaseUrl) {
      const store = new PostgresStudio3dGenerationStore(databaseUrl);
      this.#jobStore = store;
      this.#artifactStore = store;
      this.#identityStore = new PostgresStudio3dGenerationProviderIdentityStore(databaseUrl);
    } else if (process.env.NODE_ENV !== "production") {
      this.#jobStore = new InMemoryStudio3dGenerationJobStore();
      this.#artifactStore = new InMemoryArtifactStore();
      this.#identityStore = new InMemoryStudio3dGenerationProviderIdentityStore();
    } else {
      throw new ServiceUnavailableException("Durable 3D generation storage is not configured.");
    }
    this.#ledger = new Studio3dGenerationJobLedger(
      this.#jobStore,
      async () => ({
        maxConcurrentJobs: parseStudio3dEnvBudget(process.env.STUDIO_3D_MAX_CONCURRENT_JOBS, 2, 1),
        dailyCreditBudget: parseStudio3dEnvBudget(process.env.STUDIO_3D_DAILY_CREDIT_BUDGET, 20, 0),
        monthlyCreditBudget: parseStudio3dEnvBudget(process.env.STUDIO_3D_MONTHLY_CREDIT_BUDGET, 200, 0),
      }),
    );
  }

  setVarco3dFetchForTesting(fetchImpl: Varco3dFetch | undefined): void { this.#varcoFetch = fetchImpl; }
  setTripo3dFetchForTesting(fetchImpl: Tripo3dFetch | undefined): void { this.#tripoFetch = fetchImpl; }
  setMeshy3dFetchForTesting(fetchImpl: Meshy3dFetch | undefined): void { this.#meshyFetch = fetchImpl; }

  #operatorEnvKey(providerId: Studio3dProviderId): string | undefined {
    if (!operatorAiFundingEnabled()) return undefined;
    if (providerId === MESHY_3D_PROVIDER_ID) return process.env.MESHY_API_KEY?.trim() || process.env.MESHY_3D_API_KEY?.trim();
    if (providerId === TRIPO_3D_PROVIDER_ID) return process.env.TRIPO_API_KEY?.trim() || process.env.TRIPO_3D_API_KEY?.trim();
    if (providerId === VARCO_3D_PROVIDER_ID) return process.env.VARCO_3D_API_KEY?.trim() || process.env.OPENAPI_KEY?.trim();
    return process.env.HYPER3D_API_KEY?.trim() || process.env.RODIN_API_KEY?.trim();
  }

  status() {
    const anyConfigured = Boolean(
      this.#operatorEnvKey("hyper3d-rodin") ||
      this.#operatorEnvKey(VARCO_3D_PROVIDER_ID) ||
      this.#operatorEnvKey(TRIPO_3D_PROVIDER_ID) ||
      this.#operatorEnvKey(MESHY_3D_PROVIDER_ID),
    );
    return Object.freeze({
      configured: anyConfigured,
      durable: Boolean(process.env.DATABASE_URL?.trim()),
      provider: "hyper3d-rodin",
      supportedProviders: Object.freeze(["hyper3d-rodin", VARCO_3D_PROVIDER_ID, TRIPO_3D_PROVIDER_ID, MESHY_3D_PROVIDER_ID]),
      modes: Object.freeze(["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"]),
      apiKeyExposedToClient: false,
      inputTransport: "inline-json",
      maxInlineInputBytes: STUDIO_3D_INLINE_INPUT_MAX_BYTES,
      largerInputsRequireObjectStorage: true,
    });
  }

  #resolveProviderId(requestedProvider?: unknown, providerApiKey?: string): Studio3dProviderId {
    if (requestedProvider === MESHY_3D_PROVIDER_ID || requestedProvider === "meshy3d" || requestedProvider === "meshy") {
      return MESHY_3D_PROVIDER_ID;
    }
    if (requestedProvider === TRIPO_3D_PROVIDER_ID || requestedProvider === "tripo3d" || requestedProvider === "tripo") {
      return TRIPO_3D_PROVIDER_ID;
    }
    if (requestedProvider === VARCO_3D_PROVIDER_ID || requestedProvider === "varco3d") return VARCO_3D_PROVIDER_ID;
    const trimmedKey = providerApiKey?.trim();
    if (trimmedKey?.startsWith("meshy:") || trimmedKey?.startsWith("msy_")) return MESHY_3D_PROVIDER_ID;
    if (trimmedKey?.startsWith("tripo:") || trimmedKey?.startsWith("tsk_")) return TRIPO_3D_PROVIDER_ID;
    if (trimmedKey?.startsWith("varco:")) return VARCO_3D_PROVIDER_ID;
    if (!trimmedKey && !this.#operatorEnvKey("hyper3d-rodin")) {
      if (this.#operatorEnvKey(VARCO_3D_PROVIDER_ID)) return VARCO_3D_PROVIDER_ID;
      if (this.#operatorEnvKey(TRIPO_3D_PROVIDER_ID)) return TRIPO_3D_PROVIDER_ID;
      if (this.#operatorEnvKey(MESHY_3D_PROVIDER_ID)) return MESHY_3D_PROVIDER_ID;
    }
    return "hyper3d-rodin";
  }

  #provider(providerApiKey?: string, providerId: string = "hyper3d-rodin", surfaceOption?: unknown): Studio3dProviderRuntime {
    if (providerId === MESHY_3D_PROVIDER_ID) {
      const apiKey = providerApiKey?.trim() || this.#operatorEnvKey(MESHY_3D_PROVIDER_ID);
      if (!apiKey) throw new ServiceUnavailableException("Meshy 3D is not configured.");
      return createMeshy3dProvider({ apiKey, ...(this.#meshyFetch ? { fetchImpl: this.#meshyFetch } : {}) }) as unknown as Studio3dProviderRuntime;
    }
    if (providerId === TRIPO_3D_PROVIDER_ID) {
      const apiKey = providerApiKey?.trim() || this.#operatorEnvKey(TRIPO_3D_PROVIDER_ID);
      if (!apiKey) throw new ServiceUnavailableException("Tripo 3D is not configured.");
      return createTripo3dProvider({ apiKey, ...(this.#tripoFetch ? { fetchImpl: this.#tripoFetch } : {}) }) as unknown as Studio3dProviderRuntime;
    }
    if (providerId === VARCO_3D_PROVIDER_ID) {
      const apiKey = providerApiKey?.trim() || this.#operatorEnvKey(VARCO_3D_PROVIDER_ID);
      if (!apiKey) throw new ServiceUnavailableException("VARCO 3D is not configured.");
      const surface: Varco3dSurface = surfaceOption === "studio" ? "studio" : "nc-openapi";
      return createVarco3dProvider({ apiKey, surface, ...(this.#varcoFetch ? { fetchImpl: this.#varcoFetch } : {}) }) as unknown as Studio3dProviderRuntime;
    }
    const apiKey = providerApiKey?.trim() || this.#operatorEnvKey("hyper3d-rodin");
    if (!apiKey) throw new ServiceUnavailableException("Hyper3D/Rodin is not configured.");
    return createHyper3dRodinProvider({ apiKey }) as unknown as Studio3dProviderRuntime;
  }

  #request(input: Studio3dGenerationCreateInput, requestId: string, providerApiKey?: string): {
    readonly providerRequest: unknown;
    readonly summary: Studio3dGenerationJobRequestSummary;
    readonly providerId: Studio3dProviderId;
  } {
    const encodedInputCharacters = (input.images ?? []).reduce((total, item) => total + (typeof item.dataBase64 === "string" ? item.dataBase64.length : 0), 0)
      + (typeof input.model?.dataBase64 === "string" ? input.model.dataBase64.length : 0);
    if (encodedInputCharacters > Math.ceil(STUDIO_3D_INLINE_INPUT_MAX_BYTES * 4 / 3) + 128) {
      throw new BadRequestException("3D inline input exceeds the 10MB request budget. Use object storage for larger assets.");
    }
    const images = (input.images ?? []).map((image, index) => ({
      filename: boundedString(image.filename, `images[${index}].filename`, 180),
      mimeType: boundedString(image.mimeType, `images[${index}].mimeType`, 120),
      bytes: base64Bytes(image, `images[${index}]`, STUDIO_3D_INLINE_INPUT_MAX_BYTES),
      ...(image.label ? { label: image.label.trim().slice(0, 80) } : {}),
    }));
    const model = input.model
      ? {
          filename: boundedString(input.model.filename, "model.filename", 180),
          mimeType: boundedString(input.model.mimeType, "model.mimeType", 120),
          bytes: base64Bytes(input.model, "model", STUDIO_3D_INLINE_INPUT_MAX_BYTES),
        }
      : undefined;
    const prompt = input.prompt?.trim();
    if (prompt && prompt.length > 1_024) throw new RangeError("3D generation prompt exceeds 1024 characters.");
    const options = Object.freeze({ ...(input.options ?? {}) });
    const transport = input.transport ?? "server";
    const providerId = this.#resolveProviderId(options.provider, providerApiKey);
    const defaults = PROVIDER_DEFAULTS[providerId];
    return Object.freeze({
      providerId,
      providerRequest: Object.freeze({
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId,
        mode: input.mode,
        ...(prompt ? { prompt } : {}),
        ...(images.length > 0 ? { images: Object.freeze(images) } : {}),
        ...(model ? { model } : {}),
        options,
      }),
      summary: Object.freeze({
        mode: input.mode,
        ...(prompt ? { promptHash: sha256(prompt) } : {}),
        inputContentHashes: Object.freeze(images.map((image) => sha256(image.bytes))),
        ...(model ? { sourceAssetRevisionId: sha256(model.bytes) } : {}),
        provider: providerId,
        model: String(options.tier ?? defaults.model),
        tier: String(options.tier ?? defaults.tier),
        ...(options.meshMode ? { meshMode: String(options.meshMode) } : {}),
        ...(typeof options.targetFaceCount === "number" ? { targetFaceCount: options.targetFaceCount } : {}),
        ...(options.material ? { material: String(options.material) } : {}),
        ...(options.textureMode ? { textureMode: String(options.textureMode) } : {}),
        ...(typeof options.textureResolution === "number" ? { textureResolution: options.textureResolution } : {}),
        ...(typeof options.seed === "number" ? { seed: options.seed } : {}),
        ...(typeof options.symmetry === "boolean" ? { symmetry: options.symmetry } : {}),
        ...(options.pose ? { pose: String(options.pose) } : {}),
        transport,
      }),
    });
  }

  async create(
    userId: string,
    idempotencyKey: string,
    input: Studio3dGenerationCreateInput,
    providerApiKey?: string,
    signal: AbortSignal = new AbortController().signal,
  ): Promise<Studio3dGenerationJobRecord> {
    const validatedInput = validateStudio3dGenerationCreateInput(input);
    const serverEstimatedCredits = computeServerStudio3dEstimatedCredits(validatedInput);
    const requestId = `studio-3d-${sha256(`${userId}\u0000${idempotencyKey}`).slice(0, 24)}`;
    const { providerRequest, summary, providerId } = this.#request(validatedInput, requestId, providerApiKey);
    const created = await this.#ledger.create({
      userId,
      idempotencyKey,
      request: summary,
      estimatedCredits: serverEstimatedCredits,
    });
    if (created.duplicate) return created.record;
    // 운영자 부담 경로에만 크레딧을 예약한다 (studio-ai와 동일 패턴).
    // 예약 실패(잔액·일 한도)는 제공자 호출 전에 차단하고, 잡을 실패로
    // 전이해 대기 상태로 남기지 않는다. BYOK·지갑 미주입은 건너뛴다.
    let creditCharge: Studio3dCreditCharge;
    try {
      creditCharge = await beginStudio3dCreditCharge(this.creditWallet, {
        userId,
        requestId,
        mode: validatedInput.mode,
        providerApiKey,
        operatorFunded: operatorAiFundingEnabled(),
      }, this.paidOperationsStore ?? undefined);
    } catch (error) {
      try {
        await this.#ledger.transition({
          jobId: created.record.id,
          expectedGeneration: created.record.generation,
          state: "failed",
          terminalReason: error instanceof Error ? error.message.slice(0, 240) : "3d-credit-charge-failed",
        });
      } catch {
        // 차감 실패 원인을 보존한다. 잡 전이 실패가 원인을 가리지 않는다.
      }
      throw error;
    }
    let record = await this.#ledger.transition({
      jobId: created.record.id,
      expectedGeneration: created.record.generation,
      state: "uploading",
    });
    try {
      const submission = await this.#provider(
        providerApiKey,
        providerId,
        validatedInput.options?.surface,
      ).submit(providerRequest, signal);
      const identity = providerIdentity(submission) ?? submission;
      const subscriptionKey = providerIdentityString(identity, ["subscriptionkey", "subscription_key"]) ?? "provider-managed";
      const taskId = providerIdentityString(identity, ["taskid", "task_id", "uuid", "taskuuid"]);
      if (!taskId) throw new TypeError("3D provider submission did not return a task identity.");
      record = await this.#ledger.recordProviderIdentity({
        jobId: record.id,
        expectedGeneration: record.generation,
        subscriptionKey,
        taskId,
        requestId: providerIdentityString(submission, ["requestid", "request_id"]),
      });
      await this.#identityStore.put(record.id, sealIdentity(identity), record.updatedAtMs);
      // 제출 성공 시점에 예약을 확정한다. 정산 실패는 제출된 잡을
      // 무르지 않으므로 로그만 남긴다 (studio-ai 정산 실패 처리와 동일).
      try {
        await settleStudio3dCreditCharge(this.creditWallet, creditCharge, { submitted: true });
      } catch {
        console.error("[studio-3d] credit settlement failed", { jobId: record.id });
      }
      return this.#ledger.transition({
        jobId: record.id,
        expectedGeneration: record.generation,
        state: "generating-geometry",
      });
    } catch (error) {
      try {
        await settleStudio3dCreditCharge(this.creditWallet, creditCharge, { submitted: false });
      } catch {
        // 해제 실패가 제공자 오류를 가리지 않는다. 예약은 TTL(10분)로 만료된다.
      }
      try {
        await this.#ledger.transition({
          jobId: record.id,
          expectedGeneration: record.generation,
          state: "failed",
          terminalReason: error instanceof Error ? error.message : "provider-submit-failed",
        });
      } catch {
        // Preserve the provider error if the job was concurrently cancelled.
      }
      throw error;
    }
  }

  async advance(
    userId: string,
    jobId: string,
    providerApiKey?: string,
    signal: AbortSignal = new AbortController().signal,
  ): Promise<Studio3dGenerationJobRecord> {
    let record = await this.get(userId, jobId);
    if (["ready", "failed", "cancelled", "expired"].includes(record.state)) return record;
    const sealed = await this.#identityStore.get(record.id);
    if (!sealed) throw new ServiceUnavailableException("3D generation provider identity is unavailable.");
    const identity = openIdentity(sealed);
    const provider = this.#provider(providerApiKey, record.request.provider);
    let progress: unknown;
    try {
      progress = await provider.poll(identity, signal);
    } catch (error) {
      if (record.request.provider !== MESHY_3D_PROVIDER_ID || !(error instanceof Studio3dGenerationProviderError)) {
        throw error;
      }
      const providerCancelled = error.code === "cancelled"
        && (error.providerCode === "CANCELED" || error.providerCode === "CANCELLED");
      if (error.code !== "generation-failed" && !providerCancelled) throw error;
      // 공급자가 확정한 종료만 저장한다. 통신 오류나 호출자 중단으로 유료 작업을 다시 제출하지 않는다.
      const terminal = await this.#ledger.transition({
        jobId: record.id,
        expectedGeneration: record.generation,
        state: providerCancelled ? "cancelled" : "failed",
        terminalReason: error.message.slice(0, 240),
      });
      await this.#identityStore.delete(record.id);
      return terminal;
    }
    const state = providerState(progress);
    if (/fail|error|reject|violation/iu.test(state)) {
      return this.#ledger.transition({
        jobId: record.id,
        expectedGeneration: record.generation,
        state: "failed",
        terminalReason: state.slice(0, 240),
      });
    }
    if (!/complete|completed|succeed|success|ready|done|finished/iu.test(state)) {
      if (/texture/iu.test(state) && record.state === "generating-geometry") {
        return this.#ledger.transition({
          jobId: record.id,
          expectedGeneration: record.generation,
          state: "generating-texture",
        });
      }
      return record;
    }
    if (record.state === "generating-geometry" || record.state === "generating-texture") {
      record = await this.#ledger.transition({
        jobId: record.id,
        expectedGeneration: record.generation,
        state: "downloading",
      });
    }
    const artifacts = await provider.download(identity, signal);
    const binary = modelBinary(artifacts);
    if (!binary) throw new TypeError("3D provider download did not include a model binary.");
    assertGlb(binary.bytes);
    record = await this.#ledger.transition({
      jobId: record.id,
      expectedGeneration: record.generation,
      state: "validating",
    });
    record = await this.#ledger.transition({
      jobId: record.id,
      expectedGeneration: record.generation,
      state: "importing",
    });
    const ready = await this.#ledger.internalizeArtifact({
      jobId: record.id,
      expectedGeneration: record.generation,
      bytes: binary.bytes,
      mimeType: binary.mimeType,
      objectKey: `studio-3d/${record.userId}/${record.id}/${sha256(binary.bytes)}.glb`,
      validationVersion: "glb-v2-header-v1",
      modelId: `model_${sha256(binary.bytes).slice(0, 24)}`,
      actualCredits: record.estimatedCredits,
      persistArtifact: (artifact) => this.#artifactStore.putArtifact(artifact),
    });
    if (!ready.artifactRevision) throw new TypeError("ready 3D job has no artifact revision.");
    await this.#identityStore.delete(record.id);
    return ready;
  }

  async cancel(userId: string, jobId: string, providerApiKey?: string): Promise<Studio3dGenerationJobRecord> {
    let record = await this.get(userId, jobId);
    if (["ready", "failed", "cancelled", "expired"].includes(record.state)) return record;
    const sealed = await this.#identityStore.get(record.id);
    if (!sealed) {
      if (record.state === "uploading") {
        throw new ConflictException("3D 생성 제출이 아직 확정되지 않았습니다. 원격 작업 식별자를 받은 뒤 취소해 주세요.");
      }
      throw new ServiceUnavailableException("3D 공급자 작업 식별자가 없어 취소를 확인할 수 없습니다.");
    }
    const provider = this.#provider(providerApiKey, record.request.provider);
    // 공급자가 원격 취소를 지원하지 않으면 유료 작업을 로컬에서 취소 완료로 오인하지 않는다.
    if (!provider.cancel) {
      throw new ConflictException("3D 공급자가 원격 취소를 지원하지 않습니다. 기존 작업 상태를 계속 확인할 수 있습니다.");
    }
    // 원격 취소가 거절되거나 불확실하면 유료 작업의 식별자와 수집 가능 상태를 보존한다.
    await provider.cancel(openIdentity(sealed));
    record = await this.#ledger.requestCancellation(record.id);
    if (["ready", "failed", "cancelled", "expired"].includes(record.state)) return record;
    const cancelled = await this.#ledger.transition({
      jobId: record.id,
      expectedGeneration: record.generation,
      state: "cancelled",
      terminalReason: "user-cancelled",
    });
    await this.#identityStore.delete(record.id);
    return cancelled;
  }

  async get(userId: string, jobId: string): Promise<Studio3dGenerationJobRecord> {
    const record = await this.#ledger.require(jobId);
    if (record.userId !== userId) throw new Error("3D generation job does not belong to the user.");
    return record;
  }

  async list(userId: string): Promise<readonly Studio3dGenerationJobRecord[]> { return this.#ledger.list(userId); }

  async artifact(userId: string, revisionId: string): Promise<{ readonly revision: Studio3dGenerationArtifactRevision; readonly bytes: Uint8Array }> {
    const stored = await this.#artifactStore.getArtifact(revisionId);
    if (!stored) throw new Error("3D generation artifact was not found.");
    const job = await this.get(userId, stored.revision.sourceJobId);
    if (job.artifactRevision?.id !== revisionId) throw new Error("3D generation artifact ownership mismatch.");
    return stored;
  }

  smartBrokerPresets() {
    return Object.freeze({
      schemaVersion: SMART_3D_BROKER_SCHEMA_VERSION,
      crossMcpSchemaVersion: CROSS_MCP_PIPELINE_SCHEMA_VERSION,
      intents: STUDIO_3D_SMART_INTENTS,
      crossMcpPipelineIds: CROSS_MCP_PIPELINE_IDS,
      crossMcpPresets: CROSS_MCP_PIPELINE_PRESETS,
      intentToCrossMcpPipeline: INTENT_TO_CROSS_MCP_PIPELINE,
    });
  }

  planSmartRoute(input: Smart3dRouteInput): Smart3dRoutePlan {
    if (!input || typeof input !== "object" || !input.providers || typeof input.providers !== "object") {
      throw new BadRequestException("3D 스마트 브로커 경로 계획 입력이 올바르지 않아요.");
    }
    try {
      return planSmart3dGenerationRoute(input);
    } catch (error) {
      if (error instanceof RangeError || error instanceof TypeError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  planCrossMcpPipeline(input: CrossMcpPipelinePlanInput): CrossMcpPipelinePlan {
    if (!input || typeof input !== "object" || !input.providers || typeof input.providers !== "object") {
      throw new BadRequestException("교차 MCP 2단계 파이프라인 계획 입력이 올바르지 않아요.");
    }
    try {
      return planCrossMcpTwoStagePipeline(input);
    } catch (error) {
      if (error instanceof RangeError || error instanceof TypeError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  #rightsBomSigningKey(): string {
    const key = resolveRightsBomSigningKey(this.#ephemeralHmacKey);
    if (!key) throw new ServiceUnavailableException("3D Rights BOM HMAC signing secret is not configured.");
    return key;
  }

  async attest3dRightsBom(
    input: RightsBom3dAttestationInput,
    creatorUserId: string,
  ): Promise<RightsBom3dAttestation> {
    if (!input || typeof input !== "object") {
      throw new BadRequestException("3D Rights BOM 증적 발급 입력이 올바르지 않아요.");
    }
    const requestedJobId = typeof input.jobId === "string" ? input.jobId.trim() : "";
    let matchedJob: Studio3dGenerationJobRecord | undefined;
    if (requestedJobId) {
      try {
        matchedJob = await this.get(creatorUserId, requestedJobId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("does not belong")) {
          throw new ForbiddenException("다른 사용자의 3D 생성 작업에 대해 Rights BOM 증적을 발급할 수 없어요.");
        }
        throw new BadRequestException("요청한 3D 생성 작업을 찾을 수 없어요.");
      }
      if (matchedJob.state !== "ready" || !matchedJob.artifactRevision) {
        throw new BadRequestException("완료(ready) 상태이며 내부 아티팩트가 확정된 3D 작업만 증명할 수 있어요.");
      }
    } else if (input.providerId !== "local-parametric") {
      const normalizedOutput =
        typeof input.outputGlbSha256 === "string" ? input.outputGlbSha256.trim().toLowerCase() : "";
      const assetKey = typeof input.assetId === "string" ? input.assetId.trim() : "";
      const ownedJobs = await this.#ledger.list(creatorUserId);
      matchedJob = ownedJobs.find(
        (job) =>
          job.state === "ready"
          && job.artifactRevision !== undefined
          && (
            (normalizedOutput && job.artifactRevision.contentHashSha256 === normalizedOutput)
            || (assetKey && (job.id === assetKey || job.artifactRevision.id === assetKey))
          ),
      );
      if (!matchedJob) {
        throw new BadRequestException(
          "외부 AI 3D 에셋의 Rights BOM 증적은 본인 계정의 완료된 3D 생성 작업 원장(jobId)이 확인된 경우에만 발급할 수 있어요(Fail-Closed).",
        );
      }
    }

    const verifiedOutputHash = matchedJob?.artifactRevision?.contentHashSha256;
    if (
      matchedJob
      && verifiedOutputHash
      && typeof input.outputGlbSha256 === "string"
      && input.outputGlbSha256.trim().toLowerCase() !== verifiedOutputHash
    ) {
      throw new BadRequestException("요청한 GLB SHA-256 해시가 서버 생성 아티팩트의 실제 해시와 일치하지 않아요.");
    }

    const serverPaidCredits = matchedJob
      ? (matchedJob.actualCredits ?? matchedJob.estimatedCredits) > 0
      : input.licenseTier === "paid-api-commercial";
    const authoritativeLicenseTier = matchedJob
      ? (matchedJob.request.transport === "byok" || serverPaidCredits
          ? "paid-api-commercial"
          : "non-commercial-restricted")
      : input.licenseTier;
    const authoritativeProviderId = (matchedJob?.request.provider ?? input.providerId) as RightsBom3dAttestationInput["providerId"];
    const authoritativeSourceHash =
      matchedJob?.request.inputContentHashes.find((hash) => /^[a-f0-9]{64}$/u.test(hash))
      ?? input.sourceArtworkSha256;

    try {
      return build3dAssetRightsBomAttestation(
        {
          ...input,
          assetId: input.assetId?.trim() || matchedJob?.artifactRevision?.id || matchedJob?.id || "",
          providerId: authoritativeProviderId,
          licenseTier: authoritativeLicenseTier,
          sourceArtworkSha256: authoritativeSourceHash,
          outputGlbSha256: verifiedOutputHash ?? input.outputGlbSha256,
          creatorId: creatorUserId,
        },
        {
          hmacSecret: this.#rightsBomSigningKey(),
          verifiedJobId: matchedJob?.id,
          verifiedTransport: matchedJob?.request.transport,
        },
      );
    } catch (error) {
      if (error instanceof RangeError || error instanceof TypeError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  verify3dRightsBom(attestation: RightsBom3dAttestation): {
    readonly valid: boolean;
    readonly signatureAlgorithm: "HMAC-SHA256" | "SHA-256";
    readonly schemaVersion: typeof RIGHTS_BOM_ATTESTATION_SCHEMA_VERSION;
  } {
    if (!attestation || typeof attestation !== "object") {
      throw new BadRequestException("검증할 3D Rights BOM 증적 객체가 필요해요.");
    }
    return verify3dRightsBomContractResult(attestation, this.#rightsBomSigningKey());
  }
}
