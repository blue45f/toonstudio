// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { useApp } from "@/shared/lib/store";
import type { StarterPackCharacterArchetype, StarterPackLoadOptions } from "../studio-ai-starter-pack-types";
import { StudioCharacterArchetypePicker } from "./StudioCharacterArchetypePicker";
import { StudioCharacterCanonManager } from "./StudioCharacterCanonManager";
import { StudioCharacterCanonEditor } from "./StudioCharacterCanonEditor";
import { useStudioCharacterCanon } from "./useStudioCharacterCanon";
import { createCanonDraftFromWritingGuide, parseCharacterArchetypes } from "./studio-character-archetype";
import { buildCharacterCanonSheet, emptyCharacterCanonDocument, type CanonSheetDraft } from "./studio-character-canon";
import { emptyCanonLocalSnapshot, type CanonLocalSnapshot, type CharacterCanonLocalStore } from "./studio-character-canon-local-store";

const mocks = vi.hoisted(() => ({
  load: vi.fn<(options?: StarterPackLoadOptions) => Promise<readonly StarterPackCharacterArchetype[]>>(),
  read: vi.fn<CharacterCanonLocalStore["read"]>(), write: vi.fn<CharacterCanonLocalStore["write"]>(),
}));
vi.mock("../studio-ai-starter-pack-catalog", () => ({ getStudioAiStarterPackCatalog: () => ({ loadCharacterArchetypes: mocks.load }) }));
vi.mock("./studio-character-canon-local-store", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-character-canon-local-store")>(),
  browserCharacterCanonLocalStore: { read: mocks.read, write: mocks.write },
}));
vi.mock("./studio-character-canon-sync-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-character-canon-sync-client")>(),
  createCharacterCanonTransport: (ownerId: string) => ({
    get: async () => ({ ownerId, revision: 0, document: emptyCharacterCanonDocument(), updatedAt: null }),
    save: async (revision: number, document: ReturnType<typeof emptyCharacterCanonDocument>) => ({ ownerId, revision: revision + 1, document, updatedAt: null }),
  }),
}));

const archetype: StarterPackCharacterArchetype = {
  id: "royal_editor", labelKo: "청혼사를 첨삭하는 왕녀", speechEndings: ["~군요", "~면 좋겠어요"],
  sampleLines: ["한 번쯤은 내 이름이면 좋겠어요."], forbiddenLines: ["감히 왕녀를 넘봐?"], visualCueKo: "청혼서의 같은 단어 세 곳에 밑줄을 긋는다.",
};
const original = useApp.getState();
const saved = new Map<string | null, CanonLocalSnapshot>();
function guide() {
  const parsed = parseCharacterArchetypes([archetype])[0];
  if (!parsed) throw new Error("유형 fixture가 없어요.");
  return parsed;
}
function Library() { return <MemoryRouter><StudioCharacterCanonManager canon={useStudioCharacterCanon()} locale="ko" /></MemoryRouter>; }
function pending<T>() {
  let complete: (value: T) => void = () => { throw new Error("읽기 준비가 끝나지 않았어요."); };
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, complete };
}
async function openDraft() {
  const launcher = screen.getByRole<HTMLButtonElement>("button", { name: "50종 유형에서 시작" });
  fireEvent.click(launcher);
  fireEvent.change(await screen.findByRole("combobox", { name: "캐릭터 유형 선택" }), { target: { value: archetype.id } });
  fireEvent.click(screen.getByRole("button", { name: "이 유형으로 새 캐릭터 작성" }));
  await screen.findByRole("dialog", { name: "캐릭터 캐논 등록" });
  return launcher;
}
function fillIdentity() {
  fireEvent.change(screen.getByLabelText("캐릭터 이름"), { target: { value: "유진" } });
  fireEvent.change(screen.getByLabelText("외모 설명"), { target: { value: "작가가 정한 검은 단발과 회색 눈" } });
}

beforeEach(() => {
  vi.clearAllMocks(); saved.clear();
  useApp.setState({ userId: null, sessionToken: null, authGeneration: 1 });
  mocks.load.mockResolvedValue([archetype]);
  mocks.read.mockImplementation(async (ownerId) => saved.get(ownerId) ?? emptyCanonLocalSnapshot(ownerId));
  mocks.write.mockImplementation(async (snapshot) => { saved.set(snapshot.ownerId, snapshot); return true; });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  useApp.setState({ userId: original.userId, sessionToken: original.sessionToken, authGeneration: original.authGeneration });
});

