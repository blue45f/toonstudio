// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { persistSession } from "@/platform/auth-session-bridge";
import { studioPoseRowKey } from "../workspace/studio-private-pose-row";
import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import { canonicalizeStudioMannequinHands } from "../scene-3d/studio-mannequin-poses";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  REF_POSE_LIMITATION_NOTICE_KO,
  REF_POSE_TTL_MS,
  USER_POSE_PRESETS_KEY,
  consumeRefPoseOverlay,
  deleteUserPosePreset,
  isStoredUserPosePresetCurrent,
  listUserPosePresets,
  saveUserPosePreset,
  stageRefPoseOverlay,
  type UserPosePresetStore,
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
  };
}

const REF_KEY = `toonstudio:reverse-kit:ref-pose/null:${SAMPLE_UUID}`;

function overlayInput() {
  return {
    name: "주인공 참고",
    pngDataUrl: VALID_PNG,
    width: 64,
    height: 128,
    contentHash: SAMPLE_HASH,
    sourceRights: rights(),
    now: () => 10_000,
    generateId: () => SAMPLE_UUID,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  persistSession(null);
  sessionStorage.clear();
  localStorage.clear();
});

function rights() {
  return createPanelImportRights({
    confirmed: true,
    attestedAt: "2026-12-28T00:00:00.000Z",
    source: { fileName: "pose.png", mimeType: "image/png", sizeBytes: 120, width: 100, height: 200, sha256: "b".repeat(64) },
  });
}

const authored = {
  id: "salute", name: "인사", note: "주연 등장", cameraLensId: "lens", cameraFovDeg: 42,
  shotId: "bust", jointSolverId: "solver", bodyPresetId: "neutral", expressionId: "calm",
  lightingMoodId: "morning-sun", handGripId: "open-hand", now: () => 1_000,
};

