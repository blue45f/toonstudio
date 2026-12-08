// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";

import { writeDevice } from "../planning/__tests__/planning-device-database";

import { createStudioAiComicDirectorSession, updateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { readDirectorDeviceDraft, saveReviewedDirectorSession, writeDirectorDeviceDraft } from "./studio-director-device-draft";
import { putStudioWorldPlace, readStudioWorldPlaces, setStudioWorldRules } from "./studio-world-places";

afterEach(() => localStorage.clear());

it("작품 바이블만 바꿔도 기기 저장·revision·승인 해제가 적용되고 원문은 보존된다", async () => {
  const prior = createStudioAiComicDirectorSession({ id: "world-persist", storyText: "PAGE 1\nPANEL 1\n하루: 기다렸어.", characterDescription: "파란 코트" });
  const approved = { ...prior, approval: { id: "approved", sessionRevision: prior.revision, candidateDigest: "digest", status: "active" as const, createdAt: prior.updatedAt } };
  await writeDirectorDeviceDraft(prior.id, null, JSON.stringify({ ...approved, localCheckpoint: { dirty: false, remoteRevision: 9 } }));
  const bible = putStudioWorldPlace(prior.visualBible, { id: "station", name: "별빛역", aliases: ["옛 역"], description: "청록 기둥", contextRules: [] });
  const next = updateStudioAiComicDirectorSession(approved, { visualBible: bible });
  await saveReviewedDirectorSession(approved, next);
  const saved = await readDirectorDeviceDraft(prior.id);
  expect(saved.session?.revision).toBe(prior.revision + 1);
  expect(saved.session?.approval).toBeNull();
  expect(saved.session?.storyText).toBe(prior.storyText);
  expect(saved.session?.characterDescription).toBe("파란 코트");
  expect(saved.session && readStudioWorldPlaces(saved.session.visualBible)[0]?.aliases).toEqual(["옛 역"]);
  expect(JSON.parse(saved.raw ?? "{}").localCheckpoint).toEqual({ dirty: true, remoteRevision: 9 });
});

it("다른 창의 장소 수정을 덮지 않고 서로 다른 필드 변경은 합친다", async () => {
  const opened = createStudioAiComicDirectorSession({ id: "world-conflict", storyText: "원문" });
  const other = updateStudioAiComicDirectorSession(opened, { visualBible: setStudioWorldRules(opened.visualBible, ["등불만 켠다"]) });
  await writeDirectorDeviceDraft(opened.id, null, JSON.stringify(other));
  const change = updateStudioAiComicDirectorSession(opened, { visualBible: setStudioWorldRules(opened.visualBible, ["전등만 켠다"]) });
  await expect(saveReviewedDirectorSession(opened, change)).rejects.toThrow("다른 창");
  expect((await readDirectorDeviceDraft(opened.id)).session?.visualBible.worldRules).toEqual(["등불만 켠다"]);
  await saveReviewedDirectorSession(opened, updateStudioAiComicDirectorSession(opened, { storyText: "수정한 원문" }));
  expect((await readDirectorDeviceDraft(opened.id)).session).toMatchObject({ storyText: "수정한 원문", visualBible: { worldRules: ["등불만 켠다"] } });
});

it("저장 실패를 호출자에게 전달하고 이전 장소와 대본을 보존한다", async () => {
  const prior = createStudioAiComicDirectorSession({ id: "world-full", storyText: "보존할 대사" });
  const raw = JSON.stringify(prior);
  await writeDirectorDeviceDraft(prior.id, null, raw);
  writeDevice.mockRejectedValueOnce(new Error("device full"));
  const next = updateStudioAiComicDirectorSession(prior, { visualBible: setStudioWorldRules(prior.visualBible, ["항상 겨울"]) });
  await expect(saveReviewedDirectorSession(prior, next)).rejects.toThrow("device full");
  expect((await readDirectorDeviceDraft(prior.id)).raw).toBe(raw);
});
