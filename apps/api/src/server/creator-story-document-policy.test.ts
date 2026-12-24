import { buildStudioPublicDraftProjection, STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY } from "@toonstudio/contracts/studio-public-draft-projection";
import { studioAuthoringDocumentReaders } from "@toonstudio/contracts/studio-authoring-reader";
import { assertStudioPublicDraftSaveBoundary } from "../modules/creator/studio-public-draft-save-boundary";

import { describe, expect, it } from "vitest";
import { parseCreatorStoryDocument } from "@toonstudio/contracts/creator-story-document";
import { validateCreatorStoryDoc } from "./creator-story-document-policy";
import { toPublicCreatorDoc } from "./creator-doc-visibility";

const story = { version: 1, body: "첫 장면\n\n주인공이 문을 열었다.", agentCategory: "novel", font: "마루부리", coverAltText: "숲길의 주인공" };

describe("스토리 저장과 공개 본문 경계", () => {
  it("공개 본문만 정규화하고 비공개 초안의 소유 데이터는 저장 시 보존한다", () => {
    const input = { story, conversation: [{ prompt: "개인 질문" }], revisions: ["이전 본문"] };
    expect(validateCreatorStoryDoc(input)).toEqual(input);
    expect(validateCreatorStoryDoc(input)).not.toBe(input);
    expect(validateCreatorStoryDoc({ ordinaryCanvas: true })).toEqual({ ordinaryCanvas: true });
  });
  it.each([
    { ...story, version: 2 }, { ...story, body: "  " }, { ...story, body: "가".repeat(200_001) },
    { ...story, font: "url(https://example.invalid/font)" }, { ...story, prompt: "숨은 요청" },
    { ...story, coverAltText: "가".repeat(1_001) },
  ])("허용되지 않는 본문 필드·크기·폰트를 거절한다", (invalid) => {
    expect(parseCreatorStoryDocument(invalid)).toBeNull();
    expect(() => validateCreatorStoryDoc({ story: invalid })).toThrow("스토리 본문");
  });
  it("공개 조회에서 이름을 모르는 개인 메모도 제거하고 명시한 제작 방식만 보존한다", () => {
    const publicDoc = toPublicCreatorDoc({ story, conversation: [{ role: "user", content: "질문" }],
      revisions: ["삭제한 문장"], storyWork: { ownerId: "private-owner", baseRevision: 18 },
      futurePrivateNotes: "아직 공개하지 않은 초안", community: { provenance: "ai_assisted", prompt: "비공개 프롬프트", altText: "표지 설명" } });
    expect(publicDoc.story).toEqual(story);
    expect(publicDoc.community).toMatchObject({ provenance: "ai_assisted", altText: "표지 설명" });
    expect(Object.keys(publicDoc).sort()).toEqual(["community", "story"]);
    expect(JSON.stringify(publicDoc)).not.toMatch(/private-owner|삭제한 문장|비공개 프롬프트|공개하지/);
  });
  it("본문의 마크업을 일반 문자열로 보존하고 잘못된 문서의 비공개 필드를 공개하지 않는다", () => {
    const markup = { ...story, body: '<script>alert("text")</script>\n끝' };
    expect(parseCreatorStoryDocument(markup)?.body).toBe(markup.body);
    expect(toPublicCreatorDoc({ story: { invalid: true }, privateHistory: [story] })).toEqual({});
  });
});

