/**
 * OpenCascade WASM 브라우저 스트리밍 인스턴스화.
 *
 * `application/wasm` 응답과 `WebAssembly.instantiateStreaming`을 지원하는 브라우저에서는
 * 63MB 바이너리를 `arrayBuffer()`로 중복 복사하지 않고 다운로드와 컴파일을 겹쳐 실행한다.
 * 스트리밍이 실패하면 미리 복제해 둔 응답으로 `arrayBuffer()` + `WebAssembly.instantiate`로
 * 안전하게 폴백하고, 성공 시에는 복제 스트림을 즉시 취소해 버퍼 점유를 해제한다.
 */

export const MIN_OCCT_WASM_BYTE_LENGTH = 1_000_000;

function readContentLength(response: Response): number | null {
  const raw = response.headers?.get("content-length");
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function assertWasmByteLength(byteLength: number, wasmUrl: string): void {
  if (byteLength < MIN_OCCT_WASM_BYTE_LENGTH) {
    throw new Error(`OCCT wasm too small (${byteLength} bytes) at ${wasmUrl}`);
  }
}

function canUseStreamingInstantiation(response: Response): boolean {
  if (typeof WebAssembly.instantiateStreaming !== "function") return false;
  const contentType = response.headers?.get("content-type")?.toLowerCase() ?? "";
  return contentType.includes("application/wasm");
}

function cancelResponseBody(response: Response | null): void {
  if (!response?.body || typeof response.body.cancel !== "function") return;
  void response.body.cancel().catch(() => {
    // 스트리밍 성공 후 백그라운드 복제 브랜치 정리는 실패해도 인스턴스 결과에 영향을 주지 않는다.
  });
}

async function instantiateFromArrayBuffer(
  response: Response,
  wasmUrl: string,
  imports: WebAssembly.Imports,
): Promise<WebAssembly.WebAssemblyInstantiatedSource> {
  const buffer = await response.arrayBuffer();
  assertWasmByteLength(buffer.byteLength, wasmUrl);
  return WebAssembly.instantiate(buffer, imports);
}

export async function instantiateStudioOcctWasmResponse(
  response: Response,
  wasmUrl: string,
  imports: WebAssembly.Imports,
): Promise<WebAssembly.WebAssemblyInstantiatedSource> {
  const contentLength = readContentLength(response);
  if (contentLength !== null) assertWasmByteLength(contentLength, wasmUrl);

  if (canUseStreamingInstantiation(response)) {
    let fallbackResponse: Response | null = null;
    if (typeof response.clone === "function") {
      try {
        fallbackResponse = response.clone();
      } catch {
        fallbackResponse = null;
      }
    }
    if (fallbackResponse) {
      try {
        const result = await WebAssembly.instantiateStreaming(response, imports);
        cancelResponseBody(fallbackResponse);
        return result;
      } catch {
        return instantiateFromArrayBuffer(fallbackResponse, wasmUrl, imports);
      }
    }
  }

  return instantiateFromArrayBuffer(response, wasmUrl, imports);
}

/** Emscripten `instantiateWasm` 훅을 감싸 비동기 실패가 factory Promise를 영원히 대기시키지 않게 한다. */
export async function instantiateStudioOcctFactory<TModule>(
  factory: (cfg: {
    locateFile?: (path: string, prefix?: string) => string;
    instantiateWasm?: (
      imports: WebAssembly.Imports,
      receiveInstance: (instance: WebAssembly.Instance, module?: WebAssembly.Module) => void,
    ) => WebAssembly.Exports | Record<string, never>;
  }) => Promise<TModule>,
  wasmResponse: Response,
  wasmUrl: string,
): Promise<TModule> {
  let rejectInstantiation: ((reason: unknown) => void) | null = null;
  const instantiationFailed = new Promise<never>((_, reject) => {
    rejectInstantiation = reject;
  });
  return Promise.race([
    factory({
      locateFile: (p: string) => (p.endsWith(".wasm") ? wasmUrl : p),
      instantiateWasm: (imports, receiveInstance) => {
        void instantiateStudioOcctWasmResponse(wasmResponse, wasmUrl, imports)
          .then((result) => receiveInstance(result.instance, result.module))
          .catch((error) => rejectInstantiation?.(error));
        return {};
      },
    }),
    instantiationFailed,
  ]);
}
