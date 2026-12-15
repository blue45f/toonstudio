// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyPlotrDocument } from "./story-beat-device-store";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import { PlotrConsistencyAssetStrip, type PlotrConsistencyAssetStripProps } from "./StoryBeatConsistencyAssetStrip";
import { captureStoryAssetDeletion, restoreDeletedStoryAsset } from "./story-asset-undo";
import type { PlotrConsistencyAsset, PlotrDocumentState } from "./story-beat-types";

const actor = vi.hoisted(() => ({ ownerId: "author-a", revision: 0 }));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => actor.ownerId }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => actor.ownerId,
  getAuthSessionRevision: () => actor.revision,
}));
vi.mock("./story-image-copy", () => ({ storyImageText: (ko: string) => ko }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: vi.fn().mockRejectedValue(new Error("테스트에서는 기기 DB를 사용하지 않음")),
}));
vi.mock("./StoryAssetImageInput", () => ({ StoryAssetImageInput: () => null }));
vi.mock("./StoryAssetImageImport", () => ({ StoryAssetImageImport: () => null }));
vi.mock("./StoryProjectAssetImport", () => ({ StoryProjectAssetImport: () => null }));

function asset(id: string): PlotrConsistencyAsset {
  return { id, category: "character", name: "소재 " + id, visualNote: "", swatchOklch: "oklch(0.6 0.1 200)", costumeOrMaterial: "" };
}
function fixture(projectId = "project-a"): PlotrDocumentState {
  return {
    ...createEmptyPlotrDocument(projectId),
    assets: [asset("a"), asset("b"), asset("c")],
    cuts: parseScriptToPlotrCuts({ script: "[컷 1] 첫 장면\n민지: 시작\n[컷 2] 둘째 장면", format: "webtoon", inputMode: "script" })
      .map((cut, index) => ({ ...cut, referencedAssetIds: index === 0 ? ["a", "b", "c"] : ["b"] })),
  };
}
function receipt(document: PlotrDocumentState) {
  const deletion = captureStoryAssetDeletion(document, "b", "author-a");
  if (!deletion) throw new Error("삭제 복원 시험 자료가 없음");
  return deletion;
}
function removeB(document: PlotrDocumentState): PlotrDocumentState {
  return { ...document, assets: document.assets.filter((entry) => entry.id !== "b"), cuts: document.cuts.map((cut) => ({ ...cut, referencedAssetIds: cut.referencedAssetIds.filter((id) => id !== "b") })) };
}

beforeEach(() => { actor.ownerId = "author-a"; actor.revision = 0; });
afterEach(() => { cleanup(); });

