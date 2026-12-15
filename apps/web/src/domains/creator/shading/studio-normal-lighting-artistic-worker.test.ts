import { describe, expect, it, vi } from "vitest";

import { renderStudioMultiLightSurfaceCpuOracle } from "../workspace/multi-light-surface-provider";
import { installStudioMultiLightSurfaceWorkerHost } from "../studio-multi-light-surface-worker-host";
import { snapshotStudioMultiLightSurfaceWorkerOutboundMessage, snapshotStudioMultiLightSurfaceWorkerRequest } from "../studio-multi-light-surface-worker-protocol";
import { sha256HexPortable } from "../studio-sha256";
import { createNormalLightingLight, DEFAULT_NORMAL_LIGHTING, normalLightingNormalMap, normalLightingRecipe, normalLightingSource } from "./studio-normal-lighting";

import type { StudioMultiLightSurfaceWorkerHostScope } from "../studio-multi-light-surface-worker-host";
import type { StudioMultiLightSurfaceWorkerOutboundMessage } from "../studio-multi-light-surface-worker-protocol";
import type { NormalLightingLight } from "./studio-normal-lighting";

function request(kind: NormalLightingLight["kind"] = "directional") {
  const source = { width: 2, height: 1, data: new Uint8ClampedArray([80, 120, 170, 255, 40, 60, 90, 127]) };
  return {
    deviceEpoch: 1, requestSequence: 1,
    source: normalLightingSource(source),
    normalMap: normalLightingNormalMap(source, { ...source, data: new Uint8ClampedArray([128, 128, 255, 255, 238, 128, 191, 255]) }, "opengl"),
    recipe: normalLightingRecipe({ ...DEFAULT_NORMAL_LIGHTING, ambient: 0,
      lights: [{ ...createNormalLightingLight("rear"), kind, elevation: -60, height: -65, cone: 85, backlightStrength: 0.6, rimStrength: 0.8, rimPower: 3 }] }, 2, 1, true),
  };
}

describe("후면광·림광의 워커 메시지와 실제 호스트 실행", () => {
  it.each(["directional", "point", "spot"] as const)("%s 효과가 복제·전송·호스트 계산·결과 검증을 통과한다", async (kind) => {
    const original = request(kind), snapshot = snapshotStudioMultiLightSurfaceWorkerRequest(original);
    expect(snapshot.ok).toBe(true);
    if (!snapshot.ok) throw new Error(snapshot.reason);
    expect(snapshot.request.recipe.lights[0]?.artistic).toEqual(original.recipe.lights[0]?.artistic);
    expect(snapshot.request.recipe.lights[0]?.artistic).not.toBe(original.recipe.lights[0]?.artistic);
    const messages: StudioMultiLightSurfaceWorkerOutboundMessage[] = [];
    const listeners = new Set<Parameters<StudioMultiLightSurfaceWorkerHostScope["addEventListener"]>[1]>();
    const host = installStudioMultiLightSurfaceWorkerHost({
      postMessage(message) { messages.push(message); },
      addEventListener(_type, listener) { listeners.add(listener); },
      removeEventListener(_type, listener) { listeners.delete(listener); },
    });
    try {
      for (const listener of listeners) listener({ data: { type: "studio-multi-light-surface/execute", version: 1, requestId: 1, request: snapshot.request } });
      await vi.waitFor(() => expect(messages.some((message) => message.type === "studio-multi-light-surface/result")).toBe(true));
      const result = messages.find((message) => message.type === "studio-multi-light-surface/result");
      if (!result || result.type !== "studio-multi-light-surface/result" || result.result.status !== "completed") throw new Error("worker did not complete");
      expect(snapshotStudioMultiLightSurfaceWorkerOutboundMessage(result)).not.toBeNull();
      expect(result.result.receipt.output.data).toEqual(renderStudioMultiLightSurfaceCpuOracle({ recipe: original.recipe, source: original.source, normalMap: original.normalMap }).image.data);
      expect(result.result.receipt.recipeFingerprint).toBe(original.recipe.fingerprint);
    } finally { host.dispose(); }
    expect(listeners.size).toBe(0);
  });
  it.each([
    { backlightStrength: 3, rimStrength: 1, rimPower: 4 },
    { backlightStrength: 0, rimStrength: 1, rimPower: -1 },
    { backlightStrength: 0, rimStrength: 1, rimPower: 4, extra: true },
  ])("맞는 hash를 붙인 잘못된 효과도 워커 경계에서 거절한다", (artistic) => {
    const original = request();
    const { fingerprint: _hash, ...payload } = original.recipe;
    const forged = { ...payload, lights: payload.lights.map((light) => ({ ...light, artistic })) };
    const fingerprint = "sha256:" + sha256HexPortable(new TextEncoder().encode(JSON.stringify(forged)));
    expect(snapshotStudioMultiLightSurfaceWorkerRequest({ ...original, recipe: { ...forged, fingerprint } }).ok).toBe(false);
  });
});