describe("유형 선택부터 캐논 등록까지", () => {
  it("목록과 전체 미리보기만으로 저장하지 않고 이름·외모를 작성한 뒤 실제 캐논 저장 세션을 사용한다", async () => {
    const rendered = render(<Library />);
    fireEvent.click(screen.getByRole("button", { name: "50종 유형에서 시작" }));
    const selector = await screen.findByRole("combobox", { name: "캐릭터 유형 선택" });
    expect(mocks.write).not.toHaveBeenCalled();
    fireEvent.change(selector, { target: { value: archetype.id } });
    for (const line of [...archetype.speechEndings, ...archetype.sampleLines, ...archetype.forbiddenLines, archetype.visualCueKo]) expect(screen.getByText(line)).toBeTruthy();
    expect(mocks.write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이 유형으로 새 캐릭터 작성" }));
    expect((screen.getByLabelText("외모 설명") as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "캐논 등록" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(mocks.write).not.toHaveBeenCalled();
    fillIdentity();
    fireEvent.click(screen.getByRole("button", { name: "캐논 등록" }));
    await waitFor(() => expect(saved.get(null)?.document.sheets).toHaveLength(1));
    expect(saved.get(null)?.document.sheets[0]).toMatchObject({ writingGuide: guide(), referenceImage: null, referenceSource: null });
    rendered.unmount(); render(<Library />);
    fireEvent.click(await screen.findByRole("button", { name: "캐릭터 수정: 유진" }));
    expect(screen.getByText(archetype.visualCueKo)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("의상"), { target: { value: "새 파란 외투" } });
    fireEvent.click(screen.getByRole("button", { name: "캐논 저장" }));
    await waitFor(() => expect(saved.get(null)?.document.sheets[0]?.outfit).toBe("새 파란 외투"));
    expect(saved.get(null)?.document.sheets[0]?.writingGuide).toEqual(guide());
  });

  it("기기 저장 실패 뒤 현재 캐릭터와 가이드를 남기고 재시도 시 같은 ID를 저장한다", async () => {
    mocks.write.mockResolvedValueOnce(false);
    render(<Library />); await openDraft(); fillIdentity();
    fireEvent.click(screen.getByRole("button", { name: "캐논 등록" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "캐릭터 수정: 유진" })).toBeTruthy();
    const firstId = mocks.write.mock.calls[0]?.[0].document.sheets[0]?.id;
    fireEvent.click(screen.getByRole("button", { name: "동기화 다시 시도" }));
    await waitFor(() => expect(saved.get(null)?.document.sheets[0]?.id).toBe(firstId));
    expect(saved.get(null)?.document.sheets[0]?.writingGuide).toEqual(guide());
    expect(saved.get(null)?.document.sheets).toHaveLength(1);
  });

  it("편집 중 다시 선택하는 입구를 막고 재렌더·실패 후에도 입력을 보존하며 다른 캐릭터에 섞지 않는다", () => {
    const first = buildCharacterCanonSheet({ ...createCanonDraftFromWritingGuide(guide()), name: "첫 인물", appearance: "은발" }, { id: "first" });
    const second = buildCharacterCanonSheet({ name: "둘째 인물", appearance: "흑발", outfit: "", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null }, { id: "second" });
    const submitted = vi.fn<(draft: CanonSheetDraft) => readonly string[]>().mockReturnValue(["저장 실패"]);
    const rendered = render(<StudioCharacterCanonEditor sheet={first} onSubmit={submitted} onCancel={() => undefined} />);
    fireEvent.change(screen.getByLabelText("외모 설명"), { target: { value: "아직 저장하지 않은 외모" } });
    rendered.rerender(<StudioCharacterCanonEditor sheet={{ ...first, appearance: "서버의 이전 외모" }} onSubmit={submitted} onCancel={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "캐논 저장" }));
    expect(submitted).toHaveBeenLastCalledWith(expect.objectContaining({ appearance: "아직 저장하지 않은 외모", writingGuide: guide() }));
    expect((screen.getByLabelText("외모 설명") as HTMLTextAreaElement).value).toBe("아직 저장하지 않은 외모");
    rendered.rerender(<StudioCharacterCanonEditor sheet={second} onSubmit={submitted} onCancel={() => undefined} />);
    expect(screen.queryByText(archetype.visualCueKo)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "캐논 저장" }));
    expect(submitted.mock.calls.at(-1)?.[0]).not.toHaveProperty("writingGuide");
    expect(submitted.mock.calls.at(-1)?.[0].name).toBe("둘째 인물");
  });

  it("계정 전환 시 새 유형 초안을 숨기고 돌아온 계정에도 이전 콜백으로 등록하지 않는다", async () => {
    useApp.setState({ userId: "a", sessionToken: "a-token", authGeneration: 2 });
    render(<Library />);
    const launcher = await openDraft();
    fillIdentity();
    expect(launcher.isConnected).toBe(true);
    expect(launcher.disabled).toBe(true);
    expect(launcher.closest('[inert][aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByRole("button", { name: "50종 유형에서 시작" })).toBeNull();
    act(() => useApp.setState({ userId: "b", sessionToken: "b-token", authGeneration: 3 }));
    expect(screen.queryByRole("dialog", { name: "캐릭터 캐논 등록" })).toBeNull();
    expect(launcher.isConnected).toBe(false);
    act(() => useApp.setState({ userId: "a", sessionToken: "a-new-token", authGeneration: 4 }));
    expect(screen.queryByDisplayValue("유진")).toBeNull();
    await openDraft();
    expect((screen.getByLabelText("캐릭터 이름") as HTMLInputElement).value).toBe("");
    expect(saved.get("a")?.document.sheets ?? []).toHaveLength(0);
    expect(saved.get("b")?.document.sheets ?? []).toHaveLength(0);
  });
});

describe("유형 목록의 비동기 경계", () => {
  it("오류를 보여 준 뒤 재시도하고 빈 검색에서도 선택 원문을 보존한다", async () => {
    mocks.load.mockRejectedValueOnce(new Error("offline"));
    const choose = vi.fn(); render(<StudioCharacterArchetypePicker onChoose={choose} onCancel={() => undefined} />);
    expect(screen.getByRole("status").textContent).toContain("불러오는 중");
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    fireEvent.change(await screen.findByRole("combobox", { name: "캐릭터 유형 선택" }), { target: { value: archetype.id } });
    fireEvent.change(screen.getByLabelText("유형·말투 검색"), { target: { value: "없는 검색" } });
    expect(screen.getByText(/검색 결과가 없어요/u)).toBeTruthy();
    expect(screen.getByText(archetype.visualCueKo)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이 유형으로 새 캐릭터 작성" }));
    fireEvent.click(screen.getByRole("button", { name: "이 유형으로 새 캐릭터 작성" }));
    expect(choose).toHaveBeenCalledOnce();
    expect(choose).toHaveBeenCalledWith(guide());
  });

  it.each([
    { userId: "b", sessionToken: "b-token", authGeneration: 2 },
    { sessionToken: "renewed" },
    { authGeneration: 9 },
  ])("인증 범위 변경 뒤 늦은 응답을 무시한다: %j", async (change) => {
    useApp.setState({ userId: "a", sessionToken: "a-token", authGeneration: 1 });
    const old = pending<readonly StarterPackCharacterArchetype[]>();
    mocks.load.mockReturnValueOnce(old.promise).mockResolvedValueOnce([{ ...archetype, id: "current", labelKo: "현재 계정 유형" }]);
    const choose = vi.fn(); render(<StudioCharacterArchetypePicker onChoose={choose} onCancel={() => undefined} />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
    const oldSignal = mocks.load.mock.calls[0]?.[0]?.signal;
    act(() => useApp.setState(change));
    await screen.findByRole("option", { name: "현재 계정 유형" });
    await act(async () => old.complete([archetype]));
    expect(oldSignal?.aborted).toBe(true);
    expect(screen.queryByRole("option", { name: archetype.labelKo })).toBeNull();
    expect(choose).not.toHaveBeenCalled();
  });

  it("닫으면 카탈로그 요청을 취소하고 늦은 완료를 선택하지 않는다", async () => {
    const read = pending<readonly StarterPackCharacterArchetype[]>(); mocks.load.mockReturnValueOnce(read.promise);
    const choose = vi.fn(); const rendered = render(<StudioCharacterArchetypePicker onChoose={choose} onCancel={() => undefined} />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
    const signal = mocks.load.mock.calls[0]?.[0]?.signal;
    rendered.unmount(); await act(async () => read.complete([archetype]));
    expect(signal?.aborted).toBe(true); expect(choose).not.toHaveBeenCalled();
  });
});
