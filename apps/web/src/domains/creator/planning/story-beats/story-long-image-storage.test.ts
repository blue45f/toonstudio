// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appendStoryLongImageImport, storyLongImageDocumentFingerprint } from "./story-long-image-import";
import { clearPlotrMemoryStoreForTest, loadPlotrDocument, savePlotrDocument, storyDocumentIsUnsaved } from "./story-beat-device-store";
import { storyProductionDocument, storyProductionPng } from "./story-production-test-utils";

const storage = vi.hoisted(() => ({ values: new Map<string, string>(), fail: false }));
vi.mock("./story-vision-request", () => ({ isStoryVisionSelectionCurrent: () => true, requestStoryVisionJson: vi.fn() }));
vi.mock("../studio-planning-document-store", () => ({ withPlanningDocument: vi.fn(async (_storeName: string, key: string, task: (store: { get: (name: string) => Promise<string | null>; set: (name: string, value: string) => Promise<void> }, value: string | null) => Promise<unknown>) => {
  if (storage.fail) throw new Error("device unavailable fixture");
  return task({ get: async (name) => storage.values.get(name) ?? null, set: async (name, value) => { storage.values.set(name, value); } }, storage.values.get(key) ?? null);
}) }));
beforeEach(() => { storage.fail = false; storage.values.clear(); clearPlotrMemoryStoreForTest(); sessionStorage.clear(); });
function fixture() {
  const document = storyProductionDocument();
  const candidate = { inputFingerprint: storyLongImageDocumentFingerprint(document), source: { width: 1, height: 6001, fileName: "manuscript.png", sha256: "a".repeat(64) },
    selection: { actorId: "fixture", authRevision: 1, revision: 1, routeId: "fixture", consentConfirmed: true },
    panels: [{ id: "chosen", windowIndex: 1, rect: { left: 0, top: 5600, width: 1, height: 1 }, description: "검토한 원고", overlaps: [], dataUrl: storyProductionPng },
      { id: "excluded", windowIndex: 0, rect: { left: 0, top: 300, width: 1, height: 1 }, description: "선택 해제한 원고", overlaps: [], dataUrl: storyProductionPng }] };
  return { document, candidate };
}
describe("선택한 실제 원고 크롭의 기존 기기 저장 계약", () => {
  it("명시 적용 전에는 저장하지 않고 선택한 PNG·원본 좌표만 저장과 재읽기를 통과한다", async () => {
    const { document, candidate } = fixture(); expect(storage.values.size).toBe(0);
    const next = appendStoryLongImageImport(document, candidate, ["chosen"], false, () => "imported-chosen");
    expect(storage.values.size).toBe(0); expect(document.cuts).toHaveLength(2);
    const saved = await savePlotrDocument(next); expect(saved.savedToDevice).toBe(true);
    clearPlotrMemoryStoreForTest(); sessionStorage.clear();
    const loaded = await loadPlotrDocument(document.projectId);
    expect(loaded.cuts).toHaveLength(3); expect(loaded.cuts.at(-1)).toMatchObject({ id: "imported-chosen", actionSummary: "검토한 원고", dialogues: [], generatedImage: { dataUrl: storyProductionPng, origin: "imported" }, importSource: { ...candidate.source, rect: candidate.panels[0]?.rect } });
    expect(storyDocumentIsUnsaved(document.projectId)).toBe(false);
  });
  it("기기 저장 실패를 저장 성공으로 보고하지 않고 현재 편집을 미저장 상태로 유지한다", async () => {
    const { document, candidate } = fixture(); const next = appendStoryLongImageImport(document, candidate, ["chosen"], false, () => "imported-chosen");
    storage.fail = true; const result = await savePlotrDocument(next);
    expect(result.savedToDevice).toBe(false); expect(storyDocumentIsUnsaved(document.projectId)).toBe(true); expect(storage.values.size).toBe(0);
    expect((await loadPlotrDocument(document.projectId)).cuts.at(-1)?.generatedImage?.dataUrl).toBe(storyProductionPng);
  });
});
