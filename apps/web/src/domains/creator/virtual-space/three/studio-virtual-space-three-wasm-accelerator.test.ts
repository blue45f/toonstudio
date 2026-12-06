import { readFileSync } from "node:fs";
import path from "node:path";

import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { loadStudioWasm64ExtendedSuiteRuntime } from "../../wasm64-runtime-bridge/wasm64-extended-suite-loader";
import {
  applyStudioThreeFrameWasmAcceleration,
  createStudioThreeWasmStageAccelerator,
} from "./studio-virtual-space-three-wasm-accelerator";
import { createStylized3DCharacterNode } from "./studio-virtual-space-three-scene";

describe("가상 스튜디오 3D WASM64 가속기 (절두체 컬링 + 구 충돌 해소 + JS 폴백)", () => {
  it("WASM 미로드 시 순수 JS 절두체 컬링과 정적 소품(invMass=0) 대비 아바타 분리 폴백을 수행한다", () => {
    const accel = createStudioThreeWasmStageAccelerator({ loadRuntime: async () => null });
    expect(accel.isWasmReady()).toBe(false);

    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 100);
    camera.position.set(0, 4, 12);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const viewProj = new Float32Array(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements);

    // 0: 카메라 전방 (보여야 함), 1: 카메라 뒤쪽 (컬링되어야 함), 2: 원거리 초과 (컬링)
    const aabbs = new Float32Array([
      -0.5, 0, -0.5, 0.5, 1.8, 0.5, 0,
      -0.5, 0, 24.5, 0.5, 1.8, 25.5, 0,
      -0.5, 0, -90.5, 0.5, 1.8, -89.5, 0,
    ]);
    const culled = accel.cullSceneEntities({
      viewProj,
      cameraPos: [0, 4, 12],
      lodDistances: [15, 30, 60],
      aabbs,
    });
    expect(culled.backend).toBe("js-fallback");
    expect(Array.from(culled.visibleIndices)).toEqual([0]);
    expect(culled.frustumCulledCount).toBe(2);

    // 정적 소품(invMass=0, 원점) vs 겹친 아바타(invMass=1.0, (0.2,0,0))
    const spheres = new Float32Array([
      0, 0, 0, 0.8, 0,
      0.2, 0, 0, 0.5, 1.0,
    ]);
    const resolved = accel.resolveAvatarPropOverlaps(spheres, { iterations: 4, relaxation: 0.85 });
    expect(resolved.backend).toBe("js-fallback");
    expect(resolved.resolvedPairs).toBeGreaterThan(0);
    expect(resolved.spheres[0]).toBe(0); // 정적 소품 고정
    expect(resolved.spheres[5]).toBeGreaterThan(0.5); // 아바타 밀려남
  });

  it("동적 로더로 실물 Rust WASM64 스위트가 연결되면 wasm64 백엔드로 절두체/Hi-Z 컬링과 구 충돌을 가속한다", async () => {
    const wasmFile = readFileSync(path.resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-extended-suite.wasm"));
    const accel = createStudioThreeWasmStageAccelerator({
      loadRuntime: async () =>
        loadStudioWasm64ExtendedSuiteRuntime({
          wasmBytes: new Uint8Array(wasmFile.buffer.slice(wasmFile.byteOffset, wasmFile.byteOffset + wasmFile.byteLength)),
        }),
    });
    const ready = await accel.warmUp();
    expect(ready).toBe(true);
    expect(accel.isWasmReady()).toBe(true);

    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 100);
    camera.position.set(0, 3, 10);
    camera.lookAt(0, 1, 0);
    const selfNode = createStylized3DCharacterNode("self", 0x4f46e5, true);
    selfNode.group.position.set(0.1, 0, 0);
    const visibleNpc = createStylized3DCharacterNode("npc-near", 0x6366f1, false);
    visibleNpc.group.position.set(0.25, 0, 0);
    const behindNpc = createStylized3DCharacterNode("npc-behind", 0x6366f1, false);
    behindNpc.group.position.set(0, 0, 26);

    const propsGroup = new THREE.Group();
    const tableProp = new THREE.Object3D();
    tableProp.position.set(0, 0, 0);
    propsGroup.add(tableProp);

    const actorNodes = new Map([
      ["self", selfNode],
      ["npc-near", visibleNpc],
      ["npc-behind", behindNpc],
    ]);

    const telemetry = applyStudioThreeFrameWasmAcceleration({
      accelerator: accel,
      camera,
      actorNodes,
      propsGroup,
      activeIsHeroScene: false,
    });

    expect(telemetry.backend).toBe("wasm64");
    expect(visibleNpc.group.visible).toBe(true);
    expect(behindNpc.group.visible).toBe(false);
    expect(telemetry.resolvedOverlapPairs).toBeGreaterThan(0);
    expect(Math.hypot(selfNode.group.position.x, selfNode.group.position.z)).toBeGreaterThan(0.25);

    // 시야를 벗어났던 액터가 복원 플래그 후 재진입하면 다시 표시된다.
    behindNpc.group.visible = true;
    behindNpc.group.position.set(0.5, 0, 0);
    const reentry = applyStudioThreeFrameWasmAcceleration({
      accelerator: accel,
      camera,
      actorNodes,
      propsGroup,
      activeIsHeroScene: false,
    });
    expect(reentry.visibleActors).toBeGreaterThanOrEqual(2);
    expect(reentry.frustumCulled).toBe(0);
    expect(behindNpc.group.visible).toBe(true);

    accel.dispose();
  });
});
