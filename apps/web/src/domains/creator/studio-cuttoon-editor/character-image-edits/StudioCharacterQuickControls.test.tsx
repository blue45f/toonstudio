// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserAiConfiguration, UserAiResolvedConnection } from "@/shared/ai/user-ai-types";

import { createDefaultStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { prepareCharacterImageSource, runCharacterImageEdit, type CharacterImageEditResult } from "./character-image-edit-runtime";
import type { CharacterImageEditHost } from "./character-image-edit-plan";
import { characterEditHostFixture, characterImageFixture, EDIT_PROVENANCE, RESULT_PNG, SOURCE_PNG } from "./character-image-edit.test-fixture";
import { StudioCharacterQuickControls } from "./StudioCharacterQuickControls";

const state = vi.hoisted(() => ({
  owner: "owner-a", authRevision: 10, aiRevision: 20, connected: true,
  bt: (ko: string, _en: string) => ko,
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthSessionRevision: () => state.authRevision }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => state.owner, useSession: () => ({}) }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => state.bt, translateBilingualPair: (_scope: string, ko: string, _en: string) => ko,
}));
vi.mock("@/shared/ai/user-ai-store", () => ({
  getUserAiSnapshot: () => ({ configuration: CONFIGURATION, revision: state.aiRevision }),
  useUserAi: () => ({ configuration: CONFIGURATION, revision: state.aiRevision }),
}));
vi.mock("../../ai/studio-ai-personal-image-route", () => ({ studioPersonalImageRoutes: () => state.connected ? [ROUTE] : [] }));
vi.mock("../../workspace/useStudioModalSheet", () => ({ useStudioModalSheet: vi.fn() }));
vi.mock("./character-image-edit-runtime", () => ({ prepareCharacterImageSource: vi.fn(), runCharacterImageEdit: vi.fn() }));

const CONFIGURATION: UserAiConfiguration = {
  version: 1, connections: [], assignments: { text: null, image: null, inference: null, "three-d": null },
};
const ROUTE: UserAiResolvedConnection = {
  id: "image-route", routeId: "image-route", apiKeyProfileId: "test-key", modelProfileId: "image-model",
  label: "테스트 이미지 AI", baseUrl: "https://images.example.test/v1", apiKey: "test-only-key", imageModel: "fixture-image-model", textModel: "",
  imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions", costPolicy: "provider-free-tier",
};
const RESULT: CharacterImageEditResult = { dataUrl: RESULT_PNG, width: 1, height: 1, provenance: EDIT_PROVENANCE };
const SOURCE = { dataUrl: SOURCE_PNG, width: 1, height: 1 };

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("테스트 응답이 준비되지 않았어요."); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const ui = (host: CharacterImageEditHost) => <MemoryRouter><StudioCharacterQuickControls host={host} /></MemoryRouter>;

async function openExpression() {
  fireEvent.click(screen.getByRole("button", { name: /표정 · 기본/u }));
  fireEvent.click(screen.getByRole("button", { name: /활짝 웃음/u }));
  await screen.findByRole("dialog", { name: "캐릭터 그림 수정" });
  await screen.findByRole("img", { name: "수정 전 캐릭터 그림" });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.owner = "owner-a"; state.authRevision = 10; state.aiRevision = 20; state.connected = true;
  vi.mocked(prepareCharacterImageSource).mockResolvedValue({ dataUrl: SOURCE_PNG, width: 1, height: 1 });
  vi.mocked(runCharacterImageEdit).mockResolvedValue(RESULT);
});
afterEach(cleanup);

