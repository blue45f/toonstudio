// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import "../planning/__tests__/planning-device-database";
import { layoutScenarioPanels, type ScenarioImageQualityReport } from "../workspace/scenario-layout";
import { createStudioAiComicDirectorSession, hydrateStudioAiComicDirectorSession, type StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import { inspectStudioComicPageVersions, restoreStudioComicPageVersion } from "./studio-comic-page-versions";
import { readDirectorDeviceDraft, saveReviewedDirectorSession, writeDirectorDeviceDraft } from "./studio-director-device-draft";
import { appendScenarioImageCandidate, scenarioImageInputFingerprint, scenarioImageReferenceSignature } from "./studio-scenario-candidate-workflow";

type Session = StudioAiComicDirectorSessionDocument;
const oldTime = "2026-12-01T10:00:00.000Z";
const newTime = "2026-12-02T10:00:00.000Z";
const picture = (label: string) => `data:image/png;base64,${btoa(label)}`;
function seed(): Session {
  const panels = layoutScenarioPanels([], 800, 1_280, [
    { imagePrompt: "역", dialogue: "유나: 다시 만나자.", sourceScript: { version: 1, page: 1, panel: 1, text: "1컷 원문" },
      worldPlaceSnapshot: { version: 1, ownerId: null, placeId: "station", instanceId: "station-instance", placeRevision: 1, libraryRevision: 1,
        name: "역", aliases: [], description: "오래된 역", visualAnchors: ["시계"], referenceImageDigest: null, capturedAt: oldTime } },
    { imagePrompt: "편지", dialogue: "(바람이 분다)", sourceScript: { version: 1, page: 1, panel: 2, text: "2컷 원문" } },
    { imagePrompt: "새벽", dialogue: "민수: 기다렸어.", sourceScript: { version: 1, page: 2, panel: 1, text: "2페이지 원문" } },
  ]).panels;
  return { ...createStudioAiComicDirectorSession({ id: "page-versions", storyText: "작가의 원문", workId: "work-a" }), scenes: panels };
}
function batch(session: Session, id: string, createdAt = oldTime, indexes = [0, 1]): Session {
  const signature = scenarioImageReferenceSignature(session.imageReferences?.references ?? []);
  return { ...session, scenes: session.scenes.map((scene, index) => indexes.includes(index) ? appendScenarioImageCandidate(scene, {
    id: `${id}-${index}`, generationBatchId: id, imageDataUrl: picture(`${id}-${index}`), createdAt,
    inputFingerprint: scenarioImageInputFingerprint(scene, signature),
  }) : scene) };
}
afterEach(() => localStorage.clear());

describe("페이지 제작 버전", () => {
  it("같은 실행에서 모든 컷이 완성된 버전만 페이지별로 묶는다", () => {
    const source = batch(batch(batch(seed(), "complete-old"), "complete-new", newTime), "partial", newTime, [0]);
    const groups = inspectStudioComicPageVersions(source);
    expect(groups.map(group => [group.sourcePage, group.indexes])).toEqual([[1, [0, 1]], [2, [2]]]);
    expect(groups[0]?.versions.map(version => version.generationBatchId)).toEqual(["complete-new", "complete-old"]);
    expect(groups[1]?.versions).toEqual([]);
    expect(groups[0]?.versions.every(version => version.selected === false)).toBe(true);
    expect(inspectStudioComicPageVersions(batch(seed(), "selected"))[0]?.versions[0]?.selected).toBe(true);
  });

  it("같은 페이지 번호가 다시 나오는 별도 원고와 번호 없는 세로 원고를 섞지 않는다", () => {
    const original = seed();
    const first = original.scenes[0];
    if (!first) throw Error("원고 컷 누락");
    const mixed = { ...original, scenes: [...original.scenes, first, { ...first, sourceScript: undefined }, { ...first, sourceScript: undefined }] };
    expect(inspectStudioComicPageVersions(mixed).map(group => [group.sourcePage, group.indexes])).toEqual([[1, [0, 1]], [2, [2]], [1, [3]], [null, [4, 5]]]);
  });

  it("제작 입력·화풍·참조가 바뀐 후보와 묶음 정보 없는 이전 그림은 복귀 버전으로 만들지 않는다", () => {
    const source = batch(seed(), "complete");
    for (const patch of [{ imagePrompt: "변경된 역" }, { comicArtStyleId: "ink-watercolor" }, { aspect: "square" as const }]) {
      const changed = { ...source, scenes: source.scenes.map((scene, index) => index === 0 ? { ...scene, ...patch } : scene) };
      expect(inspectStudioComicPageVersions(changed)[0]?.versions).toEqual([]);
    }
    const references: Session = { ...source, imageReferences: { version: 1, references: [{ id: "new-reference", role: "style", asset: { assetId: "reference-asset" } }] } };
    expect(inspectStudioComicPageVersions(references)[0]?.versions).toEqual([]);
    const legacy = { ...seed(), scenes: seed().scenes.map(scene => ({ ...scene, imageDataUrl: picture("legacy") })) };
    expect(inspectStudioComicPageVersions(legacy).every(group => group.versions.length === 0)).toBe(true);
  });

  it("잘못된 후보·중복 후보·부분 실패를 완성된 페이지로 복귀하지 않는다", () => {
    const source = batch(seed(), "complete");
    const first = source.scenes[0]; const candidate = first?.imageCandidates?.[0];
    if (!first || !candidate) throw Error("후보 누락");
    for (const imageCandidates of [
      [{ ...candidate, imageDataUrl: "https://external.example.test/private.png" }],
      [{ ...candidate, createdAt: "invalid" }],
      [candidate, { ...candidate, id: "duplicate-batch" }],
      [candidate, { ...candidate, generationBatchId: "different-batch" }],
      [],
    ]) {
      const invalid = { ...source, scenes: source.scenes.map((scene, index) => index === 0 ? { ...scene, imageCandidates } : scene) };
      const before = JSON.stringify(invalid);
      expect(inspectStudioComicPageVersions(invalid)[0]?.versions).toEqual([]);
      expect(() => restoreStudioComicPageVersion(invalid, invalid, 0, "complete")).toThrow("모든 컷");
      expect(JSON.stringify(invalid)).toBe(before);
    }
    expect(() => restoreStudioComicPageVersion({ ...source }, source, 0, "complete")).toThrow("바뀌었어요");
  });

  it("페이지 전체를 한 번에 복귀하며 후보의 품질·레이어만 선택하고 승인·다른 페이지·원문을 보존한다", () => {
    const source = batch(seed(), "old");
    const report: ScenarioImageQualityReport = { version: 1, width: 100, height: 100, pixelCount: 10_000, opaqueCoverage: 1,
      edgeOccupancy: 0, meanLuminance: 0.5, contrast: 0.2, confidence: "measured", findings: [], analyzedAt: oldTime };
    const reviewed = { ...source, scenes: source.scenes.map((scene, index) => ({ ...scene, imageCandidates: scene.imageCandidates?.map(candidate => ({
      ...candidate, qualityReport: report,
      imageProvenance: { action: "generated" as const, provider: "fixture", model: "old", transport: "server" as const, promptVersion: 1 as const, createdAt: oldTime },
      layerManifest: { version: 1 as const, method: "single-layer" as const, editable: false, sourceCandidateId: candidate.id, createdAt: oldTime,
        layers: [{ id: `layer-${index}`, name: "그림", role: "provider-layer" as const, sourceCandidateId: candidate.id, imageDataUrl: candidate.imageDataUrl }] },
    })) })) };
    const latest = batch(reviewed, "new", newTime);
    const ready = { ...latest, scenes: latest.scenes.map((scene, index) => index < 2 ? { ...scene, approvedImageCandidateId: `new-${index}`, approvalRevision: 4 } : scene) };
    const before = JSON.stringify(ready);
    const restored = restoreStudioComicPageVersion(ready, ready, 0, "old");
    expect(restored[2]).toBe(ready.scenes[2]);
    expect(JSON.stringify(ready)).toBe(before);
    for (const index of [0, 1]) {
      expect(restored[index]).toMatchObject({ imageDataUrl: picture(`old-${index}`), selectedImageCandidateId: `old-${index}`, qualityReport: report,
        imageProvenance: { model: "old" }, layerManifest: { sourceCandidateId: `old-${index}` } });
      expect(restored[index]?.approvedImageCandidateId).toBeUndefined();
      expect(restored[index]?.approvalRevision).toBeUndefined();
      expect(restored[index]?.sourceScript).toBe(ready.scenes[index]?.sourceScript);
      expect(restored[index]?.worldPlaceSnapshot).toBe(ready.scenes[index]?.worldPlaceSnapshot);
      expect(restored[index]?.dialogue).toBe(ready.scenes[index]?.dialogue);
      expect(restored[index]?.imageCandidates).toBe(ready.scenes[index]?.imageCandidates);
    }
    const withoutReports = restoreStudioComicPageVersion(ready, ready, 0, "new");
    expect(withoutReports[0]?.qualityReport).toBeUndefined();
    expect(withoutReports[0]?.layerManifest).toBeUndefined();
    expect(withoutReports[0]?.imageProvenance).toBeUndefined();
  });

  it("승인된 이전 후보를 남기는 기존 12개 보관 정책 안에서만 버전을 제공한다", () => {
    let source = batch(seed(), "batch0");
    source = { ...source, scenes: source.scenes.map((scene, index) => index < 2 ? { ...scene, approvedImageCandidateId: `batch0-${index}` } : scene) };
    for (let index = 1; index <= 14; index++) source = batch(source, `batch${index}`, newTime);
    expect(source.scenes[0]?.imageCandidates).toHaveLength(12);
    expect(source.scenes[1]?.imageCandidates).toHaveLength(12);
    expect(inspectStudioComicPageVersions(source)[0]?.versions).toHaveLength(12);
    expect(inspectStudioComicPageVersions(source)[0]?.versions.some(version => version.generationBatchId === "batch0")).toBe(true);
  });

  it.each(["", "a".repeat(129), "제작", "batch\u0000id", null, 42])("잘못된 묶음 metadata는 저장본 복원을 거절한다 (%s)", generationBatchId => {
    const source = batch(seed(), "valid");
    const malformed = { ...source, scenes: source.scenes.map(scene => ({ ...scene,
      imageCandidates: scene.imageCandidates?.map(candidate => ({ ...candidate, generationBatchId })),
    })) };
    expect(hydrateStudioAiComicDirectorSession(malformed)).toBeNull();
  });

  it("기기 저장·hydrate·검수 저장·다시 읽기 뒤에도 같은 완성 버전으로 복귀한다", async () => {
    const source = batch(batch(seed(), "old"), "new", newTime);
    await writeDirectorDeviceDraft(source.id, null, JSON.stringify(source), "actor-a");
    const read = await readDirectorDeviceDraft(source.id, "actor-a");
    if (!read.session) throw Error("저장한 원고 누락");
    expect(inspectStudioComicPageVersions(read.session)[0]?.versions.map(version => version.generationBatchId)).toEqual(["new", "old"]);
    const scenes = restoreStudioComicPageVersion(read.session, read.session, 0, "old");
    await saveReviewedDirectorSession(read.session, { ...read.session, scenes }, "actor-a");
    const reread = await readDirectorDeviceDraft(source.id, "actor-a");
    expect(reread.session?.scenes[0]?.selectedImageCandidateId).toBe("old-0");
    expect(reread.session?.scenes[0]?.imageCandidates?.map(candidate => candidate.generationBatchId)).toEqual(["old", "new"]);
    expect(reread.session?.storyText).toBe(source.storyText);
  });
});