describe("공개 밑그림의 명시적 source projection", () => {
  const draft = { id: "rough-id", type: "text", layerRole: "rough", text: "excluded source" };
  const masterDraft = { id: "master-id", type: "text", layerRole: "storyboard", hidden: true, text: "excluded master" };
  const document = { version: 8, pagesList: [{ id: "page", elements: [draft, { id: "ink", type: "text", text: "published ink" }],
    dialogueI18n: { "rough-id": { en: "excluded dialogue" }, ink: { en: "included dialogue" } },
    dialogueReview: { "rough-id": { en: "excluded review" } },
    animTimeline: { fps: 12, frameCount: 10, tracks: { "rough-id": [{ src: "excluded animation" }] } },
    layerComps: [{ id: "comp", layerStates: { "rough-id": { layerId: "rough-id", visible: true } } }] }],
    master: { elements: [masterDraft, { id: "master-ink", type: "text", text: "included master" }] },
    comments: [{ elementId: "rough-id", text: "private comments" }] };
  it("legacy and explicit include retain current source semantics", () => {
    expect(toPublicCreatorDoc(document)).toMatchObject({ pagesList: [{ elements: document.pagesList[0]!.elements }], master: document.master });
    const source = { ...document, publicDraftProjection: buildStudioPublicDraftProjection(document, "include") };
    expect(toPublicCreatorDoc(source)).toEqual(toPublicCreatorDoc(document));
    expect(studioAuthoringDocumentReaders(source)).toContain(STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY);
  });
  it("exclude strips page/master and known per-element secondary source, leaving private canonical untouched", () => {
    const source = { ...document, publicDraftProjection: buildStudioPublicDraftProjection(document, "exclude") };
    const prior = structuredClone(source), projected = toPublicCreatorDoc(source);
    expect(projected).toMatchObject({ pagesList: [{ elements: [{ id: "ink" }], dialogueI18n: { ink: { en: "included dialogue" } } }],
      master: { elements: [{ id: "master-ink" }] } });
    expect(JSON.stringify(projected)).not.toMatch(/excluded|rough-id|master-id|publicDraftProjection|private comments/);
    expect(source).toEqual(prior);
  });
  it("explicit raster-only handoff excludes all editable authoring but preserves public publication metadata", () => {
    const source = { ...document, community: { altText: "raster" }, publicDraftProjection: buildStudioPublicDraftProjection(document, "exclude", { rasterOnly: true }) };
    expect(toPublicCreatorDoc(source)).toEqual({ community: { altText: "raster" }, publicDraftRasterOnly: true });
    expect(toPublicCreatorDoc({ ...document, publicDraftRasterOnly: true })).not.toHaveProperty("publicDraftRasterOnly");
  });
  it("raster-only publication accepts only same-work immutable or valid inline raster pages", () => {
    const source = { ...document, publicDraftProjection: buildStudioPublicDraftProjection(document, "exclude", { rasterOnly: true }) };
    const input = { workId: "work", candidateDoc: source, status: "published", pagesProvided: true, documentProvided: true,
      readerCapabilities: [STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY] };
    const digest = "a".repeat(64);
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, pages: [`/api/creator/works/work/media/pages/0/${digest}`] })).not.toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, pages: [`/api/creator/works/other/media/pages/0/${digest}`] })).toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, pages: ["https://example.test/p.png"] })).toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, pages: [""] })).toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, status: "draft", pages: [""] })).not.toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, candidateDoc: { ...document, publicDraftRasterOnly: true }, pages: [] })).toThrow();
  });
  it("rejects stale, missing, duplicate or unsafe exclusion policy", () => {
    const policy = buildStudioPublicDraftProjection(document, "exclude");
    for (const malformed of [{ ...policy, pages: [] }, { ...policy, masterExcludedElementIds: [] },
      { ...policy, pages: [{ pageId: "page", excludedElementIds: ["rough-id", "rough-id"] }] }]) {
      expect(() => toPublicCreatorDoc({ ...document, publicDraftProjection: malformed })).toThrow();
    }
    const clipped = { ...document, pagesList: [{ ...document.pagesList[0]!, elements: [draft, { id: "clip", type: "image", clipBelow: true }] }] };
    expect(() => buildStudioPublicDraftProjection(clipped, "exclude")).toThrow();
    expect(() => toPublicCreatorDoc({ ...document, publicDraftProjection: policy, extension: { elementId: "rough-id", payload: "excluded" } })).toThrow();
  });
  it("old reader or stale document-only save cannot clear/change policy; current capture can", () => {
    const previous = { ...document, publicDraftProjection: buildStudioPublicDraftProjection(document, "exclude") };
    const input = { previousDoc: previous, candidateDoc: previous, status: "published", previousStatus: "published",
      pages: ["raster"], documentProvided: true, pagesProvided: false, readerCapabilities: [STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY] };
    expect(() => assertStudioPublicDraftSaveBoundary(input)).not.toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, readerCapabilities: [] })).toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, candidateDoc: document })).toThrow();
    const include = { ...document, publicDraftProjection: buildStudioPublicDraftProjection(document, "include") };
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, candidateDoc: include })).toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, candidateDoc: include, pagesProvided: true, owner: false })).toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, candidateDoc: include, pagesProvided: true, owner: true })).not.toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, previousDoc: document, candidateDoc: document })).toThrow();
    expect(() => assertStudioPublicDraftSaveBoundary({ ...input, previousDoc: document, candidateDoc: document, historicLegacyPromotion: true })).not.toThrow();
  });
});