describe("실제 캐릭터 퀵바에서 미리보기·적용", () => {
  it("프리셋 클릭만으로 원고를 바꾸지 않고, 결과 확인 후 원본 백업과 src를 한 번에 적용한다", async () => {
    const host = characterEditHostFixture();
    render(ui(host));
    await openExpression();
    expect(runCharacterImageEdit).not.toHaveBeenCalled();
    expect(host.patchEl).not.toHaveBeenCalled();
    expect(host.commit).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "원본 보관하고 적용" }).hasAttribute("disabled")).toBe(true);
    const generate = screen.getByRole("button", { name: "수정 미리보기 생성" });
    fireEvent.click(generate); fireEvent.click(generate);
    expect((await screen.findByRole("img", { name: "캐릭터 수정 결과" })).getAttribute("src")).toBe(RESULT_PNG);
    expect(runCharacterImageEdit).toHaveBeenCalledTimes(1);
    expect(runCharacterImageEdit).toHaveBeenCalledWith(expect.objectContaining({ imageModel: ROUTE.imageModel }), SOURCE,
      { expressionId: "happy" }, expect.any(AbortSignal));
    expect(host.commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원본 보관하고 적용" }));
    expect(host.commit).toHaveBeenCalledTimes(1);
    expect(host.commit).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ id: "character-a", src: RESULT_PNG, characterImagePreset: { expressionId: "happy" } }),
      expect.objectContaining({ id: "character-a-ai-edit-original", src: SOURCE_PNG, hidden: true, locked: true }),
    ]), undefined, "page-a");
    expect(host.resetPixelSelectionHistoryState).toHaveBeenCalledWith("character-a", null);
    expect(host.selected).toMatchObject({ src: SOURCE_PNG });
    expect(screen.queryByRole("dialog", { name: "캐릭터 그림 수정" })).toBeNull();
  });

  it("포즈와 의상 컨트롤도 실행 가능한 미리보기를 열며 취소는 원고를 바꾸지 않는다", async () => {
    const host = characterEditHostFixture();
    render(ui(host));
    fireEvent.click(screen.getByRole("button", { name: /포즈 · 기본 서기/u }));
    fireEvent.click(screen.getByRole("button", { name: /손 흔들기/u }));
    await screen.findByRole("dialog", { name: "캐릭터 그림 수정" });
    await screen.findByRole("img", { name: "수정 전 캐릭터 그림" });
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await screen.findByRole("img", { name: "캐릭터 수정 결과" });
    expect(runCharacterImageEdit).toHaveBeenLastCalledWith(expect.any(Object), SOURCE, { poseId: "wave" }, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole("button", { name: "결과 버리기" }));
    fireEvent.click(screen.getByRole("button", { name: /의상 · 일상 캐주얼/u }));
    fireEvent.click(screen.getByRole("button", { name: /교복 하복/u }));
    await screen.findByRole("dialog", { name: "캐릭터 그림 수정" });
    await screen.findByRole("img", { name: "수정 전 캐릭터 그림" });
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await screen.findByRole("img", { name: "캐릭터 수정 결과" });
    expect(runCharacterImageEdit).toHaveBeenLastCalledWith(expect.any(Object), SOURCE, { outfitId: "school-summer" }, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole("button", { name: "결과 버리기" }));
    expect(host.commit).not.toHaveBeenCalled();
    expect(host.patchEl).not.toHaveBeenCalled();
  });

  it("AI 미설정은 설정 경로를 안내하고 메타데이터만 적용하지 않는다", async () => {
    state.connected = false;
    const host = characterEditHostFixture();
    render(ui(host)); await openExpression();
    expect(screen.getByRole("link", { name: "AI 연결 설정" }).getAttribute("href")).toBe("/settings/ai");
    expect(screen.getByRole("button", { name: "수정 미리보기 생성" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "원본 보관하고 적용" }).hasAttribute("disabled")).toBe(true);
    expect(host.commit).not.toHaveBeenCalled();
    expect(host.patchEl).not.toHaveBeenCalled();
    expect(runCharacterImageEdit).not.toHaveBeenCalled();
  });

  it("provider 실패는 오류로 남고 원고는 그대로 유지된다", async () => {
    vi.mocked(runCharacterImageEdit).mockRejectedValue(new Error("이미지 편집이 지원되지 않아요."));
    const host = characterEditHostFixture();
    render(ui(host)); await openExpression();
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    expect((await screen.findByRole("alert")).textContent).toContain("이미지 편집이 지원되지 않아요.");
    expect(screen.getByRole("button", { name: "원본 보관하고 적용" }).hasAttribute("disabled")).toBe(true);
    expect(host.commit).not.toHaveBeenCalled();
  });

  it("읽을 수 없는 원본은 다시 읽기 전까지 생성·적용을 막고 재시도 컨트롤을 제공한다", async () => {
    vi.mocked(prepareCharacterImageSource).mockRejectedValueOnce(new Error("원본 그림을 읽지 못했어요."));
    const host = characterEditHostFixture(); render(ui(host));
    fireEvent.click(screen.getByRole("button", { name: /표정 · 기본/u }));
    fireEvent.click(screen.getByRole("button", { name: /활짝 웃음/u }));
    expect((await screen.findByRole("alert")).textContent).toContain("원본 그림을 읽지 못했어요");
    expect(screen.getByRole("button", { name: "수정 미리보기 생성" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "원본 다시 읽기" }));
    await screen.findByRole("img", { name: "수정 전 캐릭터 그림" });
    expect(prepareCharacterImageSource).toHaveBeenCalledTimes(2);
    expect(runCharacterImageEdit).not.toHaveBeenCalled();
    expect(host.commit).not.toHaveBeenCalled();
  });

  it("commit이 잠금으로 거부되면 적용 성공으로 닫지 않고 미리보기를 보존한다", async () => {
    const host = characterEditHostFixture(); vi.mocked(host.commit).mockReturnValue(false);
    render(ui(host)); await openExpression();
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await screen.findByRole("img", { name: "캐릭터 수정 결과" });
    fireEvent.click(screen.getByRole("button", { name: "원본 보관하고 적용" }));
    expect(screen.getByRole("alert").textContent).toContain("원고에 적용하지 못했어요");
    expect(screen.getByRole("img", { name: "캐릭터 수정 결과" })).toBeTruthy();
    expect(host.resetPixelSelectionHistoryState).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "캐릭터 그림 수정" })).toBeTruthy();
  });

  it("원본 비율에 맞춘 미리보기와 투명 여백 안내를 적용 전에 보여 준다", async () => {
    vi.mocked(runCharacterImageEdit).mockResolvedValueOnce({ ...RESULT, width: 200, height: 300, fittedFrom: { width: 1024, height: 1024 } });
    const host = characterEditHostFixture(); render(ui(host)); await openExpression();
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await screen.findByRole("img", { name: "캐릭터 수정 결과" });
    expect(screen.getByText(/AI가 다른 비율로 그려서/u).textContent).toContain("투명 여백");
    expect(screen.getByText(/AI가 다른 비율로 그려서/u).textContent).toContain("1024×1024 → 200×300px");
    expect(host.commit).not.toHaveBeenCalled();
  });
});