describe("user-pose-preset-store", () => {
  it("소유자 없는 이전 목록을 보존하며 비로그인·계정별 프리셋과 사진 전달을 분리한다", async () => {
    const store = makeKvStore();
    const legacy = JSON.stringify({ revision: 1, records: [{ ...authored, name: "소유자 미확인" }] });
    await store.set(USER_POSE_PRESETS_KEY, legacy);
    expect(await listUserPosePresets(store)).toEqual([]);
    await saveUserPosePreset({ ...authored, name: "비로그인" }, store);
    persistSession({ user: { id: "null" } });
    expect(await listUserPosePresets(store)).toEqual([]);
    const first = await saveUserPosePreset(authored, store);
    const staged = stageRefPoseOverlay(overlayInput());
    persistSession({ user: { id: "other" } });
    expect(await listUserPosePresets(store)).toEqual([]);
    expect(await deleteUserPosePreset(authored.id, store)).toBe(false);
    expect(consumeRefPoseOverlay(staged.id, 10_001)).toBeNull();
    const second = await saveUserPosePreset({ ...authored, name: "다른 인사" }, store);
    expect(await listUserPosePresets(store)).toEqual([second]);
    persistSession({ user: { id: "null" } });
    expect(await listUserPosePresets(store)).toEqual([first]);
    expect(consumeRefPoseOverlay(staged.id, 10_002)?.name).toBe("주인공 참고");
    persistSession(null);
    expect((await listUserPosePresets(store)).map(item => item.name)).toEqual(["비로그인"]);
    expect(await store.get(USER_POSE_PRESETS_KEY)).toBe(legacy);
  });

  it("다른 창이 같은 ID를 교체하면 이전 항목의 복원과 CAS 재시도 삭제를 보류한다", async () => {
    const store = makeKvStore();
    const first = await saveUserPosePreset(authored, store);
    const competing: UserPosePresetStore = {
      ...store,
      async kvCompareAndSet(_namespace, key) {
        expect(key).toBe(studioPoseRowKey(USER_POSE_PRESETS_KEY));
        await saveUserPosePreset({ ...authored, name: "교체한 자세" }, store);
        return false;
      },
    };
    expect(await isStoredUserPosePresetCurrent(first, store)).toBe(true);
    await expect(deleteUserPosePreset(first.id, competing, first)).rejects.toMatchObject({ code: "conflict" });
    expect(await isStoredUserPosePresetCurrent(first, store)).toBe(false);
    expect((await listUserPosePresets(store))[0]?.name).toBe("교체한 자세");
  });

  it("읽기 대기 중 사용자 전환이 있으면 같은 계정으로 돌아와도 CAS를 보내지 않는다", async () => {
    persistSession({ user: { id: "artist" } });
    const cas = vi.fn(async () => true);
    const store: UserPosePresetStore = {
      ...makeKvStore(),
      async kvGet() {
        persistSession(null);
        persistSession({ user: { id: "artist" } });
        return null;
      },
      kvCompareAndSet: cas,
    };
    await expect(saveUserPosePreset(authored, store)).rejects.toMatchObject({ name: "AbortError" });
    await expect(listUserPosePresets(store)).rejects.toMatchObject({ name: "AbortError" });
    expect(cas).not.toHaveBeenCalled();
  });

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
      pose: { joints: { leftUpperArm: [0.3, -0.2, 0.5] }, pelvisOffset: [0.1, 0, 0] },
      hands: canonicalizeStudioMannequinHands({
        fingerPose: { left: { index: [15, 25, 37] }, right: { index: [55, 74, 91] } },
        leftSplayDeg: { index: 8 }, rightSplayDeg: { index: -9 },
      }),
      refOverlayHash: SAMPLE_HASH,
      now: () => 1_000,
    }, store);

    const catalog = await store.get(studioPoseRowKey(USER_POSE_PRESETS_KEY));
    expect(catalog).toContain(SAMPLE_HASH);
    expect(catalog).not.toContain("pngDataUrl");
    expect(catalog).not.toContain("sourceRights");
    expect(saved.cameraFovDeg).toBe(120);
    expect(saved.bodyParams).toEqual({ heightCm: 178 });
    const listed = await listUserPosePresets(store);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.pose?.joints.leftUpperArm?.[0]).toBeCloseTo(0.3);
    expect(listed[0]?.pose?.joints.leftUpperArm?.[1]).toBeCloseTo(-0.2);
    expect(listed[0]?.pose?.joints.leftUpperArm?.[2]).toBeCloseTo(0.5);
    expect(listed[0]?.pose?.pelvisOffset).toEqual([0.1, 0, 0]);
    expect(listed[0]?.hands).toMatchObject({
      fingerPose: { left: { index: [15, 25, 37] }, right: { index: [55, 74, 91] } },
      leftSplayDeg: { index: 8 }, rightSplayDeg: { index: -9 },
    });
    expect(listed[0]?.bodyParams).toEqual({ heightCm: 178 });
    expect(await deleteUserPosePreset("pose-1", store)).toBe(true);
    expect(await listUserPosePresets(store)).toHaveLength(0);
  });

  it("참고 이미지와 권리 기록은 탭에만 두고 URL에는 일회용 ID만 보낸다", () => {
    const input = overlayInput();
    const staged = stageRefPoseOverlay(input);
    expect(staged.href).toBe(`/studio/poser?refPose=${SAMPLE_UUID}`);
    expect(REF_POSE_TTL_MS).toBe(300_000);
    expect(staged.expiresAt).toBe(310_000);
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem(REF_KEY)).toContain(VALID_PNG);
    expect(localStorage.length).toBe(0);

    expect(consumeRefPoseOverlay(SAMPLE_UUID, staged.expiresAt - 1)).toMatchObject({
      name: input.name,
      pngDataUrl: VALID_PNG,
      sourceRights: input.sourceRights,
      limitationKo: REF_POSE_LIMITATION_NOTICE_KO,
    });
    expect(sessionStorage.getItem(REF_KEY)).toBeNull();
    expect(consumeRefPoseOverlay(SAMPLE_UUID, staged.expiresAt - 1)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("정확히 5분이 지나면 해당 슬롯만 삭제한다", () => {
    const staged = stageRefPoseOverlay(overlayInput());
    sessionStorage.setItem("unrelated", "keep");
    expect(consumeRefPoseOverlay(staged.id, staged.expiresAt)).toBeNull();
    expect(sessionStorage.getItem(REF_KEY)).toBeNull();
    expect(sessionStorage.getItem("unrelated")).toBe("keep");
  });

  it("다음 전달 전에 방치된 만료·손상 슬롯만 회수하고 유효한 전달은 보존한다", () => {
    const first = stageRefPoseOverlay(overlayInput());
    const active = stageRefPoseOverlay({
      ...overlayInput(),
      generateId: () => "223e4567-e89b-42d3-a456-426614174000",
      now: () => first.expiresAt - 1,
    });
    const brokenKey = "toonstudio:reverse-kit:ref-pose/null:323e4567-e89b-42d3-a456-426614174000";
    const otherKey = "toonstudio:reverse-kit:ref-pose:settings";
    sessionStorage.setItem(brokenKey, "{");
    sessionStorage.setItem(otherKey, "keep");

    const next = stageRefPoseOverlay({
      ...overlayInput(),
      generateId: () => "423e4567-e89b-42d3-a456-426614174000",
      now: () => first.expiresAt,
    });

    expect(sessionStorage.getItem(REF_KEY)).toBeNull();
    expect(sessionStorage.getItem(brokenKey)).toBeNull();
    expect(sessionStorage.getItem(otherKey)).toBe("keep");
    expect(consumeRefPoseOverlay(active.id, first.expiresAt)?.id).toBe(active.id);
    expect(consumeRefPoseOverlay(next.id, first.expiresAt)?.id).toBe(next.id);
    expect(localStorage.length).toBe(0);
  });

  it("전달 전 검사한 이미지 주소와 실제 저장하는 주소를 일치시킨다", () => {
    const staged = stageRefPoseOverlay({ ...overlayInput(), pngDataUrl: ` ${VALID_PNG} ` });
    expect(consumeRefPoseOverlay(staged.id, 10_001)?.pngDataUrl).toBe(VALID_PNG);
  });

  it("슬롯 삭제가 차단되면 이미지를 반환하지 않는다", () => {
    const staged = stageRefPoseOverlay(overlayInput());
    vi.spyOn(Storage.prototype, "removeItem").mockImplementationOnce(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(consumeRefPoseOverlay(staged.id, 10_001)).toBeNull();
    expect(consumeRefPoseOverlay(staged.id, 10_002)?.id).toBe(staged.id);
    expect(consumeRefPoseOverlay(staged.id, 10_003)).toBeNull();
  });

  it("세션 용량이 부족하면 전달 링크를 만들거나 영구 저장소로 옮기지 않는다", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(() => stageRefPoseOverlay(overlayInput())).toThrow("full");
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it("생성 시각이 잘못되면 기존 슬롯을 건드리지 않는다", () => {
    stageRefPoseOverlay(overlayInput());
    const original = sessionStorage.getItem(REF_KEY);
    for (const time of [-1, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
      expect(() => stageRefPoseOverlay({ ...overlayInput(), now: () => time })).toThrow();
      expect(sessionStorage.getItem(REF_KEY)).toBe(original);
    }
  });

  it.each([
    ["다른 전달 ID", { id: "223e4567-e89b-42d3-a456-426614174000" }],
    ["연장된 만료 시각", { expiresAt: 310_001 }],
    ["누락된 권리 기록", { sourceRights: null }],
    ["철회된 권리 확인", { sourceRights: { ...rights(), confirmed: false } }],
  ] as const)("잘못된 슬롯(%s)은 표시하지 않고 회수한다", (_, change) => {
    stageRefPoseOverlay(overlayInput());
    const raw = sessionStorage.getItem(REF_KEY);
    if (!raw) throw new Error("참고 이미지가 저장되지 않았어요.");
    sessionStorage.setItem(REF_KEY, JSON.stringify({ ...JSON.parse(raw), ...change }));
    expect(consumeRefPoseOverlay(SAMPLE_UUID, 10_001)).toBeNull();
    expect(sessionStorage.getItem(REF_KEY)).toBeNull();
  });

  it("세션 저장소가 차단돼도 영구 저장소로 우회하지 않는다", () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(() => stageRefPoseOverlay(overlayInput())).toThrow("blocked");
    expect(consumeRefPoseOverlay(SAMPLE_UUID, 10_001)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("권리 미확인·SVG·4096px 초과 참고 오버레이는 쓰기 전에 거부한다", () => {
    const input = overlayInput();
    expect(() => stageRefPoseOverlay({
      ...input, sourceRights: { ...rights(), confirmed: false },
    })).toThrow(/권리/);
    expect(() => stageRefPoseOverlay({
      ...input, pngDataUrl: "data:image/svg+xml;base64,PHN2Zy8+",
    })).toThrow(/PNG/);
    expect(() => stageRefPoseOverlay({ ...input, width: 5000 })).toThrow(/4096/);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it("extractedPose 메타데이터를 프리셋과 오버레이에 함께 보존하고 정직한 MediaPipe 안내 문구를 제공한다", async () => {
    expect(REF_POSE_LIMITATION_NOTICE_KO).toContain("MediaPipe");
    expect(REF_POSE_LIMITATION_NOTICE_KO).toContain("신뢰도");

    const extractedPose = {
      status: "extracted" as const,
      overallConfidence: 0.84,
      quality: "high" as const,
      lowConfidenceGroups: ["leftLeg" as const],
      mannequinJoints: {
        leftUpperArm: [0.3, -0.2, 0.5] as const,
        rightUpperArm: [-0.1, 0.2, -0.4] as const,
      },
      pelvisOffset: [0, 0.02, 0] as const,
      bones: { leftUpperArm: [0.3, -0.2, 0.5] as const },
      expressionId: "smile" as const,
      expressionDetected: true,
      handGrips: { right: "sword-hilt" as const },
      handGripId: "sword-hilt" as const,
      appliedJointCount: 10,
    };

    const store = makeKvStore();
    const saved = await saveUserPosePreset({
      id: "pose-extracted",
      name: "추출 액션 포즈",
      cameraLensId: "manga-18mm-foreshorten",
      cameraFovDeg: 64,
      shotId: "full",
      jointSolverId: "com-gravity-balance",
      bodyPresetId: "hero",
      expressionId: "smile",
      lightingMoodId: "sunset-backlight",
      handGripId: "sword-hilt",
      extractedPose,
      now: () => 2_000,
    }, store);
    expect(saved.extractedPose?.status).toBe("extracted");
    expect(saved.extractedPose?.handGripId).toBe("sword-hilt");
    expect(saved.extractedPose?.handGrips).toEqual({ right: "sword-hilt" });
    expect(saved.extractedPose?.mannequinJoints.leftUpperArm).toEqual([0.3, -0.2, 0.5]);

    stageRefPoseOverlay({
      name: "추출 오버레이",
      pngDataUrl: VALID_PNG,
      width: 128,
      height: 128,
      contentHash: SAMPLE_HASH,
      sourceRights: rights(),
      extractedPose,
      now: () => 30_000,
      generateId: () => SAMPLE_UUID,
    });
    const consumed = consumeRefPoseOverlay(SAMPLE_UUID, 30_100);
    expect(consumed?.extractedPose?.overallConfidence).toBe(0.84);
    expect(consumed?.extractedPose?.expressionId).toBe("smile");
    expect(consumed?.extractedPose?.expressionDetected).toBe(true);
    expect(consumed?.extractedPose?.handGrips).toEqual({ right: "sword-hilt" });
    expect(consumed?.extractedPose?.lowConfidenceGroups).toEqual(["leftLeg"]);
    sessionStorage.setItem(REF_KEY, JSON.stringify({
      ...consumed,
      extractedPose: { ...extractedPose, expressionId: "unknown", handGrips: { left: "bad", unknown: "fist" } },
    }));
    const invalid = consumeRefPoseOverlay(SAMPLE_UUID, 30_101)?.extractedPose;
    expect(invalid?.expressionDetected).toBe(false);
    expect(invalid?.handGrips).toEqual({});
  });

  it("동시 saveUserPosePreset / deleteUserPosePreset 호출이 직렬화되어 갱신이 유실되지 않는다", async () => {
    const map = new Map<string, string>();
    const slowStore: StudioAsyncKeyValueStore = {
      async get(key) {
        await new Promise((r) => setTimeout(r, 5));
        return map.get(key) ?? null;
      },
      async set(key, value) {
        await new Promise((r) => setTimeout(r, 5));
        map.set(key, value);
      },
      async delete(key) { map.delete(key); },
    };

    const base = {
      cameraLensId: "standard-35mm-dialogue",
      cameraFovDeg: 42,
      shotId: "bust",
      jointSolverId: "com-gravity-balance",
      bodyPresetId: "neutral",
      expressionId: "calm",
      lightingMoodId: "morning-sun",
      handGripId: "open-hand",
    };

    await Promise.all([
      saveUserPosePreset({ ...base, id: "p-1", name: "포즈 1", now: () => 100 }, slowStore),
      saveUserPosePreset({ ...base, id: "p-2", name: "포즈 2", now: () => 200 }, slowStore),
      saveUserPosePreset({ ...base, id: "p-3", name: "포즈 3", now: () => 300 }, slowStore),
      deleteUserPosePreset("p-2", slowStore),
    ]);

    const remaining = await listUserPosePresets(slowStore);
    expect(remaining.map((item) => item.id).sort()).toEqual(["p-1", "p-3"]);
  });
});
