import {
  StudioBg3dGpuVisibilityCuller, buildHiZPyramid, createLookAtMatrix, createPerspectiveMatrixWebGpu, multiplyMat4,
} from "../../bg3d/studio-bg3d-gpu-visibility-culler";
import { dispatchStudioBg3dLiveInkWebGpuCompute } from "../../bg3d/studio-bg3d-webgpu-live-ink-compute";
import { dispatchStudioBg3dPrefixSumCompactionWebGpu } from "../../bg3d/studio-bg3d-webgpu-prefix-sum-compaction";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../../contracts/studio-bg3d-scene-document";
import { dispatchVrmSkinMorphCompute } from "../../vrm/studio-vrm-webgpu-skin-morph-compute";

import type { StudioWebGpuSoakBufferLike, StudioWebGpuSoakFrameStep } from "./studio-webgpu-soak-and-loss-harness";

function createRigidDualQuat(rot: readonly [number, number, number, number], trans: readonly [number, number, number]): readonly number[] {
  const [rx, ry, rz, rw] = rot; const [tx, ty, tz] = trans;
  return [rx, ry, rz, rw, 0.5 * (tx * rw + ty * rz - tz * ry), 0.5 * (ty * rw + tz * rx - tx * rz), 0.5 * (tz * rw + tx * ry - ty * rx), 0.5 * (-tx * rx - ty * ry - tz * rz)];
}

