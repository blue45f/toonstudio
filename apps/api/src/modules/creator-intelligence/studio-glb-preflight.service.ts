/**
 * ToonStudio 3D 배경 GLB 업로드 및 메시 아티팩트 사전 검증(Preflight) 서비스·컨트롤러 모듈입니다.
 *
 * - 1계층(`native64-data-plane`): 활성화된 64-bit Rust 실시간 데이터 플레인 사이드카(`POST /v1/glb/preflight`)로
 *   원본 바이너리를 직접 검증하며, 422(구조 오류)·401·5xx·타임아웃 시 폴백 없이 즉시 Fail-Closed 합니다.
 * - 2계층(`wasm64-inproc` / `wasm32-inproc`): 사이드카 미구성 또는 디스패치 전 `ECONNREFUSED` 시에만
 *   인프로세스 `studio_glb_envelope.wasm`(V8 Memory64 `BigInt` 포인터 ABI 우선) 선형 메모리로 검증합니다.
 */

import { Buffer } from "node:buffer";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { dirname, resolve } from "node:path";
import {
  BadRequestException,
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Injectable,
  PayloadTooLargeException,
  Post,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  isDataPlanePreDispatchRefused,
  Native64DataPlaneGlbError,
  preflightGlbBinaryViaNative64DataPlane,
  resolveStudioRustDataPlaneConfig,
} from "../studio-ai/studio-rust-realtime-data-plane-client";

/** 표준 glTF 2.0 바이너리(GLB) MIME 콘텐츠 타입입니다. */
export const STUDIO_GLB_CONTENT_TYPE = "model/gltf-binary" as const;

/** 업로드 및 사전 검증이 허용되는 단일 GLB 최대 바이트 크기(200MiB)입니다. */
export const MAX_STUDIO_GLB_BYTES = 200 * 1024 * 1024;

/** GLB 내부 JSON 청크의 최대 허용 바이트 크기(4MiB, `crates/studio-glb-envelope` 기준)입니다. */
export const MAX_STUDIO_GLB_JSON_BYTES = 4 * 1024 * 1024;

/** V8 WebAssembly Memory64 지원 여부를 판별하는 최소 유효 모듈 바이트코드(`flags = 0x04`)입니다. */
const WASM_MEMORY64_PROBE_BYTES = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x05, 0x03, 0x01, 0x04, 0x01,
]);

export type StudioGlbPreflightEngine =
  | "native64-data-plane"
  | "wasm64-inproc"
  | "wasm32-inproc";

export type StudioGlbEnvelopeErrorCode =
  | "EMPTY_PAYLOAD"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_BASE64_PAYLOAD"
  | "TRUNCATED_HEADER"
  | "INVALID_MAGIC"
  | "UNSUPPORTED_VERSION"
  | "DECLARED_LENGTH_MISMATCH"
  | "INVALID_CHUNK_ALIGNMENT"
  | "INVALID_CHUNK_BOUNDS"
  | "MISSING_JSON_CHUNK"
  | "DUPLICATE_JSON_CHUNK"
  | "DUPLICATE_BIN_CHUNK"
  | "JSON_CHUNK_TOO_LARGE"
  | "UNSUPPORTED_CHUNK_TYPE"
  | "INVALID_DATA_PLANE_PAYLOAD";

export interface StudioGlbByteRange {
  readonly start: number;
  readonly end: number;
}

export interface StudioGlbPreflightResult {
  readonly valid: true;
  readonly contentType: typeof STUDIO_GLB_CONTENT_TYPE;
  readonly engine: StudioGlbPreflightEngine;
  readonly pointerBits: 32 | 64;
  readonly byteLength: number;
  readonly jsonByteLength: number;
  readonly binByteLength: number;
  readonly jsonRange: StudioGlbByteRange | null;
  readonly binRange: StudioGlbByteRange | null;
}

export interface StudioGlbPreflightOptions {
  readonly maxBytes?: number;
  readonly maxJsonBytes?: number;
  readonly signal?: AbortSignal;
}

export interface StudioGlbPreflightOverrides {
  readonly env?: NodeJS.ProcessEnv;
  readonly fetchImpl?: typeof fetch;
  readonly dataPlanePreflightFn?: typeof preflightGlbBinaryViaNative64DataPlane;
  readonly wasm64BinaryPath?: string;
  readonly wasm32BinaryPath?: string;
  readonly forceMemory64Support?: boolean;
}

