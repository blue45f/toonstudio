import { describe, expect, it } from "vitest";

import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  REF_POSE_LIMITATION_NOTICE_KO,
  REF_POSE_TTL_MS,
  consumeRefPoseOverlay,
  deleteUserPosePreset,
  listUserPosePresets,
  saveUserPosePreset,
  stageRefPoseOverlay,
} from "./user-pose-preset-store";

const VALID_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SAMPLE_UUID = "123e4567-e89b-42d3-a456-426614174000";
const SAMPLE_HASH = `sha256:${"b".repeat(64)}`;

function makeKvStore(): StudioAsyncKeyValueStore {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(key) ?? null; },
    async set(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
    async listKeys() { return [...map.keys()]; },
  };
}

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k) { return map.get(k) ?? null; },
    key(i) { return [...map.keys()][i] ?? null; },
    removeItem(k) { map.delete(k); },
    setItem(k, v) { map.set(k, v); },
  };
}

function rights() {
  return createPanelImportRights({
    confirmed: true,
    attestedAt: "2026-12-28T00:00:00.000Z",
    source: { fileName: "pose.png", mimeType: "image/png", sizeBytes: 120, width: 100, height: 200, sha256: "b".repeat(64) },
  });
}

describe("user-pose-preset-store", () => {
  it("사용자 포즈 프리셋 CRUD 및 입력 정제를 수행한다", async () => {
    const store = makeKvStore();
    await expect(saveUserPosePreset({
      name: "   ",
      cameraLensId: "standard-35mm-dialogue",
      cameraFovDeg: 42,
      shotId: "bust",
      jointSolverId: "com-gravity-balance",
      bodyPresetId: "neutral",
      expressionId: "calm",
      lightingMoodId: "morning-sun",
      handGripId: "open-hand",
    }, store)).rejects.toThrow(/이름/);

    const saved = await saveUserPosePreset({
      id: "pose-1",
      name: "옥상 전투",
      cameraLensId: "manga-18mm-foreshorten",
      cameraFovDeg: 999,
      shotId: "full",
      jointSolverId: "clavicle-auto-twist",
      posePresetId: "action-jump",
      bodyPresetId: "tall",
      expressionId: "angry",
      lightingMoodId: "sunset",
      handGripId: "fist",
      bodyParams: { heightCm: 178, bad: Number.NaN },
      refOverlayHash: SAMPLE_HASH,
      now: () => 1_000,
    }, store);

    expect(saved.cameraFovDeg).toBe(120);
    expect(saved.bodyParams).toEqual({ heightCm: 178 });
    expect(await listUserPosePresets(store)).toHaveLength(1);
    expect(await deleteUserPosePreset("pose-1", store)).toBe(true);
    expect(await listUserPosePresets(store)).toHaveLength(0);
  });

  it("?refPose= 핸드오프는 단일 소비되며 5분 TTL 이후 자동 만료된다", () => {
    const storage = makeStorage();
    const staged = stageRefPoseOverlay(storage, {
      name: "주인공 참고",
      pngDataUrl: VALID_PNG,
      width: 64,
      height: 128,
      contentHash: SAMPLE_HASH,
      sourceRights: rights(),
      now: () => 10_000,
      generateId: () => SAMPLE_UUID,
    });
    expect(staged.href).toBe(`/studio/poser?refPose=${SAMPLE_UUID}`);
    expect(staged.expiresAt).toBe(10_000 + REF_POSE_TTL_MS);

    const first = consumeRefPoseOverlay(storage, SAMPLE_UUID, 10_001);
    expect(first?.name).toBe("주인공 참고");
    expect(first?.limitationKo).toBe(REF_POSE_LIMITATION_NOTICE_KO);
    expect(consumeRefPoseOverlay(storage, SAMPLE_UUID, 10_002)).toBeNull();

    // 만료 케이스
    stageRefPoseOverlay(storage, {
      name: "만료 테스트",
      pngDataUrl: VALID_PNG,
      width: 64,
      height: 64,
      contentHash: SAMPLE_HASH,
      sourceRights: rights(),
      now: () => 10_000,
      generateId: () => SAMPLE_UUID,
    });
    expect(consumeRefPoseOverlay(storage, SAMPLE_UUID, 10_000 + REF_POSE_TTL_MS)).toBeNull();
    expect(storage.length).toBe(0);
  });

  it("권리 미확인·SVG·4096px 초과 참고 오버레이는 거부한다", () => {
    const storage = makeStorage();
    expect(() => stageRefPoseOverlay(storage, {
      name: "미확인",
      pngDataUrl: VALID_PNG,
      width: 64,
      height: 64,
      contentHash: SAMPLE_HASH,
      sourceRights: { ...rights(), confirmed: false },
      generateId: () => SAMPLE_UUID,
    })).toThrow(/권리/);

    expect(() => stageRefPoseOverlay(storage, {
      name: "과대",
      pngDataUrl: VALID_PNG,
      width: 5000,
      height: 64,
      contentHash: SAMPLE_HASH,
      sourceRights: rights(),
      generateId: () => SAMPLE_UUID,
    })).toThrow(/4096/);
  });
});
