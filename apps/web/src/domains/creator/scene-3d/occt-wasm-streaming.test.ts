import { afterEach, describe, expect, it, vi } from "vitest";

import {
  instantiateStudioOcctFactory,
  instantiateStudioOcctWasmResponse,
  MIN_OCCT_WASM_BYTE_LENGTH,
} from "./occt-wasm-streaming";

const FAKE_RESULT = {
  instance: { exports: {} } as WebAssembly.Instance,
  module: {} as WebAssembly.Module,
};

function makeFakeResponse(options: {
  contentType?: string;
  contentLength?: string;
  byteLength?: number;
  cancelSpy?: () => Promise<void>;
  arrayBufferSpy?: () => Promise<ArrayBuffer>;
}) {
  const bytes = new ArrayBuffer(options.byteLength ?? MIN_OCCT_WASM_BYTE_LENGTH);
  const headers = new Headers();
  if (options.contentType !== undefined) headers.set("content-type", options.contentType);
  if (options.contentLength !== undefined) headers.set("content-length", options.contentLength);

  const cloneCancel = options.cancelSpy ?? vi.fn(async () => undefined);
  const arrayBuffer = options.arrayBufferSpy ?? vi.fn(async () => bytes);
  const cloned = {
    headers,
    body: { cancel: cloneCancel },
    arrayBuffer,
  } as unknown as Response;

  return {
    response: {
      headers,
      body: { cancel: vi.fn(async () => undefined) },
      clone: vi.fn(() => cloned),
      arrayBuffer,
    } as unknown as Response,
    cloned,
    cloneCancel,
    arrayBuffer,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("occt-wasm-streaming", () => {
  it("uses WebAssembly.instantiateStreaming for application/wasm and cancels the clone on success", async () => {
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming").mockResolvedValue(FAKE_RESULT);
    const instantiateSpy = vi.spyOn(WebAssembly, "instantiate");
    const { response, cloneCancel, arrayBuffer } = makeFakeResponse({
      contentType: "application/wasm",
      contentLength: String(MIN_OCCT_WASM_BYTE_LENGTH),
    });

    const result = await instantiateStudioOcctWasmResponse(response, "/occt.wasm", {});
    expect(result).toBe(FAKE_RESULT);
    expect(streamSpy).toHaveBeenCalledTimes(1);
    expect(streamSpy).toHaveBeenCalledWith(response, {});
    expect(instantiateSpy).not.toHaveBeenCalled();
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(cloneCancel).toHaveBeenCalledTimes(1);
  });

  it("falls back to cloned arrayBuffer instantiation when instantiateStreaming rejects", async () => {
    const streamSpy = vi
      .spyOn(WebAssembly, "instantiateStreaming")
      .mockRejectedValue(new TypeError("MIME mismatch"));
    const instantiateSpy = vi
      .spyOn(WebAssembly, "instantiate")
      .mockImplementation(() => Promise.resolve(FAKE_RESULT) as unknown as ReturnType<typeof WebAssembly.instantiate>);
    const { response, cloned, arrayBuffer } = makeFakeResponse({
      contentType: "application/wasm; charset=binary",
    });

    const result = await instantiateStudioOcctWasmResponse(response, "/occt.wasm", {});
    expect(result).toBe(FAKE_RESULT);
    expect(streamSpy).toHaveBeenCalledTimes(1);
    expect(response.clone).toHaveBeenCalledTimes(1);
    expect(cloned.arrayBuffer).toHaveBeenCalledTimes(1);
    expect(arrayBuffer).toHaveBeenCalledTimes(1);
    expect(instantiateSpy).toHaveBeenCalledTimes(1);
  });

  it("falls back directly without cloning when content-type is not application/wasm", async () => {
    const streamSpy = vi.spyOn(WebAssembly, "instantiateStreaming");
    const instantiateSpy = vi
      .spyOn(WebAssembly, "instantiate")
      .mockImplementation(() => Promise.resolve(FAKE_RESULT) as unknown as ReturnType<typeof WebAssembly.instantiate>);
    const { response, arrayBuffer } = makeFakeResponse({
      contentType: "application/octet-stream",
    });

    const result = await instantiateStudioOcctWasmResponse(response, "/occt.wasm", {});
    expect(result).toBe(FAKE_RESULT);
    expect(streamSpy).not.toHaveBeenCalled();
    expect(response.clone).not.toHaveBeenCalled();
    expect(arrayBuffer).toHaveBeenCalledTimes(1);
    expect(instantiateSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects undersized binaries via content-length or decoded buffer size", async () => {
    const smallHeader = makeFakeResponse({
      contentType: "application/wasm",
      contentLength: "512",
    });
    await expect(
      instantiateStudioOcctWasmResponse(smallHeader.response, "/occt.wasm", {}),
    ).rejects.toThrow("OCCT wasm too small (512 bytes)");

    const smallBuffer = makeFakeResponse({
      contentType: "application/octet-stream",
      byteLength: 256,
    });
    await expect(
      instantiateStudioOcctWasmResponse(smallBuffer.response, "/occt.wasm", {}),
    ).rejects.toThrow("OCCT wasm too small (256 bytes)");
  });

  it("rejects the factory race cleanly if instantiateWasm fails asynchronously", async () => {
    vi.spyOn(WebAssembly, "instantiateStreaming").mockRejectedValue(new Error("stream boom"));
    vi.spyOn(WebAssembly, "instantiate").mockRejectedValue(new Error("buffer boom"));
    const { response } = makeFakeResponse({ contentType: "application/wasm" });

    const factory = ({ instantiateWasm }: {
      instantiateWasm?: (
        imports: WebAssembly.Imports,
        receiveInstance: (instance: WebAssembly.Instance, module?: WebAssembly.Module) => void,
      ) => WebAssembly.Exports | Record<string, never>;
    }) => {
      instantiateWasm?.({}, () => undefined);
      return new Promise(() => undefined);
    };

    await expect(instantiateStudioOcctFactory(factory, response, "/occt.wasm"))
      .rejects.toThrow("buffer boom");
  });

  it("rejects the factory race cleanly if receiveInstance throws synchronously", async () => {
    vi.spyOn(WebAssembly, "instantiateStreaming").mockResolvedValue(FAKE_RESULT);
    const { response } = makeFakeResponse({ contentType: "application/wasm" });

    const factory = ({ instantiateWasm }: {
      instantiateWasm?: (
        imports: WebAssembly.Imports,
        receiveInstance: (instance: WebAssembly.Instance, module?: WebAssembly.Module) => void,
      ) => WebAssembly.Exports | Record<string, never>;
    }) => {
      instantiateWasm?.({}, () => {
        throw new Error("receive boom");
      });
      return new Promise(() => undefined);
    };

    await expect(instantiateStudioOcctFactory(factory, response, "/occt.wasm"))
      .rejects.toThrow("receive boom");
  });
});
