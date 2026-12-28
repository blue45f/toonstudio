import { describe, expect, it } from "vitest";

import { matchesStudioProjectStorageEvent } from "./project-storage-event";
import { planStudioStoryboard } from "../planning/storyboard-planner";
import { defaultStudioTemplateValues, studioTemplateById } from "./template-catalog";
import { planStudioTemplateApplication } from "./template-system";
import {
  createDefaultStudioProjectFeatureSuite,
  ensureStudioProjectFeatureSuite,
  readStudioProjectFeatureSuite,
  studioProjectFeatureSuiteStorageKey,
  updateStudioProjectFeatureSuite,
} from "./project-feature-suite-store";

class MemoryStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("Studio project feature suite store", () => {
  it("starts with an editable panel plan and no chosen template", () => {
    const state = createDefaultStudioProjectFeatureSuite(
      "project-alpha",
      "2026-09-11T03:00:00.000Z",
    );

    expect(planStudioStoryboard(state.storyBeats).shots).toHaveLength(3);
    expect(state.design).toEqual({ template: null, values: {} });
  });

  it("작품 자료가 아닌 예시 말풍선·3D 방·독자 기록은 만들지도 이어 두지도 않는다", () => {
    const storage = new MemoryStorage();
    const key = studioProjectFeatureSuiteStorageKey("project-alpha");
    const fields = ["design", "projectId", "schemaVersion", "storyBeats", "updatedAt"];
    ensureStudioProjectFeatureSuite(storage, "project-alpha");
    expect(Object.keys(JSON.parse(storage.getItem(key)!)).sort()).toEqual(fields);

    // 예전 화면은 처음 열 때 예시를 기기에 저장해 두었다.
    storage.setItem(key, JSON.stringify({
      ...createDefaultStudioProjectFeatureSuite("project-alpha"),
      quality: { cuts: [], balloons: [{ id: "balloon:1", text: "이제 정말 시작해야 해." }], viewport: {} },
      analyticsEvents: [{ id: "analytics:revenue:1", type: "revenue", amountMinor: 350_000 }],
    }));
    updateStudioProjectFeatureSuite(storage, "project-alpha", (current) => current);
    expect(Object.keys(JSON.parse(storage.getItem(key)!)).sort()).toEqual(fields);
  });

  it("keeps the template a creator chose", () => {
    const storage = new MemoryStorage();
    const template = studioTemplateById("webtoon-four-panel")!;
    updateStudioProjectFeatureSuite(storage, "project-alpha", (current) => ({
      ...current,
      design: { template: template.definition, values: defaultStudioTemplateValues(template) },
    }));
    const saved = readStudioProjectFeatureSuite(storage, "project-alpha")!.design;
    expect(planStudioTemplateApplication(saved.template!, saved.values).status).toBe("ready");
  });

  it("persists project-isolated updates through one storage authority", () => {
    const storage = new MemoryStorage();
    const initial = ensureStudioProjectFeatureSuite(storage, "project-alpha");
    expect(initial.storyBeats).toHaveLength(3);

    const next = updateStudioProjectFeatureSuite(storage, "project-alpha", (current) => ({
      ...current,
      storyBeats: [
        ...current.storyBeats,
        {
          id: "beat:extra",
          sceneId: "scene:extra",
          order: current.storyBeats.length,
          kind: "transition",
          summary: "새 장면으로 전환한다",
          dialogue: "",
          characterIds: [],
          locationId: null,
        },
      ],
    }));

    expect(next.storyBeats).toHaveLength(4);
    expect(readStudioProjectFeatureSuite(storage, "project-alpha")?.storyBeats).toHaveLength(4);
    expect(readStudioProjectFeatureSuite(storage, "project-beta")).toBeNull();
    expect(storage.values.has(studioProjectFeatureSuiteStorageKey("project-alpha"))).toBe(true);
  });

  it("matches storage events exactly instead of using project-id substrings", () => {
    const key = studioProjectFeatureSuiteStorageKey("project-alpha");
    const collidingKey = studioProjectFeatureSuiteStorageKey("project-alpha-copy");

    expect(matchesStudioProjectStorageEvent(key, key)).toBe(true);
    expect(matchesStudioProjectStorageEvent(null, key)).toBe(true);
    expect(matchesStudioProjectStorageEvent(collidingKey, key)).toBe(false);
    expect(matchesStudioProjectStorageEvent(`prefix:${key}:suffix`, key)).toBe(false);
  });

  it("falls back safely when persisted data is malformed", () => {
    const storage = new MemoryStorage();
    storage.setItem(studioProjectFeatureSuiteStorageKey("project-alpha"), "{invalid");

    expect(readStudioProjectFeatureSuite(storage, "project-alpha")).toBeNull();
    expect(() => ensureStudioProjectFeatureSuite(storage, "project-alpha")).toThrow();
    expect(storage.getItem(studioProjectFeatureSuiteStorageKey("project-alpha"))).toBe("{invalid");
  });

  it.each(["", "{invalid", "null", '{"schemaVersion":1,"projectId":"project-alpha","storyBeats":{}}',
    '{"schemaVersion":1,"projectId":"project-alpha","storyBeats":[null]}'])("읽지 못한 컷 계획을 예시로 덮어쓰지 않는다 (%s)", raw => {
    const storage = new MemoryStorage();
    const key = studioProjectFeatureSuiteStorageKey("project-alpha");
    storage.setItem(key, raw);
    expect(() => ensureStudioProjectFeatureSuite(storage, "project-alpha")).toThrow();
    expect(() => updateStudioProjectFeatureSuite(storage, "project-alpha", state => state)).toThrow();
    expect(storage.getItem(key)).toBe(raw);
  });

  it("편집 도중 바뀐 컷 계획을 보존한다", () => {
    const storage = new MemoryStorage();
    const key = studioProjectFeatureSuiteStorageKey("project-alpha");
    ensureStudioProjectFeatureSuite(storage, "project-alpha");
    expect(() => updateStudioProjectFeatureSuite(storage, "project-alpha", state => {
      storage.setItem(key, "다른 탭에서 저장한 내용");
      return state;
    })).toThrow();
    expect(storage.getItem(key)).toBe("다른 탭에서 저장한 내용");
  });
});