type StudioGlbWasmRuntime =
  | {
      readonly kind: "wasm64";
      readonly engine: "wasm64-inproc";
      readonly pointerBits: 64;
      readonly memory: WebAssembly.Memory;
      readonly alloc: (byteLen: bigint) => bigint;
      readonly free: (ptr: bigint, byteLen: bigint) => void;
      readonly inspectLinear: (ptr: bigint, byteLen: bigint, maxJsonBytes: number) => number;
      readonly linearRange: (index: number) => bigint;
    }
  | {
      readonly kind: "wasm32";
      readonly engine: "wasm32-inproc";
      readonly pointerBits: 32;
      readonly memory: WebAssembly.Memory;
      readonly alloc: (byteLen: number) => number;
      readonly free: (ptr: number, byteLen: number) => void;
      readonly inspectLinear: (ptr: number, byteLen: number, maxJsonBytes: number) => number;
      readonly linearRange: (index: number) => bigint;
    };

const ENVELOPE_ERROR_BY_STATUS: Readonly<
  Record<number, { readonly code: StudioGlbEnvelopeErrorCode; readonly message: string }>
> = {
  1: { code: "TRUNCATED_HEADER", message: "GLB 12바이트 헤더가 잘려 있습니다." },
  2: { code: "INVALID_MAGIC", message: "유효한 glTF 매직 헤더(0x46546C67)가 아닙니다." },
  3: { code: "UNSUPPORTED_VERSION", message: "지원되지 않는 GLB 버전입니다(버전 2.0만 허용)." },
  4: { code: "DECLARED_LENGTH_MISMATCH", message: "헤더 선언 길이와 실제 바이트 크기가 불일치합니다." },
  5: { code: "INVALID_CHUNK_ALIGNMENT", message: "GLB 청크 길이가 4바이트 정렬 규칙을 위반했습니다." },
  6: { code: "INVALID_CHUNK_BOUNDS", message: "GLB 청크 경계가 컨테이너 범위를 벗어났습니다." },
  7: { code: "MISSING_JSON_CHUNK", message: "필수 첫 번째 JSON 청크가 누락되었습니다." },
  8: { code: "DUPLICATE_JSON_CHUNK", message: "중복된 JSON 청크가 포함되어 있습니다." },
  9: { code: "DUPLICATE_BIN_CHUNK", message: "중복된 BIN 청크가 포함되어 있습니다." },
  10: { code: "JSON_CHUNK_TOO_LARGE", message: "GLB JSON 청크가 허용 상한을 초과했습니다." },
  11: { code: "UNSUPPORTED_CHUNK_TYPE", message: "지원되지 않는 GLB 청크 타입이 포함되어 있습니다." },
};

const DATA_PLANE_WIRE_CODE_MAP: Readonly<
  Record<string, { readonly code: StudioGlbEnvelopeErrorCode; readonly message: string }>
> = {
  "truncated-header": ENVELOPE_ERROR_BY_STATUS[1]!,
  "invalid-magic": ENVELOPE_ERROR_BY_STATUS[2]!,
  "unsupported-version": ENVELOPE_ERROR_BY_STATUS[3]!,
  "declared-length-mismatch": ENVELOPE_ERROR_BY_STATUS[4]!,
  "invalid-chunk-alignment": ENVELOPE_ERROR_BY_STATUS[5]!,
  "invalid-chunk-bounds": ENVELOPE_ERROR_BY_STATUS[6]!,
  "missing-json-chunk": ENVELOPE_ERROR_BY_STATUS[7]!,
  "duplicate-json-chunk": ENVELOPE_ERROR_BY_STATUS[8]!,
  "duplicate-bin-chunk": ENVELOPE_ERROR_BY_STATUS[9]!,
  "json-chunk-too-large": ENVELOPE_ERROR_BY_STATUS[10]!,
  "unsupported-chunk-type": ENVELOPE_ERROR_BY_STATUS[11]!,
};

function failBadRequest(
  code: StudioGlbEnvelopeErrorCode,
  message: string,
  meta?: Readonly<Record<string, string | number>>,
): never {
  throw new BadRequestException({ code, message, ...meta });
}

