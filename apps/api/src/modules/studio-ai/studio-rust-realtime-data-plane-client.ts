/**
 * NestJS(`apps/api`) ↔ 64-bit Native 통합 실시간 데이터 플레인(`studio-realtime-data-plane-daemon`)
 * 무-GC CRDT 샤드 브로커 · 3D GLB/BVH 프리플라이트 · SQ8 양자화 벡터 · CoW 에이전트 브랜치 브리지 클라이언트.
 */

import {
  resolveStudioRustSidecarConfig,
  type StudioRustSidecarConfig,
} from "./studio-rust-stream-sidecar-client";

export type EnvMap = Partial<Record<string, string | undefined>>;

export function resolveStudioRustDataPlaneConfig(
  env: EnvMap = process.env,
): StudioRustSidecarConfig {
  const url = env.STUDIO_DATA_PLANE_RS_URL?.trim() ?? "";
  const token =
    env.STUDIO_DATA_PLANE_RS_TOKEN?.trim()
    || env.STUDIO_AI_RS_GATEWAY_TOKEN?.trim()
    || "";
  return resolveStudioRustSidecarConfig({
    STUDIO_AI_RS_SIDECAR_URL: url,
    STUDIO_AI_RS_GATEWAY_TOKEN: token,
  });
}

export interface Native64GlbPreflightSummary {
  readonly valid: boolean;
  readonly jsonByteLength: number;
  readonly binByteLength: number;
  readonly pointerBits: number;
}

export interface Native64CrdtRoomApplyResult {
  readonly roomId: string;
  readonly shardIndex: number;
  readonly emittedLocalOps: readonly Record<string, unknown>[];
  readonly remoteAppliedCount: number;
  readonly compactedTombstones: number;
  readonly stateVector: Readonly<Record<string, number>>;
}

export class Native64DataPlaneGlbError extends Error {
  readonly httpStatus: number | null;
  readonly envelopeCode: string | null;
  readonly canFallbackBeforeDispatch: boolean;

  constructor(
    message: string,
    options: {
      readonly httpStatus?: number | null;
      readonly envelopeCode?: string | null;
      readonly canFallbackBeforeDispatch?: boolean;
      readonly cause?: unknown;
    } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "Native64DataPlaneGlbError";
    this.httpStatus = options.httpStatus ?? null;
    this.envelopeCode = options.envelopeCode ?? null;
    this.canFallbackBeforeDispatch = options.canFallbackBeforeDispatch === true;
  }
}

export function isDataPlanePreDispatchRefused(error: unknown, depth = 0): boolean {
  if (depth > 5 || !error || typeof error !== "object") return false;
  const record = error as Record<string, unknown>;
  if (record.code === "ECONNREFUSED") return true;
  if (
    Array.isArray(record.errors)
    && record.errors.some((entry) => isDataPlanePreDispatchRefused(entry, depth + 1))
  ) {
    return true;
  }
  if ("cause" in record && isDataPlanePreDispatchRefused(record.cause, depth + 1)) {
    return true;
  }
  return typeof record.message === "string" && /\bECONNREFUSED\b/u.test(record.message);
}

export async function preflightGlbBinaryViaNative64DataPlane(
  config: StudioRustSidecarConfig,
  glbBytes: Uint8Array,
  options: { readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal } = {},
): Promise<Native64GlbPreflightSummary> {
  if (!config.enabled) {
    throw new Native64DataPlaneGlbError("64-bit Rust 데이터 플레인이 활성화되지 않았습니다.", {
      canFallbackBeforeDispatch: true,
    });
  }
  const fetcher = options.fetchImpl ?? fetch;
  const payload = new Uint8Array(glbBytes.byteLength);
  payload.set(glbBytes);

  let response: Response;
  try {
    response = await fetcher(`${config.baseUrl}/v1/glb/preflight`, {
      method: "POST",
      redirect: "error",
      signal: options.signal,
      headers: {
        "Content-Type": "model/gltf-binary",
        "x-toonstudio-gateway-token": config.gatewayToken,
      },
      body: payload,
    });
  } catch (error) {
    throw new Native64DataPlaneGlbError(
      error instanceof Error ? error.message : "네이티브 데이터 플레인 연결 실패",
      {
        canFallbackBeforeDispatch: isDataPlanePreDispatchRefused(error),
        cause: error,
      },
    );
  }

  if (!response.ok) {
    let envelopeCode: string | null = null;
    try {
      const parsed = (await response.json()) as Record<string, unknown>;
      if (typeof parsed.code === "string" && parsed.code.trim().length > 0) {
        envelopeCode = parsed.code.trim();
      }
    } catch {
      // 비-JSON 오류 본문은 상태 코드만 보존한다.
    }
    throw new Native64DataPlaneGlbError(
      `네이티브 GLB 프리플라이트 거절 (HTTP ${response.status}${envelopeCode ? `: ${envelopeCode}` : ""})`,
      {
        httpStatus: response.status,
        envelopeCode,
        canFallbackBeforeDispatch: false,
      },
    );
  }
  return (await response.json()) as Native64GlbPreflightSummary;
}

export async function applyCrdtRoomBatchViaNative64DataPlane(
  config: StudioRustSidecarConfig,
  request: {
    readonly roomId: string;
    readonly localActorId: number;
    readonly roleMasks?: Readonly<Record<number, number>>;
    readonly localEdits?: ReadonlyArray<{
      readonly elementId: string;
      readonly cutId: string;
      readonly layerKind: "storyboard" | "lineart" | "coloring" | "lettering" | "bg3d";
      readonly value: string | null;
    }>;
    readonly remoteOps?: readonly Record<string, unknown>[];
    readonly wallMs: number;
    readonly compactBeforeMs?: number;
  },
  options: { readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal } = {},
): Promise<Native64CrdtRoomApplyResult> {
  if (!config.enabled) {
    throw new Error("64-bit Rust 데이터 플레인이 활성화되지 않았습니다.");
  }
  const fetcher = options.fetchImpl ?? fetch;
  const response = await fetcher(`${config.baseUrl}/v1/crdt/rooms/apply`, {
    method: "POST",
    redirect: "error",
    signal: options.signal,
    headers: {
      "Content-Type": "application/json",
      "x-toonstudio-gateway-token": config.gatewayToken,
    },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    throw new Error(`네이티브 CRDT 샤드 룸 적용 거절 (HTTP ${response.status})`);
  }
  return (await response.json()) as Native64CrdtRoomApplyResult;
}
