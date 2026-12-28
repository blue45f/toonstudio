// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import { openStudio } from "./studio-vrm-pose-history.test-fixture";
import { poserTestHost } from "./studio-vrm-poser-host.test-fixture";
import { serializeFullVrmState } from "./studio-vrm-poser-utils";
import { StudioVrmPoserPanelBodyC } from "./StudioVrmPoserPanelBodyC";
import { StudioVrmSavedStateList } from "./StudioVrmSavedStateList";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

import { useI18n } from "@/shared/lib/i18n";

const originalLanguage = useI18n.getState().lang;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("ko");
});
afterEach(() => {
  cleanup();
  setTestLanguage(originalLanguage);
  vi.unstubAllGlobals();
});

const look = (modelId = "actor") => serializeFullVrmState({ modelId, characterDocumentV3: "{}" });
const button = (name: string) => screen.getByRole("button", { name });

function setup() {
  const savedFullStates = {
    Look: look(),
    Other: look("other"),
    Pose: serializeFullVrmState({ modelId: "other" }),
  };
  const handleLoadFullLocal = vi.fn<StudioVrmPoserHost["handleLoadFullLocal"]>().mockReturnValue(true);
  const handleDeleteFullLocal = vi.fn();
  const vrm = {};
  const h: StudioVrmPoserHost = poserTestHost({
    open: true, status: "ready", activeModelId: "actor", activeModelIdRef: { current: "actor" },
    vrm, vrmRef: { current: vrm }, savedFullStates, savedFullStatesRef: { current: savedFullStates },
    handleLoadFullLocal, handleDeleteFullLocal, vrmCreativeReadOnly: false,
  });
  const view = render(<StudioVrmSavedStateList h={h} />);
  return { ...view, h, load: handleLoadFullLocal, remove: handleDeleteFullLocal };
}

describe("고급 편집의 전체 상태 열기", () => {
  it("연출 탭에서 거절을 알리고 저장과 삭제는 기존 동작에 맡긴다", async () => {
    const studio = await openStudio({ withDocument: false });
    const host = studio.h();
    const savedFullStates = { Look: look(host.activeModelId) };
    const save = vi.fn<StudioVrmPoserHost["handleSaveFullLocal"]>(async () => true);
    const remove = vi.fn();
    render(<StudioVrmPoserPanelBodyC h={{
      ...host, hideOnTab: (tab) => tab !== "scene", savedFullStates, savedFullStatesRef: { current: savedFullStates },
      handleLoadFullLocal: () => false, handleSaveFullLocal: save, handleDeleteFullLocal: remove,
    }} />);
    const summary = screen.getByText("세부 조정 · 상태 저장");
    fireEvent.click(summary);
    const details = summary.closest("details");
    if (!details) throw new Error("연출 탭에 전체 상태 구역이 없습니다.");
    const panel = within(details);
    fireEvent.click(panel.getByRole("button", { name: "Look" }));
    expect((await panel.findByRole("alert")).textContent).toContain("원고와 저장 상태");
    fireEvent.click(panel.getByRole("button", { name: "저장" }));
    fireEvent.click(panel.getByRole("button", { name: "Look 전체 포저 상태 삭제" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("Look");
  }, 60_000);

  it.each<[string, StudioVrmPoserHost["handleLoadFullLocal"]]>([
    ["동기 거절", () => false],
    ["비동기 거절", async () => false],
    ["동기 예외", () => { throw new Error("원고 오류"); }],
    ["비동기 예외", async () => { throw new Error("저장 오류"); }],
  ])("%s 뒤 안내를 번역하고 같은 항목을 다시 열 수 있다", async (_case, reject) => {
    const { load, container } = setup();
    load.mockImplementationOnce(reject);
    fireEvent.click(button("Look"));
    expect((await screen.findByRole("alert")).textContent).toContain("Look · 불러오기를 마치지 못했어요");
    setTestLanguage("en");
    expect(screen.getByRole("alert").textContent).toContain("Check the current document");
    expect(hangulTexts(container)).toEqual([]);
    await act(async () => { fireEvent.click(button("Look")); });
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("저장 중 중복 열기와 삭제를 막고 선택한 버튼의 포커스를 유지한다", async () => {
    const { load, remove, h, rerender } = setup();
    const request = Promise.withResolvers<boolean>();
    load.mockReturnValueOnce(request.promise);
    const selected = button("Look");
    selected.focus();
    fireEvent.click(selected);
    rerender(<StudioVrmSavedStateList h={{ ...h, savedFullStates: { ...h.savedFullStates } }} />);
    expect(selected.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(selected);
    expect(screen.getByRole("status").textContent).toContain("Look · 불러오는 중");
    fireEvent.click(selected);
    fireEvent.click(button("Pose"));
    fireEvent.click(button("Look 전체 포저 상태 삭제"));
    expect(load).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
    await act(async () => { request.resolve(true); });
    expect(screen.queryByRole("status")).toBeNull();
    expect(selected.getAttribute("aria-disabled")).toBeNull();
    rerender(<StudioVrmSavedStateList h={{ ...h, vrmCreativeReadOnly: true }} />);
    expect(button("Look 전체 포저 상태 삭제")).toHaveProperty("disabled", true);
  });

  it("다른 모델의 원고는 원본을 안내하고 고급 전용 저장본은 그대로 연다", async () => {
    const { load } = setup();
    fireEvent.click(button("Other"));
    expect(screen.getByRole("alert").textContent).toContain("원본 캐릭터");
    expect(load).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(button("Pose")); });
    expect(load).toHaveBeenCalledWith("Pose");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("화면보다 먼저 바뀐 같은 이름의 저장본은 열지 않는다", () => {
    const { h, load } = setup();
    h.savedFullStatesRef.current = { ...h.savedFullStates, Look: look() };
    fireEvent.click(button("Look"));
    expect(screen.getByRole("alert").textContent).toContain("저장본이 바뀌었어요");
    expect(load).not.toHaveBeenCalled();
  });

  it.each(["저장본 교체", "모델 교체", "동일 모델 다시 설치", "저장본 삭제"])("%s 뒤 이전 응답은 새 요청에 영향을 주지 않는다", async (change) => {
    const { h, load, rerender } = setup();
    const previous = Promise.withResolvers<boolean>();
    const next = Promise.withResolvers<boolean>();
    load.mockReturnValueOnce(previous.promise).mockReturnValueOnce(next.promise);
    fireEvent.click(button("Look"));
    const savedFullStates = { ...h.savedFullStates };
    if (change === "저장본 교체") savedFullStates.Look = look();
    if (change === "저장본 삭제") delete savedFullStates.Look;
    const activeModelId = change === "모델 교체" ? "other" : h.activeModelId;
    const vrm = change === "동일 모델 다시 설치" ? poserTestHost({ vrm: {} }).vrm : h.vrm;
    h.activeModelIdRef.current = activeModelId;
    h.vrmRef.current = vrm;
    h.savedFullStatesRef.current = savedFullStates;
    rerender(<StudioVrmSavedStateList h={{ ...h, activeModelId, vrm, savedFullStates }} />);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(button("Pose"));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => { previous.resolve(false); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Pose");
    await act(async () => { next.resolve(true); });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