function failPayloadTooLarge(maxBytes: number, actualBytes: number): never {
  throw new PayloadTooLargeException({
    code: "PAYLOAD_TOO_LARGE",
    maxBytes,
    actualBytes,
    message: `GLB 파일이 최대 허용 크기(${Math.floor(maxBytes / 1024 / 1024)}MiB)를 초과했습니다.`,
  });
}

function failUnavailable(
  code: string,
  message: string,
  meta?: Readonly<Record<string, string | number | null>>,
): never {
  throw new ServiceUnavailableException({ code, message, ...meta });
}

function detectV8Memory64Support(): boolean {
  try {
    return typeof WebAssembly !== "undefined" && WebAssembly.validate(WASM_MEMORY64_PROBE_BYTES);
  } catch {
    return false;
  }
}

function resolveCompiledWasmPath(
  triple: "wasm64-unknown-unknown" | "wasm32-unknown-unknown",
  explicitPath?: string,
): string | null {
  if (explicitPath && explicitPath.trim().length > 0) {
    const candidate = resolve(explicitPath.trim());
    return existsSync(candidate) ? candidate : null;
  }
  const relCandidates = [
    `crates/target/${triple}/release/studio_glb_envelope.wasm`,
    `crates/target/${triple}/release/examples/browser_shadow.wasm`,
  ];
  for (const startDir of [process.cwd(), __dirname]) {
    let dir = resolve(startDir);
    for (let depth = 0; depth < 8; depth += 1) {
      for (const rel of relCandidates) {
        const candidate = resolve(dir, rel);
        if (existsSync(candidate)) return candidate;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

function bindValidatedWasmExports(exportsObj: WebAssembly.Exports): StudioGlbWasmRuntime {
  const memory = exportsObj.memory;
  const widthFn = exportsObj.studio_glb_pointer_width_bits;
  const allocFn = exportsObj.studio_glb_wasm_alloc;
  const freeFn = exportsObj.studio_glb_wasm_free;
  const inspectFn = exportsObj.studio_glb_inspect_linear;
  const rangeFn = exportsObj.studio_glb_linear_range;

  if (
    !(memory instanceof WebAssembly.Memory)
    || typeof widthFn !== "function"
    || typeof allocFn !== "function"
    || typeof freeFn !== "function"
    || typeof inspectFn !== "function"
    || typeof rangeFn !== "function"
  ) {
    failUnavailable(
      "WASM_ABI_MISMATCH",
      "studio_glb_envelope.wasm 필수 선형 메모리 FFI 심볼이 누락되었습니다.",
    );
  }

  const pointerBits = (widthFn as () => number)();
  if (pointerBits === 64) {
    return {
      kind: "wasm64",
      engine: "wasm64-inproc",
      pointerBits: 64,
      memory,
      alloc: allocFn as (byteLen: bigint) => bigint,
      free: freeFn as (ptr: bigint, byteLen: bigint) => void,
      inspectLinear: inspectFn as (ptr: bigint, byteLen: bigint, maxJsonBytes: number) => number,
      linearRange: rangeFn as (index: number) => bigint,
    };
  }
  if (pointerBits === 32) {
    return {
      kind: "wasm32",
      engine: "wasm32-inproc",
      pointerBits: 32,
      memory,
      alloc: allocFn as (byteLen: number) => number,
      free: freeFn as (ptr: number, byteLen: number) => void,
      inspectLinear: inspectFn as (ptr: number, byteLen: number, maxJsonBytes: number) => number,
      linearRange: rangeFn as (index: number) => bigint,
    };
  }
  failUnavailable("UNSUPPORTED_WASM_POINTER_WIDTH", `지원되지 않는 포인터 비트 폭(${pointerBits})입니다.`);
}

async function readRawRequestStream(
  request: IncomingMessage,
  maxBytes: number,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.byteLength;
    if (total > maxBytes) {
      failPayloadTooLarge(maxBytes, total);
    }
    chunks.push(buf);
  }
  return new Uint8Array(Buffer.concat(chunks, total));
}

@Injectable()
export class StudioGlbPreflightService {
  private runtimeEnv: NodeJS.ProcessEnv = process.env;
  private fetchOverride: typeof fetch | undefined;
  private dataPlanePreflightFn = preflightGlbBinaryViaNative64DataPlane;
  private wasm64PathOverride: string | undefined;
  private wasm32PathOverride: string | undefined;
  private memory64SupportOverride: boolean | undefined;
  private cachedWasmRuntimePromise: Promise<StudioGlbWasmRuntime> | null = null;

  static createForTesting(overrides: StudioGlbPreflightOverrides): StudioGlbPreflightService {
    const instance = new StudioGlbPreflightService();
    if (overrides.env) instance.runtimeEnv = overrides.env;
    if (overrides.fetchImpl) instance.fetchOverride = overrides.fetchImpl;
    if (overrides.dataPlanePreflightFn) instance.dataPlanePreflightFn = overrides.dataPlanePreflightFn;
    if (overrides.wasm64BinaryPath) instance.wasm64PathOverride = overrides.wasm64BinaryPath;
    if (overrides.wasm32BinaryPath) instance.wasm32PathOverride = overrides.wasm32BinaryPath;
    if (overrides.forceMemory64Support !== undefined) {
      instance.memory64SupportOverride = overrides.forceMemory64Support;
    }
    return instance;
  }

  async preflightGlbBytes(
    glbBytes: Uint8Array,
    options: StudioGlbPreflightOptions = {},
  ): Promise<StudioGlbPreflightResult> {
    const maxBytes = options.maxBytes ?? MAX_STUDIO_GLB_BYTES;
    const maxJsonBytes = options.maxJsonBytes ?? MAX_STUDIO_GLB_JSON_BYTES;

    if (glbBytes.byteLength === 0) {
      failBadRequest("EMPTY_PAYLOAD", "검증할 GLB 바이트 페이로드가 비어 있습니다.");
    }
    if (glbBytes.byteLength > maxBytes) {
      failPayloadTooLarge(maxBytes, glbBytes.byteLength);
    }

    let dataPlaneConfig;
    try {
      dataPlaneConfig = resolveStudioRustDataPlaneConfig(this.runtimeEnv);
    } catch (error) {
      failUnavailable(
        "DATA_PLANE_CONFIG_INVALID",
        error instanceof Error ? error.message : "64-bit 데이터 플레인 설정이 유효하지 않습니다.",
      );
    }

    if (dataPlaneConfig.enabled) {
      try {
        const report = await this.dataPlanePreflightFn(dataPlaneConfig, glbBytes, {
          ...(this.fetchOverride ? { fetchImpl: this.fetchOverride } : {}),
          ...(options.signal ? { signal: options.signal } : {}),
        });
        if (!report.valid) {
          failBadRequest(
            "INVALID_DATA_PLANE_PAYLOAD",
            "64-bit 데이터 플레인이 GLB 컨테이너를 거부했습니다.",
            { engine: "native64-data-plane" },
          );
        }
        if (report.jsonByteLength > maxJsonBytes) {
          failBadRequest(
            "JSON_CHUNK_TOO_LARGE",
            ENVELOPE_ERROR_BY_STATUS[10]!.message,
            { engine: "native64-data-plane", jsonByteLength: report.jsonByteLength },
          );
        }
        const jsonStart = 20;
        const jsonEnd = jsonStart + report.jsonByteLength;
        const binRange =
          report.binByteLength > 0
            ? { start: jsonEnd + 8, end: jsonEnd + 8 + report.binByteLength }
            : null;
        return Object.freeze({
          valid: true as const,
          contentType: STUDIO_GLB_CONTENT_TYPE,
          engine: "native64-data-plane" as const,
          pointerBits: report.pointerBits === 32 ? 32 : 64,
          byteLength: glbBytes.byteLength,
          jsonByteLength: report.jsonByteLength,
          binByteLength: report.binByteLength,
          jsonRange: { start: jsonStart, end: jsonEnd },
          binRange,
        });
      } catch (error) {
        if (
          error instanceof BadRequestException
          || error instanceof PayloadTooLargeException
          || error instanceof ServiceUnavailableException
        ) {
          throw error;
        }
        if (error instanceof Native64DataPlaneGlbError) {
          if (error.canFallbackBeforeDispatch) {
            // 디스패치 전 TCP 연결 거부(ECONNREFUSED)만 인프로세스 WASM64로 폴백한다.
          } else if (error.httpStatus === 422) {
            const mapped = error.envelopeCode
              ? DATA_PLANE_WIRE_CODE_MAP[error.envelopeCode]
              : undefined;
            failBadRequest(
              mapped?.code ?? "INVALID_DATA_PLANE_PAYLOAD",
              mapped?.message ?? error.message,
              { engine: "native64-data-plane" },
            );
          } else if (error.httpStatus === 413) {
            failPayloadTooLarge(maxBytes, glbBytes.byteLength);
          } else {
            failUnavailable(
              "DATA_PLANE_PREFLIGHT_UNAVAILABLE",
              error.message,
              { engine: "native64-data-plane", httpStatus: error.httpStatus },
            );
          }
        } else if (!isDataPlanePreDispatchRefused(error)) {
          failUnavailable(
            "DATA_PLANE_PREFLIGHT_UNAVAILABLE",
            error instanceof Error ? error.message : "네이티브 데이터 플레인 호출에 실패했습니다.",
            { engine: "native64-data-plane" },
          );
        }
      }
    }

    return this.inspectViaInProcessWasm(glbBytes, maxJsonBytes);
  }

  private async getOrLoadWasmRuntime(): Promise<StudioGlbWasmRuntime> {
    if (!this.cachedWasmRuntimePromise) {
      this.cachedWasmRuntimePromise = this.instantiatePreferredWasmRuntime().catch((err) => {
        this.cachedWasmRuntimePromise = null;
        throw err;
      });
    }
    return this.cachedWasmRuntimePromise;
  }

  private async instantiatePreferredWasmRuntime(): Promise<StudioGlbWasmRuntime> {
    const supports64 = this.memory64SupportOverride ?? detectV8Memory64Support();
    if (supports64) {
      const wasm64Path = resolveCompiledWasmPath("wasm64-unknown-unknown", this.wasm64PathOverride);
      if (wasm64Path) {
        const wasmBytes = await readFile(wasm64Path);
        const instantiated = await WebAssembly.instantiate(wasmBytes, {});
        const instance = "instance" in instantiated ? instantiated.instance : instantiated;
        return bindValidatedWasmExports(instance.exports);
      }
    }
    const wasm32Path = resolveCompiledWasmPath("wasm32-unknown-unknown", this.wasm32PathOverride);
    if (!wasm32Path) {
      failUnavailable(
        "WASM_VALIDATOR_BINARY_MISSING",
        "컴파일된 studio_glb_envelope.wasm 바이너리를 찾을 수 없습니다.",
      );
    }
    const wasmBytes = await readFile(wasm32Path);
    const instantiated = await WebAssembly.instantiate(wasmBytes, {});
    const instance = "instance" in instantiated ? instantiated.instance : instantiated;
    return bindValidatedWasmExports(instance.exports);
  }

  private async inspectViaInProcessWasm(
    glbBytes: Uint8Array,
    maxJsonBytes: number,
  ): Promise<StudioGlbPreflightResult> {
    const runtime = await this.getOrLoadWasmRuntime();
    let statusCode: number;

    if (runtime.kind === "wasm64") {
      const lenBig = BigInt(glbBytes.byteLength);
      const ptrBig = runtime.alloc(lenBig);
      if (ptrBig <= 0n || ptrBig > BigInt(Number.MAX_SAFE_INTEGER)) {
        failUnavailable("WASM64_ALLOC_FAILED", "WASM64 선형 메모리 버퍼 할당에 실패했습니다.");
      }
      try {
        const offset = Number(ptrBig);
        const heap = new Uint8Array(runtime.memory.buffer);
        if (offset + glbBytes.byteLength > heap.byteLength) {
          failUnavailable("WASM64_HEAP_BOUNDS", "WASM64 선형 메모리 경계를 초과했습니다.");
        }
        heap.set(glbBytes, offset);
        statusCode = runtime.inspectLinear(ptrBig, lenBig, maxJsonBytes);
      } finally {
        runtime.free(ptrBig, lenBig);
      }
    } else {
      const lenNum = glbBytes.byteLength;
      const ptrNum = runtime.alloc(lenNum) >>> 0;
      if (ptrNum === 0) {
        failUnavailable("WASM32_ALLOC_FAILED", "WASM32 선형 메모리 버퍼 할당에 실패했습니다.");
      }
      try {
        const heap = new Uint8Array(runtime.memory.buffer);
        if (ptrNum + lenNum > heap.byteLength) {
          failUnavailable("WASM32_HEAP_BOUNDS", "WASM32 선형 메모리 경계를 초과했습니다.");
        }
        heap.set(glbBytes, ptrNum);
        statusCode = runtime.inspectLinear(ptrNum, lenNum, maxJsonBytes);
      } finally {
        runtime.free(ptrNum, lenNum);
      }
    }

    if (statusCode !== 0) {
      const mapped = ENVELOPE_ERROR_BY_STATUS[statusCode];
      if (mapped) {
        failBadRequest(mapped.code, mapped.message, { engine: runtime.engine });
      }
      failUnavailable(
        "WASM_INSPECT_INTERNAL_ERROR",
        `WASM GLB 검증기가 비정상 상태(${statusCode})를 반환했습니다.`,
        { engine: runtime.engine },
      );
    }

    const jsonStart = Number(runtime.linearRange(0));
    const jsonEnd = Number(runtime.linearRange(1));
    const binStart = Number(runtime.linearRange(2));
    const binEnd = Number(runtime.linearRange(3));

    const jsonRange: StudioGlbByteRange = { start: jsonStart, end: jsonEnd };
    const binRange: StudioGlbByteRange | null =
      binStart >= 0 && binEnd >= binStart ? { start: binStart, end: binEnd } : null;

    return Object.freeze({
      valid: true as const,
      contentType: STUDIO_GLB_CONTENT_TYPE,
      engine: runtime.engine,
      pointerBits: runtime.pointerBits,
      byteLength: glbBytes.byteLength,
      jsonByteLength: jsonEnd - jsonStart,
      binByteLength: binRange ? binRange.end - binRange.start : 0,
      jsonRange,
      binRange,
    });
  }
}

@Controller("creator-intelligence/glb")
export class StudioGlbPreflightController {
  constructor(private readonly preflightService: StudioGlbPreflightService) {}

  /**
   * 3D 배경 GLB 업로드 전 컨테이너 무결성 사전 검증 엔드포인트(`POST /api/creator-intelligence/glb/preflight`).
   * `model/gltf-binary`, `application/octet-stream` 원시 바이트 스트림 또는 `{ base64 }` JSON 본문을 모두 지원합니다.
   */
  @Post("preflight")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "private, no-store")
  async preflight(
    @Req() request: IncomingMessage & { readonly body?: unknown },
    @Body() body?: unknown,
  ): Promise<StudioGlbPreflightResult> {
    if (Buffer.isBuffer(body) || body instanceof Uint8Array) {
      return this.preflightService.preflightGlbBytes(
        new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
      );
    }

    if (body && typeof body === "object" && "base64" in (body as Record<string, unknown>)) {
      const rawBase64 = (body as Record<string, unknown>).base64;
      if (typeof rawBase64 !== "string" || rawBase64.trim().length === 0) {
        failBadRequest("INVALID_BASE64_PAYLOAD", "유효한 base64 GLB 문자열이 필요합니다.");
      }
      const normalized = rawBase64.trim().replace(/^data:[^;]+;base64,/iu, "");
      if (!/^[A-Za-z0-9+/=_-]+$/u.test(normalized)) {
        failBadRequest("INVALID_BASE64_PAYLOAD", "올바른 Base64 인코딩 형식이 아닙니다.");
      }
      const decoded = Buffer.from(normalized, "base64");
      return this.preflightService.preflightGlbBytes(
        new Uint8Array(decoded.buffer, decoded.byteOffset, decoded.byteLength),
      );
    }

    const contentType = String(request.headers["content-type"] ?? "").toLowerCase();
    if (
      contentType.includes("model/gltf-binary")
      || contentType.includes("application/octet-stream")
    ) {
      const streamed = await readRawRequestStream(request, MAX_STUDIO_GLB_BYTES);
      return this.preflightService.preflightGlbBytes(streamed);
    }

    failBadRequest(
      "EMPTY_PAYLOAD",
      "model/gltf-binary 바이너리 본문 또는 { base64 } JSON 페이로드를 전송해 주세요.",
    );
  }
}
