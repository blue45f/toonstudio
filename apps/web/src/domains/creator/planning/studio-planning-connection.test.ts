import { describe, expect, it } from "vitest";

import { studioProjectSectionHref } from "../studio-project-views";
import {
  EMPTY_STORY_BIBLE_NARRATIVE,
  upsertStoryCharacterProfile,
  upsertStoryCharacterRelation,
  type StudioStoryCharacterProfile,
  type StudioStoryCharacterRelation,
} from "./studio-character-profile";
import {
  createInitialStudioProjectPlanning,
  ensureStudioProjectPlanning,
  parseStudioProjectPlanning,
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
  studioPlanningStorageKey,
} from "./studio-planning-store";

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("planning surfaces connect to the project story views", () => {
  it("addresses the synopsis surface at story?view=episodes and sheets at view=characters", () => {
    expect(studioProjectSectionHref("project-1", "story", "episodes"))
      .toBe("/studio/p/project-1/story?view=episodes");
    expect(studioProjectSectionHref("project-1", "story", "characters"))
      .toBe("/studio/p/project-1/story?view=characters");
  });

  it("creates an initial season with one episode plan on first open", () => {
    const storage = new MemoryStorage();
    const state = ensureStudioProjectPlanning(storage, "project-1", "2026-10-13T00:00:00.000Z");
    expect(state.season.projectId).toBe("project-1");
    expect(state.plans).toHaveLength(1);
    expect(state.plans[0]?.episodeNumber).toBe(1);
    expect(state.season.episodeOrder).toEqual([state.plans[0]?.episodeId]);
    expect(state.plans[0]?.seasonId).toBe(state.season.seasonId);
    expect(storage.getItem(studioPlanningStorageKey("project-1"))).not.toBeNull();
    // Reopening returns the persisted state instead of recreating it.
    expect(ensureStudioProjectPlanning(storage, "project-1")).toEqual(state);
  });

  it("saves a synopsis edit and reads it back with a bumped revision", () => {
    const storage = new MemoryStorage();
    const initial = ensureStudioProjectPlanning(storage, "project-1", "2026-10-13T00:00:00.000Z");
    const plan = initial.plans[0]!;
    const saved = saveStudioEpisodePlan(storage, "project-1", {
      ...plan,
      goal: "주인공이 처음으로 거짓말을 들킨다",
      synopsis: "처음. 중간. 끝.",
      emotionalArc: { from: "들뜬", to: "불안한" },
      turningPoints: ["거짓말이 들통난다"],
      cliffhanger: "문이 열린다",
    });
    expect(saved.plans[0]?.revision).toBe(plan.revision + 1);
    const reread = readStudioProjectPlanning(storage, "project-1");
    expect(reread?.plans[0]).toMatchObject({
      goal: "주인공이 처음으로 거짓말을 들킨다",
      synopsis: "처음. 중간. 끝.",
      emotionalArc: { from: "들뜬", to: "불안한" },
      cliffhanger: "문이 열린다",
    });
  });

  it("현재 회차를 저장해도 기획 문서에 기록된 작품 메타데이터를 유지한다", () => {
    const storage = new MemoryStorage();
    const initial = createInitialStudioProjectPlanning("project-1");
    const metadata = { notes: ["작가 메모"], layout: { page: 2 } };
    storage.setItem(studioPlanningStorageKey("project-1"), JSON.stringify({ ...initial, metadata }));
    saveStudioEpisodePlan(storage, "project-1", { ...initial.plans[0]!, synopsis: "신호가 닿았다." });
    expect(readStudioProjectPlanning(storage, "project-1")).toMatchObject({
      metadata, plans: [{ synopsis: "신호가 닿았다.", revision: 2 }],
    });
  });

  it("편집 중 삭제된 기획은 오래된 화면에서 다시 만들지 않는다", () => {
    const storage = new MemoryStorage();
    const initial = ensureStudioProjectPlanning(storage, "project-1");
    const key = studioPlanningStorageKey("project-1");
    storage.removeItem(key);
    expect(() => saveStudioEpisodePlan(storage, "project-1", initial.plans[0]!, undefined, initial))
      .toThrow("기획이 바뀌었거나 사라져");
    expect(storage.getItem(key)).toBeNull();
  });

  it("회차 식별자가 겹쳐도 한쪽의 줄거리로 양쪽 원고를 덮어쓰지 않는다", () => {
    const storage = new MemoryStorage();
    const key = studioPlanningStorageKey("project-1");
    const state = createInitialStudioProjectPlanning("project-1");
    const first = { ...state.plans[0]!, synopsis: "잃어버린 편지" };
    const second = { ...first, id: "별도 기획", synopsis: "보내지 못한 답장" };
    const raw = JSON.stringify({ ...state, plans: [first, second] });
    storage.setItem(key, raw);
    expect(() => saveStudioEpisodePlan(storage, "project-1", { ...first, synopsis: "고친 줄거리" })).toThrow();
    expect(storage.getItem(key)).toBe(raw);
    expect(() => ensureStudioProjectPlanning(storage, "project-1")).toThrow();
    expect(storage.getItem(key)).toBe(raw);
  });

  it("다른 작품에서 열린 입력을 같은 식별자의 회차에 저장하지 않는다", () => {
    const storage = new MemoryStorage();
    const state = ensureStudioProjectPlanning(storage, "project-1");
    const plan = { ...state.plans[0]!, projectId: "project-2", synopsis: "다른 작품 줄거리" };
    expect(() => saveStudioEpisodePlan(storage, "project-1", plan)).toThrow();
    expect(readStudioProjectPlanning(storage, "project-1")).toEqual(state);
    expect(() => saveStudioEpisodePlan(storage, "project-3", plan)).toThrow();
    expect(storage.getItem(studioPlanningStorageKey("project-3"))).toBeNull();
  });

  it.each([
    ["잘린 JSON", '{"schemaVersion":1,"plans":['],
    ["불완전한 회차", JSON.stringify({ ...createInitialStudioProjectPlanning("project-1"), plans: [{}] })],
    ["다른 작품의 기획", JSON.stringify(createInitialStudioProjectPlanning("project-2"))],
  ] as const)("%s 항목을 읽지 못해도 첫 회차로 덮어쓰지 않는다", (_label, raw) => {
    const storage = new MemoryStorage();
    const key = studioPlanningStorageKey("project-1");
    storage.setItem(key, raw);
    expect(readStudioProjectPlanning(storage, "project-1")).toBeNull();
    expect(() => ensureStudioProjectPlanning(storage, "project-1")).toThrow("기존 회차 기획을 읽지 못해");
    expect(storage.getItem(key)).toBe(raw);
    const plan = createInitialStudioProjectPlanning("project-1").plans[0]!;
    expect(() => saveStudioEpisodePlan(storage, "project-1", plan)).toThrow("기존 회차 기획을 읽지 못해");
    expect(storage.getItem(key)).toBe(raw);
  });

  it.each([
    { projectId: "project-2" }, { openingHook: null }, { turningPoints: [1] },
    { synopsis: { text: "본문" } }, { hookDesign: { lastSceneQuestion: "무슨 소리지?" } },
  ])("초안 도구가 읽을 수 없는 회차의 본문을 그대로 둔다 %j", (patch) => {
    const storage = new MemoryStorage();
    const state = createInitialStudioProjectPlanning("project-1");
    const key = studioPlanningStorageKey("project-1");
    const raw = JSON.stringify({ ...state, plans: [{ ...state.plans[0], ...patch }] });
    storage.setItem(key, raw);
    expect(readStudioProjectPlanning(storage, "project-1")).toBeNull();
    expect(() => ensureStudioProjectPlanning(storage, "project-1")).toThrow();
    expect(storage.getItem(key)).toBe(raw);
  });

  it("rejects planning snapshots for another project or with malformed plans", () => {
    const initial = createInitialStudioProjectPlanning("project-1", "2026-10-13T00:00:00.000Z");
    expect(parseStudioProjectPlanning(initial, "project-2")).toBeNull();
    expect(parseStudioProjectPlanning({ ...initial, plans: [{ episodeId: 3 }] }, "project-1"))
      .toBeNull();
    expect(parseStudioProjectPlanning(null)).toBeNull();
  });

  it("upserts character sheets and relations by identity", () => {
    const profile: StudioStoryCharacterProfile = {
      characterId: "char-1",
      personality: "겁이 많지만 책임감 하나로 버틴다",
      speechStyle: "말이 짧다",
      background: "",
      motivation: "동생을 지키는 것",
      signatureLines: [],
      appearanceNotes: "",
    };
    const once = upsertStoryCharacterProfile(EMPTY_STORY_BIBLE_NARRATIVE, profile);
    const revised = upsertStoryCharacterProfile(once, { ...profile, personality: "용감하다" });
    expect(revised.profiles).toHaveLength(1);
    expect(revised.profiles[0]?.personality).toBe("용감하다");

    const relation: StudioStoryCharacterRelation = {
      id: "relation:char-1:char-2:other",
      fromCharacterId: "char-1",
      toCharacterId: "char-2",
      kind: "other",
      label: "형·동생",
      note: "",
    };
    const withRelation = upsertStoryCharacterRelation(revised, relation);
    const relabeled = upsertStoryCharacterRelation(withRelation, { ...relation, label: "라이벌" });
    expect(relabeled.relations).toHaveLength(1);
    expect(relabeled.relations[0]?.label).toBe("라이벌");
    expect(relabeled.profiles).toHaveLength(1);
  });
});
