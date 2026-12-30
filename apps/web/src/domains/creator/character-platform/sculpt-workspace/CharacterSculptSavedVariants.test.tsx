// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { createCharacterVariantRequests } from "./character-saved-appearance";
import { CharacterShaperSavedVariants } from "./CharacterSculptSavedVariants";

afterEach(cleanup);

function setup() {
  const host = {
    activeModelId: "first", status: "ready", libraryEntries: [{ id: "other", name: "레인저" }],
    savedFullStates: { 달리기: { modelId: "other" }, 원본없음: { modelId: "missing" } },
    loadModelFromLibraryEntry: vi.fn(), handleLoadFullLocal: vi.fn<() => Promise<boolean>>(),
  };
  const close = vi.fn();
  function Source({ overrides = {}, visible = true }: { overrides?: Record<string, unknown>; visible?: boolean }) {
    const [model, setModel] = useState({ activeModelId: "first", status: "ready" });
    return <CharacterShaperSavedVariants h={vrmPoserHostFixture({ ...host, ...model, ...overrides,
      loadModelFromLibraryEntry: (entry: { id: string }) => {
        host.loadModelFromLibraryEntry(entry);
        setModel({ activeModelId: entry.id, status: "loading" });
      },
    })} disabled={false} visible={visible} onRestore={close} />;
  }
  const view = render(<Source />);
  const select = screen.getByRole("combobox");
  fireEvent.change(select, { target: { value: "달리기" } });
  return { host, close, rerender: (overrides: Record<string, unknown>, visible = true) => view.rerender(<Source overrides={overrides} visible={visible} />) };
}

it("원본 모델을 불러오던 중 검색을 지워도 선택한 외형을 한 번만 적용한다", async () => {
  const { host, close, rerender } = setup();
  host.handleLoadFullLocal.mockResolvedValue(true);
  rerender({ activeModelId: "other", status: "loading" }, false);
  await act(async () => rerender({ activeModelId: "other", status: "ready" }, false));
  expect(host.handleLoadFullLocal).toHaveBeenCalledExactlyOnceWith("달리기");
  expect(close).toHaveBeenCalledOnce();
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("등록된 원본을 로드하고 실제 저작 문서가 준비된 뒤 변형 적용이 끝나야 닫는다", async () => {
  const { host, close, rerender } = setup();
  const absent = screen.getByRole("option", { name: /원본없음/ }) as HTMLOptionElement;
  expect(absent.disabled).toBe(true);
  expect(host.loadModelFromLibraryEntry).toHaveBeenCalledWith(host.libraryEntries[0]);
  rerender({ activeModelId: "other", status: "loading" });
  rerender({ activeModelId: "other", status: "ready", vrmCreativeReadOnly: true });
  expect(host.handleLoadFullLocal).not.toHaveBeenCalled();
  let complete!: (ok: boolean) => void;
  host.handleLoadFullLocal.mockReturnValue(new Promise<boolean>(resolve => { complete = resolve; }));
  rerender({ activeModelId: "other", status: "ready" });
  expect(host.handleLoadFullLocal).toHaveBeenCalledWith("달리기");
  expect(close).not.toHaveBeenCalled();
  await act(async () => complete(true));
  expect(close).toHaveBeenCalledTimes(1);
});

it("원본 로드 또는 적용 실패는 다른 인물에 덮어쓰지 않고 실패 이유를 표시한다", async () => {
  const { host, close, rerender } = setup();
  rerender({ activeModelId: "other", status: "error" });
  expect(screen.getByRole("alert").textContent).toContain("원본");
  expect(host.handleLoadFullLocal).not.toHaveBeenCalled();
  rerender({ activeModelId: "other", status: "ready" });
  host.handleLoadFullLocal.mockResolvedValue(false);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "달리기" } });
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("다시 선택"));
  expect(close).not.toHaveBeenCalled();
});

