import { describe, expect, it, vi } from "vitest";
import type { CreativeImageResult } from "./creative-image-engine";
import {
  createCreativeShotRepository, emptyShotPlan, exportShotPlan, importShotPlan, makeImageShot,
  prepareShotForVideo, resolveShotImage, SHOT_PLAN_BYTES,
} from "./creative-shot-plan";
import { CINEMATIC_CAMERA_MOVES } from "./motion-director-planner";

const scope = { ownerId: "owner", projectId: "project" };
const original: CreativeImageResult = {
  id: crypto.randomUUID(), createdAt: 1, dataUrl: "data:image/png;base64,AAAA", width: 1, height: 1,
  userPrompt: "원본 입력", prompt: "보관된 지시", operation: "generate", model: "fixture",
};
function fixture() {
  const values = new Map<string, string>();
  const db = {
    kvGet: vi.fn(async (_ns: string, key: string) => values.get(key) ?? null),
    kvCompareAndSet: vi.fn(async (_ns: string, key: string, before: string | null, next: string | null) => {
      if ((values.get(key) ?? null) !== before) return false;
      if (next === null) values.delete(key); else values.set(key, next);
      return true;
    }),
  };
  const database = vi.fn(async () => db);
  const repository = createCreativeShotRepository(database);
  const first = { ...makeImageShot(original), action: "문을 연다." };
  const second = { ...makeImageShot(original), action: "먼 곳을 응시한다." };
  const plan = { ...emptyShotPlan(), shots: [first, second], continuity: "푸른 달빛" };
  return { values, db, database, repository, plan, first, second };
}

describe("샷 구성과 영상 입력 인계", () => {
  it("하나의 원본에서 서로 다른 동작과 카메라 지시를 만들고 원본 메타데이터를 바꾸지 않는다", () => {
    const { first, second, plan } = fixture();
    first.camera = "pan-right";
    const one = prepareShotForVideo(plan, first.id, [original]);
    const two = prepareShotForVideo(plan, second.id, [original]);
    expect(one.userPrompt).toContain("pan right");
    expect(one.userPrompt).toContain("푸른 달빛");
    expect(one.userPrompt).toContain("문을 연다");
    expect(two.userPrompt).toContain("먼 곳을 응시한다");
    expect(two.userPrompt).not.toContain("문을 연다");
    expect(two.dataUrl).toBe(original.dataUrl);
    expect(original.userPrompt).toBe("원본 입력");
    expect(one.prompt).toBe(original.prompt);
  });
  it("최대 길이의 공통 지시와 장면 지시도 모든 카메라에서 2,000자 이내로 인계한다", () => {
    for (const move of CINEMATIC_CAMERA_MOVES) {
      const { first, plan } = fixture();
      first.action = "동".repeat(800);
      first.camera = move.id;
      plan.continuity = "밤".repeat(320);
      const text = prepareShotForVideo(plan, first.id, [original]).userPrompt;
      expect(text).toContain(move.directiveEn);
      expect(text).toContain(first.action);
      expect(text).toContain(plan.continuity);
      expect(text.length).toBeLessThanOrEqual(2000);
    }
  });
  it("빈 동작, 사라진 원본, 재사용된 ID, 없는 장면의 인계를 막는다", () => {
    const { first, plan } = fixture();
    expect(resolveShotImage(first, [{ ...original, createdAt: 2 }])).toBeUndefined();
    expect(() => prepareShotForVideo(plan, first.id, [])).toThrow();
    expect(() => prepareShotForVideo(plan, "unknown", [original])).toThrow();
    first.action = " ";
    expect(() => prepareShotForVideo(plan, first.id, [original])).toThrow();
  });
  it("내보낸 샷에는 원본 픽셀과 원본 지시가 없으며 구조가 다른 파일은 거절한다", () => {
    const { first, plan } = fixture();
    const raw = exportShotPlan(plan);
    expect(importShotPlan(raw)).toEqual(plan);
    expect(raw).not.toContain("base64");
    expect(raw).not.toContain("원본 입력");
    for (const shots of [[first, first], [{ ...first, camera: "unsupported" }], [{ ...first, seconds: 20 }],
      [{ ...first, dataUrl: original.dataUrl }], Array.from({ length: 17 }, () => makeImageShot(original))]) {
      expect(() => importShotPlan(JSON.stringify({ ...plan, shots }))).toThrow();
    }
    expect(() => importShotPlan("x".repeat(SHOT_PLAN_BYTES + 1))).toThrow();
    expect(() => importShotPlan("invalid")).toThrow();
  });
});

