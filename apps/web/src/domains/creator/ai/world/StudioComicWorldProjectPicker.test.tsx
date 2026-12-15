// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyStudioComicWorldDocument, type StudioComicWorldDocument } from "@toonstudio/contracts/studio-comic-world";

import { useApp } from "@/shared/lib/store";
import { createStudioProject, trashStudioProject } from "../../project/project-library-store";
import { withLoreEntryDefaults, type StudioLoreEntry } from "../../planning/studio-world-lore";
import { readStudioWorldLore, saveStudioWorldLoreEntries } from "../../planning/studio-world-lore-store";
import { StudioComicWorldImports } from "./StudioComicWorldImports";
import { StudioComicWorldProjectPicker } from "./StudioComicWorldProjectPicker";
import { initialStudioComicWorldState } from "./studio-comic-world-sync";
import { worldDeferred } from "./studio-comic-world-test-support";
import type { StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";
import * as projectSource from "./studio-comic-world-project-source";

const PROJECT = "native-planning-project";
const WORK = "published-work-different-id";
const originalAuth = (() => { const { userId, authGeneration, sessionToken } = useApp.getState(); return { userId, authGeneration, sessionToken }; })();
const place = withLoreEntryDefaults({ id: "source-place", kind: "place", name: "기획 정본의 등대", aliases: ["등대"],
  summary: "푸른 지붕과 붉은 창문", details: "입구는 바다를 향하고 나선 계단이 안쪽에 있다.", eraLabel: "", timelineOrder: null,
  relatedEntryIds: [], characterIds: [], origin: "authored", appliesToWorkIds: [WORK] });
const rule = withLoreEntryDefaults({ ...place, id: "source-rule", kind: "rule", name: "밤의 법칙", summary: "해가 진 뒤 등대 불은 켜지지 않는다.", details: "", aliases: [], appliesToWorkIds: [] });

function seed(id = PROJECT, entries: readonly StudioLoreEntry[] = [place, rule]) {
  createStudioProject(localStorage, { id, title: "기획 프로젝트 제목", kind: "webtoon", createdAt: "2026-12-09T00:00:00.000Z" });
  saveStudioWorldLoreEntries(localStorage, id, entries);
}
function controller(): StudioComicWorldLibraryController {
  return { state: { ...initialStudioComicWorldState(null), ready: true, status: "local" },
    saveDocument: vi.fn(async () => {}), sync: vi.fn(async () => {}), retry: vi.fn(async () => {}),
    resolveConflict: vi.fn(async () => {}), resolveDeviceConflict: vi.fn(async () => {}) };
}
async function chooseProject() {
  fireEvent.click(screen.getByRole("button", { name: "이 기기의 기획 프로젝트에서 가져오기" }));
  await screen.findByRole("combobox", { name: "기획 프로젝트 선택" });
  fireEvent.change(screen.getByRole("combobox", { name: "기획 프로젝트 선택" }), { target: { value: PROJECT } });
  fireEvent.click(screen.getByRole("button", { name: "선택한 프로젝트의 세계관 미리보기" }));
}

beforeEach(() => { localStorage.clear(); useApp.setState({ userId: null, authGeneration: 1, sessionToken: null }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); useApp.setState(originalAuth); });

describe("기기 기획 프로젝트에서 세계관을 명시적으로 가져오기", () => {
  it("실제 native 목록만 읽고 휴지통 프로젝트를 제외하며 잘못된 ID를 거절한다", async () => {
    seed(); seed("deleted-project"); trashStudioProject(localStorage, "deleted-project");
    const write = vi.spyOn(Storage.prototype, "setItem");
    expect(await projectSource.listStudioComicWorldProjects(localStorage)).toEqual([expect.objectContaining({ id: PROJECT })]);
    await expect(projectSource.readStudioComicWorldProjectSource(localStorage, "..")).rejects.toThrow("올바른 기획 프로젝트");
    await expect(projectSource.readStudioComicWorldProjectSource(localStorage, "deleted-project")).rejects.toThrow("삭제되었거나");
    await expect(projectSource.readStudioComicWorldProjectSource(localStorage, WORK)).rejects.toThrow("이 기기에 없어요");
    expect(write).not.toHaveBeenCalled();
  });

  it("work ID와 다른 프로젝트를 미리 본 뒤 선택한 원문만 새 ID·검토 권한으로 복사한다", async () => {
    seed(); const library = controller();
    const before = readStudioWorldLore(localStorage, PROJECT);
    render(<StudioComicWorldImports library={library} workId={WORK} />);
    await chooseProject();
    await screen.findByText("세계관 미리보기: 기획 프로젝트 제목");
    expect(library.saveDocument).not.toHaveBeenCalled();
    expect(screen.getByText(/푸른 지붕과 붉은 창문[\s\S]*입구는 바다를 향하고 나선 계단이 안쪽에 있다\./u)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /기획 정본의 등대/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /밤의 법칙/ }));
    fireEvent.click(screen.getByRole("button", { name: "선택한 자료 가져오기" }));
    await waitFor(() => expect(library.saveDocument).toHaveBeenCalledOnce());
    const saved = vi.mocked(library.saveDocument).mock.calls[0]?.[0];
    expect(saved?.places[0]).toMatchObject({ name: place.name, description: `${place.summary}\n\n${place.details}`, rightsStatus: "review_required", canSendToExternalProvider: false });
    expect(saved?.places[0]?.id).not.toBe(place.id);
    expect(saved?.rules[0]).toMatchObject({ active: false });
    expect(saved?.rules[0]?.id).not.toBe(rule.id);
    expect(readStudioWorldLore(localStorage, PROJECT)).toEqual(before);
  });

  it("기기 저장 실패 뒤 같은 선택을 다시 저장할 때 장소를 중복 복사하지 않는다", async () => {
    seed(); const attempts: StudioComicWorldDocument[] = [];
    function Harness() {
      const [document, setDocument] = useState(emptyStudioComicWorldDocument);
      const base = controller();
      const library: StudioComicWorldLibraryController = { ...base, state: { ...base.state, document },
        saveDocument: async next => { attempts.push(next); setDocument(next); if (attempts.length === 1) throw new Error("기기 저장 실패"); } };
      return <StudioComicWorldImports library={library} workId={WORK} />;
    }
    render(<Harness />); await chooseProject();
    fireEvent.click(await screen.findByRole("checkbox", { name: /기획 정본의 등대/ }));
    fireEvent.click(screen.getByRole("button", { name: "선택한 자료 가져오기" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("기기 저장 실패"));
    fireEvent.click(screen.getByRole("button", { name: "선택한 자료 가져오기" }));
    await waitFor(() => expect(attempts).toHaveLength(2));
    expect(attempts[1]?.places).toHaveLength(1);
    expect(attempts[1]?.places[0]?.id).toBe(attempts[0]?.places[0]?.id);
  });

  it.each(["deleted", "changed"] as const)("미리보기 뒤 원본이 %s 상태가 되면 선택을 보존하고 복사를 막는다", async kind => {
    seed(); const library = controller(); render(<StudioComicWorldImports library={library} workId={WORK} />);
    await chooseProject();
    fireEvent.click(await screen.findByRole("checkbox", { name: /기획 정본의 등대/ }));
    if (kind === "deleted") trashStudioProject(localStorage, PROJECT);
    else saveStudioWorldLoreEntries(localStorage, PROJECT, [{ ...place, details: "다른 창에서 바뀐 원문" }, rule]);
    fireEvent.click(screen.getByRole("button", { name: "선택한 자료 가져오기" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(kind === "deleted" ? "삭제되었거나" : "세계관이 바뀌었어요"));
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /기획 정본의 등대/ }).checked).toBe(true);
    expect(library.saveDocument).not.toHaveBeenCalled();
  });

  it.each(["userId", "authGeneration", "sessionToken"] as const)("%s 변경 후 이전 미리보기 응답과 선택을 현재 화면에 반영하지 않는다", async field => {
    seed(); useApp.setState({ userId: "actor-a", authGeneration: 1, sessionToken: "fixture-session-before" });
    const source = await projectSource.readStudioComicWorldProjectSource(localStorage, PROJECT);
    const gate = worldDeferred<projectSource.StudioComicWorldProjectSource>();
    const reader = vi.spyOn(projectSource, "readStudioComicWorldProjectSource").mockReturnValueOnce(gate.promise);
    const choose = vi.fn(); render(<StudioComicWorldProjectPicker onChoose={choose} />);
    await chooseProject(); await waitFor(() => expect(reader).toHaveBeenCalledOnce());
    act(() => useApp.setState(field === "userId" ? { userId: "actor-b", authGeneration: 2 }
      : field === "authGeneration" ? { authGeneration: 2 } : { sessionToken: "fixture-session-after" }));
    await act(async () => { gate.resolve(source); });
    expect(choose).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox", { name: "기획 프로젝트 선택" })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "이 기기의 기획 프로젝트에서 가져오기" }).disabled).toBe(false);
  });
});
