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

export async function preflightGlbBinaryViaNative64DataPlane(
  config: StudioRustSidecarConfig,
  glbBytes: Uint8Array,
  options: { readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal } = {},
): Promise<Native64GlbPreflightSummary> {
  if (!config.enabled) {
    throw new Error("64-bit Rust 데이터 플레인이 활성화되지 않았습니다.");
  }
  const fetcher = options.fetchImpl ?? fetch;
  const payload = new Uint8Array(glbBytes.byteLength);
  payload.set(glbBytes);
  const response = await fetcher(`${config.baseUrl}/v1/glb/preflight`, {
    method: "POST",
    redirect: "error",
    signal: options.signal,
    headers: {
      "Content-Type": "model/gltf-binary",
      "x-toonstudio-gateway-token": config.gatewayToken,
    },
    body: payload,
  });
  if (!response.ok) {
    throw new Error(`네이티브 GLB 프리플라이트 거절 (HTTP ${response.status})`);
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
