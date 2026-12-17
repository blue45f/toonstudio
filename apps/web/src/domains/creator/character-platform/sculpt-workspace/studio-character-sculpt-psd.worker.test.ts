import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHARACTER_PSD_WORKER_VERSION, isCharacterPsdHeader, isCharacterPsdWorkerResponse } from "./character-sculpt-psd-worker-protocol";

import type { CharacterPsdWorkerRequest, CharacterPsdWorkerResponse } from "./character-sculpt-psd-worker-protocol";

let receive: (event: MessageEvent<unknown>) => void;
let output: CharacterPsdWorkerResponse[];
beforeEach(async () => {
  vi.resetModules();
  output = [];
  vi.stubGlobal("self", {
    addEventListener: (_type: string, listener: typeof receive) => { receive = listener; },
    postMessage: (value: CharacterPsdWorkerResponse) => { output.push(value); },
  });
  // This imports the real Worker entry and real ag-psd assembly, with no DOM/ImageData initializer.
  await import("./studio-character-sculpt-psd.worker");
});
afterEach(() => { vi.unstubAllGlobals(); });
function request(): CharacterPsdWorkerRequest {
  return { version: CHARACTER_PSD_WORKER_VERSION, kind: "assemble", requestId: 42, title: "worker",
    passes: [{ id: "beauty", width: 4, height: 1, rgba: new Uint8ClampedArray([
      30, 50, 70, 255, 80, 90, 100, 128, 0, 0, 0, 0, 0, 0, 0, 0,
    ]) }], skipped: [] };
}
function send(data: unknown) { receive({ data } as MessageEvent<unknown>); }

describe("actual character PSD Worker entry", () => {
  it("assembles one RGB8 PSD without a DOM canvas and ignores additional requests", async () => {
    expect(output).toEqual([{ version: CHARACTER_PSD_WORKER_VERSION, kind: "ready" }]);
    send(request());
    expect(output).toHaveLength(2);
    const result = output[1]!;
    expect(isCharacterPsdWorkerResponse(result)).toBe(true);
    expect(result.kind).toBe("result");
    if (result.kind !== "result") throw new Error("missing PSD");
    expect(result.requestId).toBe(42);
    expect(isCharacterPsdHeader(new Uint8Array(await result.blob.slice(0, 26).arrayBuffer()), 4, 1)).toBe(true);
    expect(result.receipt.layerNames).toContain("미리보기 (Beauty)");
    send(request());
    expect(output).toHaveLength(2);
  });
  it("rejects malformed requests before PSD assembly", () => {
    send({ ...request(), version: 0 });
    expect(output[1]).toMatchObject({ kind: "error", code: "protocol" });
  });
  it("returns a bounded error when no actual layer can be assembled", () => {
    const input = request();
    send({ ...input, passes: [{ ...input.passes[0], id: "mask-skin", rgba: new Uint8ClampedArray(16) }] });
    expect(output[1]).toEqual({ version: CHARACTER_PSD_WORKER_VERSION, kind: "error", requestId: 42, code: "assembly-failed" });
  });
  it("assembles G03 ink layers into the 3D pen group, one named child per layer", () => {
    send({ ...request(), inkLayers: [{
      left: 1, top: 0, width: 2, height: 1, rgba: new Uint8ClampedArray([200, 40, 40, 255, 200, 40, 40, 128]),
      name: "얼굴 선", opacity: 0.5, hidden: false,
    }] });
    const result = output[1];
    expect(result?.kind).toBe("result");
    if (result?.kind !== "result") throw new Error("missing PSD");
    expect(result.receipt.layerNames.slice(0, 3)).toEqual(["선화", "3D 펜선", "얼굴 선"]);
  });
});