describe("미리보기 비동기 수명", () => {
  it("취소 뒤 도착한 결과를 버리고 새 요청의 미리보기만 표시한다", async () => {
    const old = deferred<CharacterImageEditResult>();
    vi.mocked(runCharacterImageEdit).mockReturnValueOnce(old.promise);
    const host = characterEditHostFixture();
    render(ui(host)); await openExpression();
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await waitFor(() => expect(runCharacterImageEdit).toHaveBeenCalledTimes(1));
    const oldSignal = vi.mocked(runCharacterImageEdit).mock.calls[0]?.[3];
    fireEvent.click(screen.getByRole("button", { name: "생성 중지" }));
    expect(oldSignal?.aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await screen.findByRole("img", { name: "캐릭터 수정 결과" });
    await act(async () => { old.resolve({ ...RESULT, dataUrl: SOURCE_PNG }); await old.promise; });
    expect(screen.getByRole("img", { name: "캐릭터 수정 결과" }).getAttribute("src")).toBe(RESULT_PNG);
    expect(runCharacterImageEdit).toHaveBeenCalledTimes(2);
    expect(host.commit).not.toHaveBeenCalled();
  });

  const switches: readonly [string, (host: CharacterImageEditHost) => CharacterImageEditHost][] = [
    ["계정", (host) => { state.owner = "owner-b"; state.authRevision += 1; return { ...host, studioAuthUserId: "owner-b", saveIntentScope: { ownerId: "owner-b", documentKey: "draft-a" } }; }],
    ["작품", (host) => ({ ...host, saveIntentScope: { ownerId: "owner-a", documentKey: "draft-b" } })],
    ["페이지", (host) => ({ ...host, currentPageId: "page-b", currentPageIdRef: { current: "page-b" } })],
    ["레이어", (host) => { const selected = characterImageFixture({ id: "character-b" }); return { ...host, selected, elements: [selected] }; }],
  ];
  it.each(switches)("%s 전환은 이전 요청을 취소하고 늦은 결과를 적용하지 않는다", async (_label, change) => {
    const pending = deferred<CharacterImageEditResult>(); vi.mocked(runCharacterImageEdit).mockReturnValueOnce(pending.promise);
    const host = characterEditHostFixture(); const view = render(ui(host)); await openExpression();
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await waitFor(() => expect(runCharacterImageEdit).toHaveBeenCalledTimes(1));
    const signal = vi.mocked(runCharacterImageEdit).mock.calls[0]?.[3];
    view.rerender(ui(change(host)));
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(RESULT); await pending.promise; });
    expect(screen.queryByRole("dialog", { name: "캐릭터 그림 수정" })).toBeNull();
    expect(host.commit).not.toHaveBeenCalled();
  });

  it.each(["원본", "AI 설정", "동일 계정 재로그인"])("%s 변경 시 같은 레이어 ID여도 준비된 결과를 적용하지 않는다", async (kind) => {
    const host = characterEditHostFixture(); const view = render(ui(host)); await openExpression();
    fireEvent.click(screen.getByRole("button", { name: "수정 미리보기 생성" }));
    await screen.findByRole("img", { name: "캐릭터 수정 결과" });
    let latest = host;
    if (kind === "원본") { const selected = characterImageFixture({ src: RESULT_PNG }); latest = { ...host, selected, elements: [selected] }; }
    else if (kind === "AI 설정") state.aiRevision += 1;
    else state.authRevision += 1;
    view.rerender(ui(latest));
    expect(screen.getByRole("alert").textContent).toContain("계정·작품·원본 또는 AI 설정이 바뀌었어요");
    expect(screen.getByRole("button", { name: "원본 보관하고 적용" }).hasAttribute("disabled")).toBe(true);
    expect(host.commit).not.toHaveBeenCalled();
  });
});