it("전체는 바로 열고 외형만은 원본 모델 전환 없이 현재 인물의 저장본만 선택한다", () => {
  const source = { modelId: "lumi", characterDocumentV3: "{}" };
  const host = {
    status: "ready", activeModelId: "lumi", savedFullStates: {
      교복: source, 예전옷: { modelId: "lumi" }, 원본교체: { modelId: "other", characterDocumentV3: "{}" },
    },
    libraryEntries: [{ id: "other", name: "다른 인물" }],
    handleLoadFullLocal: vi.fn(), loadModelFromLibraryEntry: vi.fn(), recallAppearance: vi.fn(() => "applied"),
  };
  const restored = vi.fn();
  render(<CharacterShaperSavedVariants h={vrmPoserHostFixture(host)} disabled={false} onRestore={restored} />);
  const select = screen.getByRole("combobox", { name: "저장한 변형 열기" });
  expect(screen.getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("option", { name: /원본교체/u })).toHaveProperty("disabled", false);
  fireEvent.click(screen.getByRole("button", { name: "외형만" }));
  expect(screen.getByRole("option", { name: /원본교체/u })).toHaveProperty("disabled", true);
  expect(screen.getByRole("option", { name: /예전옷/u })).toHaveProperty("disabled", true);
  fireEvent.change(select, { target: { value: "원본교체" } });
  expect(host.recallAppearance).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: "교복" } });
  expect(host.recallAppearance).toHaveBeenCalledWith("교복", source, "appearance");
  expect(host.handleLoadFullLocal).not.toHaveBeenCalled();
  expect(host.loadModelFromLibraryEntry).not.toHaveBeenCalled();
  expect(restored).toHaveBeenCalledOnce();
  expect(screen.getByRole("status").textContent).toContain("포즈");
  expect(select).toHaveProperty("value", "");
});

it.each([["헤어만", "hair"], ["의상만", "outfit"]] as const)("%s 선택은 범위를 명시하고 실패해도 전체 불러오기로 바꾸지 않는다", (label, scope) => {
  const source = { modelId: "hero", characterDocumentV3: "{}" };
  const host = {
    status: "ready", activeModelId: "hero", savedFullStates: { 봄: source, 겨울: { modelId: "other", characterDocumentV3: "{}" } },
    libraryEntries: [{ id: "other", name: "다른 인물" }],
    recallAppearance: vi.fn(() => "incompatible").mockReturnValueOnce("incompatible").mockReturnValueOnce("applied"),
    handleLoadFullLocal: vi.fn(), loadModelFromLibraryEntry: vi.fn(),
  };
  const restored = vi.fn();
  const panel = render(<CharacterShaperSavedVariants h={vrmPoserHostFixture(host)} disabled={false} onRestore={restored} />);
  const select = screen.getByRole("combobox", { name: "저장한 변형 열기" });
  const scopeButton = screen.getByRole("button", { name: label });
  fireEvent.click(scopeButton);
  expect(scopeButton.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "전체" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("option", { name: /겨울/u })).toHaveProperty("disabled", true);
  expect(screen.getByText(/장식은 유지해요/u)).toBeDefined();
  fireEvent.change(select, { target: { value: "봄" } });
  expect(host.recallAppearance).toHaveBeenCalledWith("봄", source, scope);
  expect(screen.getByRole("alert").textContent).toContain(label.slice(0, -1));
  expect(restored).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: "봄" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain(label);
  expect(host.handleLoadFullLocal).not.toHaveBeenCalled();
  expect(host.loadModelFromLibraryEntry).not.toHaveBeenCalled();
  expect(restored).toHaveBeenCalledOnce();
  panel.rerender(<CharacterShaperSavedVariants h={vrmPoserHostFixture(host)} disabled onRestore={restored} />);
  expect(scopeButton).toHaveProperty("disabled", true);
  expect(select).toHaveProperty("disabled", true);
});

it("다른 메뉴의 전체 복원 중이거나 저장 중이면 외형 적용을 예약하지 않는다", () => {
  const variantRequests = createCharacterVariantRequests();
  const pending = {};
  expect(variantRequests.start(pending)).toBe(true);
  expect(variantRequests.start({})).toBe(false);
  variantRequests.finish({});
  expect(variantRequests.pending).toBe(pending);
  const h = { status: "ready", activeModelId: "lumi", savedFullStates: { 봄: { modelId: "lumi", characterDocumentV3: "{}" } },
    variantRequests, recallAppearance: vi.fn(() => "incompatible") };
  const close = vi.fn();
  const view = (saving: boolean) => <CharacterShaperSavedVariants h={vrmPoserHostFixture({ ...h, appearanceSaving: saving })} disabled={false} onRestore={close} />;
  const panel = render(view(false));
  const select = screen.getByRole("combobox");
  fireEvent.click(screen.getByRole("button", { name: "외형만" }));
  fireEvent.change(select, { target: { value: "봄" } });
  expect(screen.getByRole("alert").textContent).toContain("다시 선택");
  variantRequests.finish(pending);
  panel.rerender(view(true));
  expect(select).toHaveProperty("disabled", true);
  panel.rerender(view(false));
  expect(h.recallAppearance).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: "봄" } });
  expect(screen.getByRole("alert").textContent).toContain("맞지 않는 외형");
  expect(close).not.toHaveBeenCalled();
});