/** 동시에 진행되는 검증끼리 가시성 플래그와 모프 가중치를 공유하지 않도록 실행마다 입력을 만든다. */
export function buildDefaultStudioWebGpuSoakSteps(readback: boolean): readonly StudioWebGpuSoakFrameStep[] {
  const elemCount = 256;
  const visibilityFlags = new Uint32Array(elemCount);
  const instanceIds = Uint32Array.from({ length: elemCount }, (_, i) => 1000 + i);
  const drawTemplate = Object.freeze({ indexCount: 36, firstIndex: 0, baseVertex: 0, firstInstance: 0 });

  const culler = new StudioBg3dGpuVisibilityCuller();
  const cullObjects = Array.from({ length: 64 }, (_, i) => {
    const gx = (i % 8) - 3.5; const gz = Math.floor(i / 8) - 3.5;
    return {
      id: `soak-obj-${i}`, instanceId: i, materialGroupId: i % 4, indexCount: 36,
      boundsMin: [gx * 1.5 - 0.4, 0, gz * 1.5 - 0.4] as readonly [number, number, number],
      boundsMax: [gx * 1.5 + 0.4, 1.2, gz * 1.5 + 0.4] as readonly [number, number, number],
    };
  });
  const projMatrix = createPerspectiveMatrixWebGpu(Math.PI / 3, 16 / 9, 0.1, 200);
  const hiZPyramid = buildHiZPyramid(new Float32Array(16 * 16).fill(1), 16, 16);

  const gWidth = 16; const gHeight = 16; const pixelCount = gWidth * gHeight;
  const colorRgba = new Uint8Array(pixelCount * 4); const depth = new Float32Array(pixelCount); const normalRgba = new Uint8Array(pixelCount * 4);
  for (let i = 0; i < pixelCount; i += 1) {
    const x = i % gWidth; const y = Math.floor(i / gWidth); const inside = x >= 4 && x < 12 && y >= 4 && y < 12;
    colorRgba[i * 4] = inside ? 210 : 48; colorRgba[i * 4 + 1] = inside ? 164 : 64; colorRgba[i * 4 + 2] = inside ? 132 : 96; colorRgba[i * 4 + 3] = 255;
    depth[i] = inside ? 0.35 : 0.92;
    normalRgba[i * 4] = inside ? 200 : 128; normalRgba[i * 4 + 1] = inside ? 140 : 128; normalRgba[i * 4 + 2] = 255; normalRgba[i * 4 + 3] = 255;
  }
  const gbuffer = Object.freeze({ width: gWidth, height: gHeight, colorRgba, depth, normalRgba });
  const baseLine = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line;
  const baseTone = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone;

  const vertCount = 128; const targetCount = 24; const activeTargets = 16;
  const basePositions = new Float32Array(vertCount * 3); const baseNormals = new Float32Array(vertCount * 3);
  const skinJoints = new Uint16Array(vertCount * 4); const skinWeights = new Float32Array(vertCount * 4);
  for (let v = 0; v < vertCount; v += 1) {
    basePositions[v * 3] = ((v % 16) - 8) * 0.03; basePositions[v * 3 + 1] = Math.floor(v / 16) * 0.04; baseNormals[v * 3 + 2] = 1;
    skinJoints.set([0, 1, 2, 3], v * 4); skinWeights.set([0.5, 0.3, 0.15, 0.05], v * 4);
  }
  const morphTargetDeltas = new Float32Array(targetCount * vertCount * 3);
  for (let i = 0; i < morphTargetDeltas.length; i += 1) morphTargetDeltas[i] = ((i % 7) - 3) * 0.001;
  const morphWeights = new Float32Array(targetCount);
  const boneMatrices = new Float32Array([
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.08, 0.12, 0, 1,
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -0.05, 0.09, 0.04, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.04, 0.07, 1,
  ]);
  const s = Math.sin(Math.PI / 10); const c = Math.cos(Math.PI / 10);
  const boneDualQuats = new Float32Array([
    ...createRigidDualQuat([0, 0, 0, 1], [0, 0, 0]), ...createRigidDualQuat([0, s, 0, c], [0.08, 0.12, 0]),
    ...createRigidDualQuat([s, 0, 0, c], [-0.05, 0.09, 0.04]), ...createRigidDualQuat([0, 0, s, c], [0, -0.04, 0.07]),
  ]);

  return Object.freeze([
    {
      name: "prefix-sum-compaction",
      async run({ device, frameIndex }) {
        for (let i = 0; i < elemCount; i += 1) visibilityFlags[i] = (i + frameIndex) % 3 !== 0 ? 1 : 0;
        const prefixDevice = device as unknown as Parameters<typeof dispatchStudioBg3dPrefixSumCompactionWebGpu<StudioWebGpuSoakBufferLike>>[0]["device"];
        const res = await dispatchStudioBg3dPrefixSumCompactionWebGpu({
          device: prefixDevice, visibilityFlags, instanceIds, drawTemplate, readback, useDevicePool: true, label: "soak-prefix-sum",
        });
        if (res.status !== "dispatched") throw new Error(`prefix-sum-compaction 실패: ${res.messageKo}`);
      },
    },
    {
      name: "hiz-visibility-cull",
      async run({ device, frameIndex }) {
        const theta = frameIndex * 0.025;
        const cameraPosition: readonly [number, number, number] = [Math.sin(theta) * 14, 5, Math.cos(theta) * 14];
        const viewProjectionMatrix = multiplyMat4(projMatrix, createLookAtMatrix(cameraPosition, [0, 0.5, 0], [0, 1, 0]));
        const res = await culler.cullAsync(cullObjects, {
          viewProjectionMatrix, cameraPosition, targetPosition: [0, 0.5, 0], hiZPyramid,
          requestedBackend: "webgpu-compute", device, useDevicePool: true, usePrefixSumCompaction: false, label: "soak-hiz-cull",
        });
        if (res.status !== "ok") throw new Error(`hiz-visibility-cull 실패: ${res.failureReasonKo ?? res.status}`);
      },
    },
    {
      name: "live-ink-gbuffer",
      async run({ device, frameIndex }) {
        const liveInkDevice = device as unknown as Parameters<typeof dispatchStudioBg3dLiveInkWebGpuCompute>[0]["device"];
        const res = await dispatchStudioBg3dLiveInkWebGpuCompute({
          device: liveInkDevice, gbuffer, line: baseLine, tone: baseTone,
          giFog: { enabled: true, characterDepthPlane01: 0.25 + (frameIndex % 20) * 0.02 },
          readback, useDevicePool: true, label: "soak-live-ink",
        });
        if (res.status !== "dispatched") throw new Error(`live-ink-gbuffer 실패: ${res.messageKo}`);
      },
    },
    {
      name: "vrm-morph-dqs",
      async run({ device, frameIndex }) {
        for (let t = 0; t < targetCount; t += 1) morphWeights[t] = t < activeTargets ? 0.15 + 0.5 * (((frameIndex + t) % 7) / 6) : 0;
        const res = await dispatchVrmSkinMorphCompute({
          basePositions, baseNormals, morphTargetDeltas, morphWeights, skinJoints, skinWeights,
          boneMatrices, boneDualQuats, skinMode: "dqs", requestedBackend: "webgpu-compute",
          device, useDevicePool: true, label: "soak-vrm-morph-dqs",
        });
        if (res.status !== "ok") throw new Error(`vrm-morph-dqs 실패: ${res.failureReasonKo ?? res.status}`);
      },
    },
  ]);
}