describe("기존 3D 경로와 편집 가능 상태", () => {
  it("VRM 표정·포즈는 scene preset으로 유지하고 의상은 지원되는 척하지 않는다", () => {
    const image = characterImageFixture({ flipped: true, vrmScene: createDefaultStudioVrmSceneDocument() });
    const host = characterEditHostFixture({ selected: image, elements: [image] });
    render(ui(host));
    fireEvent.click(screen.getByRole("button", { name: /표정 · 기본/u }));
    fireEvent.click(screen.getByRole("button", { name: /활짝 웃음/u }));
    expect(host.patchEl).toHaveBeenLastCalledWith(image.id, { vrmScene: { ...image.vrmScene, presetSelection: { expressionId: "happy" } } });
    fireEvent.click(screen.getByRole("button", { name: /포즈 · 기본 서기/u }));
    fireEvent.click(screen.getByRole("button", { name: /손 흔들기/u }));
    expect(host.patchEl).toHaveBeenLastCalledWith(image.id, { vrmScene: { ...image.vrmScene, presetSelection: { poseId: "wave" } } });
    expect(screen.getByRole("button", { name: /의상 ·/u }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 상태 초기화" }));
    expect(host.patchEl).toHaveBeenLastCalledWith(image.id, { flipped: false,
      vrmScene: { ...image.vrmScene, presetSelection: { expressionId: "neutral", poseId: "standing" } } });
    expect(runCharacterImageEdit).not.toHaveBeenCalled();
    expect(prepareCharacterImageSource).not.toHaveBeenCalled();
    expect(host.commit).not.toHaveBeenCalled();
  });

  it("그림 선택이 없으면 수동으로 연 퀵바의 수정 버튼을 실행할 수 없다", () => {
    const host = characterEditHostFixture({ selected: null }); render(ui(host));
    expect(screen.getByRole("button", { name: /표정 ·/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /포즈 ·/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /의상 ·/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "좌우 반전" }).hasAttribute("disabled")).toBe(true);
    expect(host.patchEl).not.toHaveBeenCalled();
  });
});
