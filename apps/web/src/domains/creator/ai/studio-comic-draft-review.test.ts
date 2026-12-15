import { expect, it } from "vitest";
import { layoutScenarioPanels, type ScenarioPreviewItem } from "../workspace/scenario-layout";
import { createStudioAiComicDirectorSession, updateStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { DEFAULT_STUDIO_COMIC_CREATION_SETTINGS } from "./studio-comic-creation-settings";
import type { StudioComicDraftPlan } from "./studio-comic-draft-planning";
import { reviewStudioComicPanelDraft, reviewStudioComicStoryText } from "./studio-comic-draft-review";

const sourceScript = { version: 1 as const, page: 9, panel: 3, text: "Page 9\nPanel 3\r\nDialogue: 민수:  기다려.  \r\n" };
const panels = () => layoutScenarioPanels([], 800, 1_280, [{ imagePrompt: "역", dialogue: "민수: 기다려.", sourceScript }]).panels;
const firstPanel = () => { const panel = panels()[0]; if (!panel) throw new Error("컷 fixture 없음"); return panel; };
const artwork: ScenarioPreviewItem = { ...firstPanel(),
  imageDataUrl: "data:image/png;base64,Zml4dHVyZQ==",
  imageCandidates: [{ id: "reviewed-image", imageDataUrl: "data:image/png;base64,Zml4dHVyZQ==", inputFingerprint: "existing", createdAt: "2026-12-09T00:00:00.000Z" }],
  selectedImageCandidateId: "reviewed-image", approvedImageCandidateId: "reviewed-image", approvalRevision: 7,
};
const seed = () => createStudioAiComicDirectorSession({ id: "kept-session", title: "기존 제목", storyText: " 기존 대본\r\n ", scenes: [artwork] });
const plan: StudioComicDraftPlan = { kind: "authored-script", creationSettings: DEFAULT_STUDIO_COMIC_CREATION_SETTINGS,
  characterDescription: "", provenance: null, scenes: panels() };

it("추가하면 기존 그림·후보·승인·출처를 같은 객체로 보존하고 새 컷과 말풍선만 아래로 옮긴다", () => {
  const session = seed(); const original = JSON.stringify(session); const prepared = JSON.stringify(plan);
  const patch = reviewStudioComicPanelDraft(session, session, plan, "append");
  expect(patch.scenes).toHaveLength(2);
  expect(patch.scenes?.[0]).toBe(artwork);
  expect(patch.scenes?.[0]?.imageCandidates).toBe(artwork.imageCandidates);
  expect(patch.scenes?.[0]).toMatchObject({ selectedImageCandidateId: "reviewed-image", approvedImageCandidateId: "reviewed-image", approvalRevision: 7 });
  const appended = patch.scenes?.[1]; const first = plan.scenes[0];
  expect(appended?.frame.y).toBe(artwork.frame.y + artwork.frame.height + 24);
  expect(appended?.sourceScript).toBe(sourceScript);
  expect(appended?.sourceScript?.text).toBe(sourceScript.text);
  expect(appended?.bubbles[0]?.y).toBe((first?.bubbles[0]?.y ?? 0) + (appended?.frame.y ?? 0) - (first?.frame.y ?? 0));
  const next = updateStudioAiComicDirectorSession(session, patch);
  expect(next.stage).toBe("direction");
  expect(next.title).toBe(session.title); expect(next.storyText).toBe(session.storyText);
  expect(next.id).toBe(session.id); expect(next.visualBible).toBe(session.visualBible);
  expect(next.baseDocumentRevision).toBe(session.baseDocumentRevision);
  expect(JSON.stringify(session)).toBe(original); expect(JSON.stringify(plan)).toBe(prepared);
});

it("기존 컷 교체는 별도 선택이며 원고를 바꾸지 않는다", () => {
  const session = seed();
  const patch = reviewStudioComicPanelDraft(session, session, plan, "replace");
  expect(patch.scenes).toEqual(plan.scenes); expect(patch.scenes?.[0]).toBe(plan.scenes[0]);
  expect(patch.stage).toBe("direction");
  expect(patch).not.toHaveProperty("storyText");
});

it("24컷까지 추가하고 초과·후보 ID 충돌·저장 크기 초과는 기존 컷 변경 없이 거절한다", () => {
  const session = seed();
  expect(reviewStudioComicPanelDraft(session, session, { ...plan, scenes: Array.from({ length: 23 }, firstPanel) }, "append").scenes).toHaveLength(24);
  expect(() => reviewStudioComicPanelDraft(session, session, { ...plan, scenes: Array.from({ length: 24 }, firstPanel) }, "append")).toThrow("1~24");
  expect(() => reviewStudioComicPanelDraft(session, session, { ...plan, scenes: [artwork] }, "append")).toThrow("ID");
  const large = { ...session, scenes: [{ ...artwork, imageDataUrl: "x".repeat(2 * 1024 * 1024) }] };
  expect(() => reviewStudioComicPanelDraft(large, large, plan, "append")).toThrow("저장 크기");
  expect(session.scenes).toEqual([artwork]);
});

it("입력과 컷 revision이 바뀌면 두 적용 경로 모두 거절한다", () => {
  const session = seed();
  for (const patch of [{ storyText: "수정 원고" }, { scenes: [] }, { title: "다른 제목" }]) {
    const changed = updateStudioAiComicDirectorSession(session, patch);
    expect(() => reviewStudioComicPanelDraft(changed, session, plan, "append")).toThrow("바뀌었어요");
    expect(() => reviewStudioComicStoryText(changed, session, "새 대사", "replace")).toThrow("바뀌었어요");
  }
});

it("집필 결과의 교체·추가는 공백과 줄바꿈을 보존하며 합계 12,000자 초과를 절삭하지 않는다", () => {
  const session = seed(); const text = " 새 대사\r\n ";
  expect(reviewStudioComicStoryText(session, session, text, "replace")).toBe(text);
  expect(reviewStudioComicStoryText(session, session, text, "append")).toBe(`${session.storyText}\n\n${text}`);
  const full = { ...session, storyText: "가".repeat(11_997) };
  expect(reviewStudioComicStoryText(full, full, "나", "append")).toHaveLength(12_000);
  expect(() => reviewStudioComicStoryText(full, full, "나다", "append")).toThrow("12,000");
  expect(full.storyText).toHaveLength(11_997);
});
