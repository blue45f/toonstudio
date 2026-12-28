export interface FetchedWasmInstance {
  readonly instance: WebAssembly.Instance;
  readonly byteLength: number;
  readonly loadSource: "instantiate-streaming" | "fetch-array-buffer";
  readonly binaryBytes: Uint8Array | null;
}

/**
 * 지정 URL에서 `.wasm` 바이너리를 가져와 `instantiateStreaming` 우선, 실패 시 `arrayBuffer`로 인스턴스화한다.
 */
export async function fetchAndInstantiateWasmUrl(
  url: string,
  fetchImpl: typeof fetch,
): Promise<FetchedWasmInstance> {
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`Wasm 번들 HTTP ${response.status} 응답 (${url})`);
  }

  const contentType = response.headers?.get("content-type") ?? "";
  const rawContentLength = Number(response.headers?.get("content-length") ?? 0);
  const declaredByteLength =
    Number.isFinite(rawContentLength) && rawContentLength > 0 ? Math.trunc(rawContentLength) : 0;
  const canStream =
    typeof WebAssembly.instantiateStreaming === "function" &&
    contentType.toLowerCase().includes("application/wasm");

  if (canStream) {
    const cloneForFallback = typeof response.clone === "function" ? response.clone() : null;
    try {
      const streamed = await WebAssembly.instantiateStreaming(Promise.resolve(response), {});
      void cloneForFallback?.body?.cancel?.().catch(() => undefined);
      return {
        instance: streamed.instance,
        byteLength: declaredByteLength,
        loadSource: "instantiate-streaming",
        binaryBytes: null,
      };
    } catch (streamErr) {
      if (cloneForFallback) {
        const buffer = await cloneForFallback.arrayBuffer();
        const { instance } = await WebAssembly.instantiate(buffer, {});
        return {
          instance,
          byteLength: buffer.byteLength,
          loadSource: "fetch-array-buffer",
          binaryBytes: new Uint8Array(buffer),
        };
      }
      throw streamErr instanceof Error
        ? streamErr
        : new Error("instantiateStreaming 실패 및 복제 응답 없음");
    }
  }

  const buffer = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(buffer, {});
  return {
    instance,
    byteLength: buffer.byteLength,
    loadSource: "fetch-array-buffer",
    binaryBytes: new Uint8Array(buffer),
  };
}
