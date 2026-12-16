/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { createStudioWasm64ExtendedSuiteFromBytes } from "./wasm64-extended-suite-loader";
import {
  setOffice2dPhysicsWasm64Runtime,
  stepOffice2dPhysicsWorld,
  type Office2dPhysicsWorldState,
} from "../../virtual-space/office2d-workspace/office2d-physics-and-audio-engine";
import {
  computeSpatialAudioAndProximity,
  setSpatialAudioWasm64Runtime,
} from "../../virtual-space/office2d-workspace/office2d-spatial-audio-occlusion";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../../../..");
const PUBLIC_WASM_DIR = path.join(REPO_ROOT, "apps/web/public/wasm");

function readWasmFile(fileName: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(PUBLIC_WASM_DIR, fileName)));
}

describe("Virtual Space + Ring Slab + OBB/Spatial Hash WASM64 패리티 검증", () => {
  it("memory64와 wasm32 확장 스위트에서 Ring Slab · 배치 OBB · 경로 보간 · 공간 해시 · Office2D가 0-diff로 일치한다", async () => {
    const extMem64 = readWasmFile("studio-wasm64-extended-suite-memory64.wasm");
    const extWasm32 = readWasmFile("studio-wasm64-extended-suite.wasm");

    const suite64 = await createStudioWasm64ExtendedSuiteFromBytes(extMem64);
    const suite32 = await createStudioWasm64ExtendedSuiteFromBytes(extWasm32);

    try {
      const slab64 = suite64.virtualSpaceSim.allocSlab(256, 16);
      const slab32 = suite32.virtualSpaceSim.allocSlab(256, 16);
      expect(slab64).toBeGreaterThan(0);
      expect(slab32).toBeGreaterThan(0);
      expect(suite64.virtualSpaceSim.slabArenaUsedBytes()).toBeGreaterThanOrEqual(256);
      suite64.virtualSpaceSim.resetSlabArena();
      suite32.virtualSpaceSim.resetSlabArena();
      expect(suite64.virtualSpaceSim.slabArenaUsedBytes()).toBe(0);

      const s45 = Math.SQRT1_2;
      const trsIn = new Float32Array([0, 2, 0, 0, s45, 0, s45, 1, 1, 1, 0.25, 2, 0, 0, 0, 0, 1, 1, 1, 1]);
      const heIn = new Float32Array([0.4, 0.9, 0.3, 0.4, 0.9, 0.3]);
      const obb64 = suite64.virtualSpaceSim.batchBoneTransformObb3d({
        transformsTrsSoa: trsIn,
        halfExtentsSoa: heIn,
        count: 2,
        snapGround: true,
        useSlabArena: true,
      });
      const obb32 = suite32.virtualSpaceSim.batchBoneTransformObb3d({
        transformsTrsSoa: trsIn,
        halfExtentsSoa: heIn,
        count: 2,
        snapGround: true,
      });
      expect(obb64.overlappingCount).toBe(1);
      expect(obb64.overlappingCount).toBe(obb32.overlappingCount);
      expect(Array.from(obb64.matrices4x4)).toEqual(Array.from(obb32.matrices4x4));

      const stroke64 = suite64.virtualSpaceSim.interpolateStrokePath2d(
        new Float32Array([0, 0, 10, 5, 20, 0]),
        3,
        4,
      );
      const stroke32 = suite32.virtualSpaceSim.interpolateStrokePath2d(
        new Float32Array([0, 0, 10, 5, 20, 0]),
        3,
        4,
      );
      expect(stroke64.writtenPoints).toBe(9);
      expect(Array.from(stroke64.pointsXy)).toEqual(Array.from(stroke32.pointsXy));

      const hit64 = suite64.virtualSpaceSim.spatialHashHitTest2d(stroke64.pointsXy, 9, 10, 5, 2.5, 4.0, 4);
      const hit32 = suite32.virtualSpaceSim.spatialHashHitTest2d(stroke32.pointsXy, 9, 10, 5, 2.5, 4.0, 4);
      expect(hit64.length).toBeGreaterThan(0);
      expect(Array.from(hit64)).toEqual(Array.from(hit32));

      setOffice2dPhysicsWasm64Runtime(suite64);
      const world: Office2dPhysicsWorldState = {
        width: 960,
        height: 560,
        avatar: {
          id: "me",
          x: 100,
          y: 100,
          vx: 0,
          vy: 0,
          radius: 15,
          maxSpeed: 235,
          privateRoomId: null,
        },
        props: [
          {
            id: "prop-1",
            kind: "swivel-chair",
            labelKo: "의자",
            x: 124,
            y: 100,
            vx: 0,
            vy: 0,
            radius: 12,
            mass: 1,
            restitution: 0.4,
            friction: 0.3,
            linearDamping: 0.3,
            homeX: 124,
            homeY: 100,
          },
        ],
        walls: [{ id: "wall-1", minX: 180, minY: 40, maxX: 200, maxY: 220, blocksMovement: true, acousticAttenuationDb: 1 }],
        privateRooms: [],
      };
      const stepRes = stepOffice2dPhysicsWorld(world, {
        inputX: 1,
        inputY: 0,
        sprint: false,
        dtSec: 0.05,
      });
      expect(stepRes.pushedPropIds).toContain("prop-1");

      setSpatialAudioWasm64Runtime(suite64);
      const audioRes = computeSpatialAudioAndProximity({
        listener: { id: "me", x: 100, y: 100, privateRoomId: null },
        peers: [{ id: "peer-a", x: 300, y: 100, privateRoomId: null }],
        walls: [{ id: "wall-1", minX: 200, minY: 40, maxX: 220, maxY: 180, blocksMovement: true, acousticAttenuationDb: 12 }],
        privateRooms: [],
        talkRadiusPx: 260,
        maxHearRadiusPx: 600,
        cellSizePx: 160,
      });
      expect(audioRes.peers.find((p) => p.peerId === "peer-a")?.wallOcclusionCount).toBe(1);
    } finally {
      setOffice2dPhysicsWasm64Runtime(null);
      setSpatialAudioWasm64Runtime(null);
      suite64.dispose();
      suite32.dispose();
    }
  });
});
