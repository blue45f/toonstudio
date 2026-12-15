// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPlotrMemoryStoreForTest, createEmptyPlotrDocument, plotrStorageKey, savePlotrDocument } from "./story-beat-device-store";
import { StoryProjectAssetImport } from "./StoryProjectAssetImport";

const db = vi.hoisted(() => ({
  values: new Map<string, string>(), projects: [] as { id: string; title: string; status: string }[],
  removedProjectIds: [] as string[],
}));
vi.mock("../studio-planning-document-store", () => ({
  withPlanningDocument: async (_namespace: string, key: string, update: (store: {
    get: (key: string) => Promise<string | null>; set: (key: string, raw: string) => Promise<void>;
  }, raw: string | null) => Promise<unknown>) => update({
    get: async (name) => db.values.get(name) ?? null,
    set: async (name, raw) => { db.values.set(name, raw); },
  }, db.values.get(key) ?? null),
}));
vi.mock("../../project/project-library-reader", () => ({
  readStudioProjectLibrary: () => ({ projects: db.projects, removedProjectIds: db.removedProjectIds }),
  STUDIO_PROJECT_LIBRARY_UPDATED_EVENT: "test-project-library-updated",
}));
const key = "toonstudio:story-document-index";
const asset = { id: "source-person", category: "character" as const, name: "이전 인물", visualNote: "원본 설명", swatchOklch: "oklch(0.6 0.1 30)", costumeOrMaterial: "원본 옷" };
beforeEach(() => { db.values.clear(); db.projects = []; db.removedProjectIds = []; sessionStorage.clear(); clearPlotrMemoryStoreForTest(); });
afterEach(cleanup);
function seed() {
  const document = { ...createEmptyPlotrDocument("legacy"), title: "이전 작업 콘티", assets: [asset] };
  db.values.set(plotrStorageKey("legacy"), JSON.stringify(document));
  db.values.set(key, JSON.stringify([{ projectId: "legacy", title: document.title, assetCount: 1, updatedAtIso: document.updatedAtIso }]));
  return document;
}
describe("원본 작업본의 기기 콘티 색인 호환", () => {
  it("색인이 읽기 한도를 넘게 되면 마지막 정상 목록을 보존하고 기본 원고 저장은 완료한다", async () => {
    const maxChars = 8 * 1024 * 1024;
    const record = { projectId: "old-000000", title: "기".repeat(100), assetCount: 1, updatedAtIso: "2026-12-09T00:00:00.000Z" };
    const count = Math.floor((maxChars - 200 - 2) / (JSON.stringify(record).length + 1));
    const records = Array.from({ length: count }, (_, index) => ({ ...record, projectId: `old-${String(index).padStart(6, "0")}` }));
    const first = records[0]!;
    first.title += "기".repeat(maxChars - 200 - JSON.stringify(records).length);
    const original = JSON.stringify(records);
    expect(original.length).toBe(maxChars - 200);
    db.values.set(key, original);
    const document = { ...createEmptyPlotrDocument("new-source-at-limit"), title: "새".repeat(200), assets: [asset] };
    expect((await savePlotrDocument(document)).savedToDevice).toBe(true);
    expect(JSON.parse(db.values.get(plotrStorageKey(document.projectId)) ?? "null")).toMatchObject({ title: document.title, assets: [asset] });
    expect(db.values.get(key) === original).toBe(true);
  });

  it("작품 목록에 아직 등록되지 않은 저장 콘티의 실제 소재를 가져온다", async () => {
    seed(); const onChange = vi.fn();
    render(<StoryProjectAssetImport document={createEmptyPlotrDocument("target")} onChange={onChange} />);
    await screen.findByRole("option", { name: "이전 작업 콘티" });
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: "legacy" } });
    fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    const importButton = await screen.findByRole("button", { name: "선택한 1개 소재 가져오기" });
    fireEvent.click(importButton);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange.mock.calls[0]?.[0].assets[0]).toMatchObject({ name: asset.name, visualNote: asset.visualNote, costumeOrMaterial: asset.costumeOrMaterial });
  });
  it.each(["trashed", "archived"])("이전 색인에 남아 있어도 %s 작품은 가져오기 목록에 다시 나타나지 않는다", async (status) => {
    seed(); db.projects = [{ id: "legacy", title: "이전 작업 콘티", status }];
    await act(async () => { render(<StoryProjectAssetImport document={createEmptyPlotrDocument("target")} onChange={vi.fn()} />); });
    expect(screen.queryByRole("option", { name: "이전 작업 콘티" })).toBeNull();
  });
  it("목록에 없어진 영구 삭제 작품은 색인에서 숨기고 이전에 연 소재도 가져오지 않는다", async () => {
    const stale = seed();
    const onChange = vi.fn();
    render(<StoryProjectAssetImport document={createEmptyPlotrDocument("target")} onChange={onChange} />);
    await screen.findByRole("option", { name: stale.title });
    fireEvent.change(screen.getByLabelText("원본 작품"), { target: { value: stale.projectId } });
    fireEvent.click(screen.getByRole("button", { name: "저장된 소재 불러오기" }));
    const button = await screen.findByRole("button", { name: "선택한 1개 소재 가져오기" });
    db.removedProjectIds = [stale.projectId];
    fireEvent.click(button);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("원본 작품을 가져올 수 없어요");
    await act(async () => { window.dispatchEvent(new Event("test-project-library-updated")); });
    expect(screen.queryByRole("option", { name: stale.title })).toBeNull();
  });
  it("새 콘티 저장 후 원본 이미지 전체를 복제하지 않는 작은 소재 탐색 색인을 남긴다", async () => {
    const document = { ...createEmptyPlotrDocument("fresh-source"), title: "새 저장 콘티", assets: [asset] };
    expect((await savePlotrDocument(document)).savedToDevice).toBe(true);
    const rows = JSON.parse(db.values.get(key) ?? "[]");
    expect(rows).toContainEqual({ projectId: document.projectId, title: document.title, assetCount: 1, updatedAtIso: expect.any(String) });
    expect(db.values.get(key)).not.toContain("원본 설명");
  });
});