describe("소재 삭제의 부분 복원", () => {
  it("소재의 원래 순서와 모든 컷 참조를 되돌린다", () => {
    const original = fixture();
    const restored = restoreDeletedStoryAsset(removeB(original), receipt(original), "author-a");
    expect(restored?.assets).toEqual(original.assets);
    expect(restored?.cuts.map((cut) => cut.referencedAssetIds)).toEqual([["a", "b", "c"], ["b"]]);
    expect(restored?.cuts[0]?.id).toBe(original.cuts[0]?.id);
  });

  it("삭제 뒤의 새 소재·다른 외형·수동 대사·참조 해제를 덮어쓰지 않는다", () => {
    const original = fixture();
    const deleted = removeB(original);
    const current: PlotrDocumentState = {
      ...deleted, title: "그 뒤 수정한 제목",
      assets: [...deleted.assets.map((entry) => entry.id === "c" ? { ...entry, visualNote: "새 외형" } : entry), asset("x")],
      cuts: deleted.cuts.map((cut, index) => index === 0 ? {
        ...cut, actionSummary: "직접 편집한 지문",
        dialogues: cut.dialogues.map((line) => ({ ...line, text: "새 대사" })),
        referencedAssetIds: ["c", "x"],
      } : cut),
    };
    const restored = restoreDeletedStoryAsset(current, receipt(original), "author-a");
    expect(restored?.title).toBe("그 뒤 수정한 제목");
    expect(restored?.assets.map((entry) => entry.id)).toEqual(["a", "b", "c", "x"]);
    expect(restored?.assets.find((entry) => entry.id === "c")?.visualNote).toBe("새 외형");
    expect(restored?.cuts[0]?.actionSummary).toBe("직접 편집한 지문");
    expect(restored?.cuts[0]?.dialogues[0]?.text).toBe("새 대사");
    expect(restored?.cuts[0]?.referencedAssetIds).toEqual(["b", "c", "x"]);
    expect(restored?.cuts[0]?.referencedAssetIds).not.toContain("a");
  });

  it("삭제 뒤 수동으로 바꾼 소재·참조 상대 순서는 유지한다", () => {
    const original = fixture();
    const deleted = removeB(original);
    const current = { ...deleted, assets: [...deleted.assets].reverse(), cuts: deleted.cuts.map((cut) => ({ ...cut, referencedAssetIds: ["c", "a"] })) };
    const restored = restoreDeletedStoryAsset(current, receipt(original), "author-a");
    expect(restored?.assets.map((entry) => entry.id)).toEqual(["b", "c", "a"]);
    expect(restored?.cuts[0]?.referencedAssetIds).toEqual(["b", "c", "a"]);
  });

  it("동일 ID가 다른 원문으로 재사용된 컷이나 새로 만든 컷에는 옛 참조를 넣지 않는다", () => {
    const original = fixture();
    const deleted = removeB(original);
    const first = deleted.cuts[0];
    if (!first) throw new Error("컷 시험 자료가 없음");
    const current = { ...deleted, cuts: [{ ...first, scriptSource: "새 원문", referencedAssetIds: ["x"] }, { ...first, id: "new-cut", referencedAssetIds: [] }] };
    const restored = restoreDeletedStoryAsset(current, receipt(original), "author-a");
    expect(restored?.cuts.map((cut) => cut.referencedAssetIds)).toEqual([["x"], []]);
    expect(restored?.cuts).toHaveLength(2);
  });

  it("이미 복원된 참조는 중복시키지 않고 사라진 컷을 다시 만들지 않는다", () => {
    const original = fixture();
    const deleted = removeB(original);
    const current = { ...deleted, cuts: deleted.cuts.slice(0, 1).map((cut) => ({ ...cut, referencedAssetIds: ["b", "x"] })) };
    const restored = restoreDeletedStoryAsset(current, receipt(original), "author-a");
    expect(restored?.cuts).toHaveLength(1);
    expect(restored?.cuts[0]?.referencedAssetIds).toEqual(["b", "x"]);
  });

  it("다른 작품·소유자나 다시 생성한 동일 소재에 적용하지 않는다", () => {
    const original = fixture();
    const deleted = removeB(original);
    const deletion = receipt(original);
    expect(restoreDeletedStoryAsset({ ...deleted, projectId: "project-b" }, deletion, "author-a")).toBeNull();
    expect(restoreDeletedStoryAsset(deleted, deletion, "author-b")).toBeNull();
    expect(restoreDeletedStoryAsset({ ...deleted, assets: [...deleted.assets, asset("b")] }, deletion, "author-a")).toBeNull();
    expect(restoreDeletedStoryAsset({ ...deleted, assets: [...deleted.assets, { ...asset("different"), name: "소재 b" }] }, deletion, "author-a")).toBeNull();
    expect(captureStoryAssetDeletion(original, "missing", "author-a")).toBeNull();
  });

  it("소재 한도를 넘기지 않으며 거절된 복원은 현재 문서를 바꾸지 않는다", () => {
    const original = fixture();
    const current = { ...removeB(original), assets: Array.from({ length: 200 }, (_, index) => asset("new-" + index)) };
    const before = JSON.stringify(current);
    expect(restoreDeletedStoryAsset(current, receipt(original), "author-a")).toBeNull();
    expect(JSON.stringify(current)).toBe(before);
  });
});

function editor(initial: PlotrDocumentState) {
  let current = initial;
  const update: PlotrConsistencyAssetStripProps["onUpdateDocument"] = (updater) => {
    current = updater(current);
    view.rerender(element());
    return true;
  };
  function element() {
    return <PlotrConsistencyAssetStrip document={current} primaryCut={current.cuts[0] ?? null} onUpdateDocument={update} />;
  }
  const view = render(element());
  return {
    document: () => current,
    replace: (next: PlotrDocumentState) => { current = next; view.rerender(element()); },
    refresh: () => { view.rerender(element()); },
  };
}

function confirmDeleteB() {
  fireEvent.click(screen.getByRole("button", { name: "소재 b 소재 삭제" }));
  fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
}