describe("샷 구성 SQLite 저장", () => {
  it("작품·계정·구분자별로 분리하고 저장 도중 바뀐 입력은 반영하지 않는다", async () => {
    const { repository, plan, values } = fixture();
    const data = structuredClone(plan);
    const input = { ownerId: "one:two", projectId: "three" };
    const writing = repository.save(input, { plan, revision: null });
    plan.continuity = "수정";
    input.projectId = "다른 작품";
    const saved = await writing;
    expect(saved.plan).toEqual(data);
    expect(await repository.load(input)).toEqual({ plan: emptyShotPlan(), revision: null });
    expect((await repository.load({ ownerId: "one", projectId: "two:three" })).revision).toBeNull();
    expect((await repository.load({ ownerId: "two", projectId: "three" })).revision).toBeNull();
    expect(await repository.load({ ownerId: "one:two", projectId: "three" })).toEqual(saved);
    expect([...values.values()][0]).not.toContain("base64");
  });
  it("다른 탭의 선행 쓰기와 CAS 경합 시 저장본을 덮어쓰지 않는다", async () => {
    const { repository, plan, db } = fixture();
    const saved = await repository.save(scope, { plan, revision: null });
    await expect(repository.save(scope, { plan: emptyShotPlan(), revision: null })).rejects.toThrow();
    db.kvCompareAndSet.mockResolvedValueOnce(false);
    await expect(repository.save(scope, { plan: emptyShotPlan(), revision: saved.revision })).rejects.toThrow();
    expect(await repository.load(scope)).toEqual(saved);
  });
  it("ACK를 잃으면 원문을 재조회하고, 같은 내용 재시도도 별도 쓰기 없이 복구한다", async () => {
    const { repository, plan, db, values } = fixture();
    db.kvCompareAndSet.mockImplementationOnce(async (_ns, key, _old, next) => {
      if (next) values.set(key, next);
      throw new Error("lost");
    });
    const saved = await repository.save(scope, { plan, revision: null });
    expect(await repository.save(scope, { plan, revision: null })).toEqual(saved);
    expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
  });
  it("손상된 저장본을 빈 구성으로 덮어쓰지 않고 읽기·저장을 중단한다", async () => {
    const { repository, plan, db, values } = fixture();
    const key = JSON.stringify([scope.ownerId, scope.projectId]);
    for (const raw of ["{error", JSON.stringify({ scope: { ...scope, projectId: "other" }, plan, revision: crypto.randomUUID() })]) {
      values.set(key, raw);
      await expect(repository.load(scope)).rejects.toThrow();
      await expect(repository.save(scope, { plan, revision: null })).rejects.toThrow();
      expect(values.get(key)).toBe(raw);
    }
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
  });
  it("범위를 벗어난 입력과 취소된 작업은 저장하지 않는다", async () => {
    const { repository, plan, database, db } = fixture();
    await expect(repository.save({ ...scope, ownerId: " " }, { plan, revision: null })).rejects.toThrow();
    expect(database).not.toHaveBeenCalled();
    const controller = new AbortController();
    db.kvGet.mockImplementationOnce(async () => { controller.abort(); return null; });
    await expect(repository.save(scope, { plan, revision: null }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
  });
});