describe("소재 삭제 되돌리기 화면의 저장·범위 경계", () => {
  it("소재 저장 대기 중 같은 계정으로 다시 로그인해도 이전 세션의 적용을 거절한다", async () => {
    const original = fixture();
    const issued: boolean[] = [];
    const update: PlotrConsistencyAssetStripProps["onUpdateDocument"] = async (updater, _notice, guard) => {
      updater(original);
      issued.push(guard?.() === true);
      await Promise.resolve();
      actor.revision += 1;
      issued.push(guard?.() === true);
      return issued[1] === true;
    };
    render(<PlotrConsistencyAssetStrip document={original} primaryCut={original.cuts[0] ?? null} onUpdateDocument={update} />);
    confirmDeleteB();
    await waitFor(() => expect(issued).toHaveLength(2));
    expect(issued).toEqual([true, false]);
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
  });

  it("같은 자리에서 비우기를 두 번 눌러도 삭제 확인 전에는 컷 참조를 보존한다", async () => {
    const original = fixture();
    const harness = editor({ ...original, assets: original.assets.map((entry) => entry.id === "b" ? { ...entry, visualNote: "빨간 모자" } : entry) });
    fireEvent.click(screen.getByRole("button", { name: "소재 b 외형 비우고 빈 슬롯으로 되돌리기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "소재 b 소재 삭제" }).closest("fieldset")?.disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "소재 b 소재 삭제" }));
    expect(screen.getByRole("status").textContent).toContain("컷 2개");
    expect(harness.document().assets[1]).toMatchObject({ id: "b", visualNote: "" });
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("button", { name: "삭제 확인" })).toBeNull();
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
    expect(harness.document().cuts).toEqual(original.cuts);
  });

  it("삭제 확인 중 원고가 갱신되면 이전 확인을 닫는다", () => {
    const original = fixture();
    const harness = editor(original);
    fireEvent.click(screen.getByRole("button", { name: "소재 b 소재 삭제" }));
    expect(screen.getByRole("button", { name: "삭제 확인" })).toBeTruthy();
    harness.replace({ ...original, title: "바뀐 원고" });
    expect(screen.queryByRole("button", { name: "삭제 확인" })).toBeNull();
    expect(harness.document().assets).toEqual(original.assets);
  });

  it("실제 삭제 성공 뒤에만 되돌리기를 제공하고 순서와 참조를 함께 복원한다", async () => {
    const harness = editor(fixture());
    confirmDeleteB();
    await screen.findByRole("button", { name: "삭제 되돌리기" });
    expect(harness.document().assets.map((entry) => entry.id)).toEqual(["a", "c"]);
    expect(harness.document().cuts[0]?.referencedAssetIds).toEqual(["a", "c"]);
    fireEvent.click(screen.getByRole("button", { name: "삭제 되돌리기" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull());
    expect(harness.document().assets.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(harness.document().cuts[0]?.referencedAssetIds).toEqual(["a", "b", "c"]);
  });

  it("저장이 거절된 삭제로 복원할 복제 소재를 만들지 않는다", async () => {
    const original = fixture();
    const update: PlotrConsistencyAssetStripProps["onUpdateDocument"] = async (updater) => { updater(original); return false; };
    render(<PlotrConsistencyAssetStrip document={original} primaryCut={original.cuts[0] ?? null} onUpdateDocument={update} />);
    confirmDeleteB();
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
    expect(screen.getByTestId("plotr-asset-chip-b")).toBeTruthy();
  });

  it("저장 예외를 화면에 알리고 삭제 되돌리기를 성공으로 표시하지 않는다", async () => {
    const original = fixture();
    const update: PlotrConsistencyAssetStripProps["onUpdateDocument"] = async (updater) => { updater(original); throw new Error("저장 실패 시험"); };
    render(<PlotrConsistencyAssetStrip document={original} primaryCut={original.cuts[0] ?? null} onUpdateDocument={update} />);
    confirmDeleteB();
    expect((await screen.findByRole("alert")).textContent).toBe("저장 실패 시험");
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
  });

  it.each(["project", "owner"] as const)("%s 변경 후에는 이전 삭제 기록을 사용할 수 없다", async (change) => {
    const harness = editor(fixture());
    confirmDeleteB();
    await screen.findByRole("button", { name: "삭제 되돌리기" });
    if (change === "project") harness.replace(fixture("project-b"));
    else { actor.ownerId = "author-b"; actor.revision += 1; harness.refresh(); }
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
    if (change === "project") harness.replace(fixture());
    else { actor.ownerId = "author-a"; actor.revision += 1; harness.refresh(); }
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
  });

  it("저장 중 작품을 바꾸면 늦게 도착한 성공이 새 작품에 되돌리기를 남기지 않는다", async () => {
    const original = fixture();
    let finish: (applied: boolean) => void = () => { throw new Error("저장 대기 시험이 시작되지 않음"); };
    const completion = new Promise<boolean>((resolve) => { finish = resolve; });
    const update: PlotrConsistencyAssetStripProps["onUpdateDocument"] = (updater) => { updater(original); return completion; };
    const view = render(<PlotrConsistencyAssetStrip document={original} primaryCut={original.cuts[0] ?? null} onUpdateDocument={update} />);
    confirmDeleteB();
    const next = fixture("project-b");
    view.rerender(<PlotrConsistencyAssetStrip document={next} primaryCut={next.cuts[0] ?? null} onUpdateDocument={update} />);
    await act(async () => { finish(true); await completion; });
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
    expect(screen.getByTestId("plotr-asset-chip-b")).toBeTruthy();
  });

  it("같은 계정으로 돌아와도 이전 인증 세대의 비동기 삭제는 복원할 수 없다", async () => {
    const original = fixture();
    let finish: (applied: boolean) => void = () => { throw new Error("저장 대기 시험이 시작되지 않음"); };
    const completion = new Promise<boolean>((resolve) => { finish = resolve; });
    const update: PlotrConsistencyAssetStripProps["onUpdateDocument"] = (updater) => { updater(original); return completion; };
    render(<PlotrConsistencyAssetStrip document={original} primaryCut={original.cuts[0] ?? null} onUpdateDocument={update} />);
    confirmDeleteB();
    actor.revision += 2;
    await act(async () => { finish(true); await completion; });
    expect(screen.queryByRole("button", { name: "삭제 되돌리기" })).toBeNull();
  });
});
