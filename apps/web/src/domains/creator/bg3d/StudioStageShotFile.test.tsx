// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageShotFile } from "./StudioStageShotFile";
import { readAssistantHostSnapshot } from "./studio-bg3d-assistant-host";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioBg3dOutputScopePorts } from "./useStudioBg3dOutputScope";
import type { StageShotFileOutcome, StageShotFilePort } from "./studio-stage-shot-file";
import { deferredCapture } from "./studio-bg3d-capture-submission.test-fixture";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
const copyText = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>().mockResolvedValue(true));
vi.mock("@/shared/lib/copy-text", () => ({ copyText }));
afterEach(cleanup);

const receipt = { name: "toonstudio-scene.psd", width: 1728, height: 972 };
const saveFile = () => vi.fn<NonNullable<StageShotFilePort["exportCurrentSceneFile"]>>().mockImplementation(async format => format === "psd"
  ? receipt : { name: format === "beauty" ? "toonstudio-scene.png" : "toonstudio-scene-art.png", width: 1215, height: 2160 });
const picker = () => screen.getByRole("combobox", { name: "장면 파일 형식" });
const save = () => screen.getByRole("button", { name: "파일 저장" });
const cancel = () => screen.getByRole("button", { name: "저장 취소" });
const resetScope = () => screen.getByRole<HTMLButtonElement>("button", { name: "전체 객체로 변경" });

describe("적용 단계의 장면 파일 저장", () => {
  it("제한된 범위를 저장 전에 알리고 전체로 변경한 뒤에도 파일 형식과 실행 취소를 유지한다", async () => {
    const change = vi.fn();
    const outputScope: StudioBg3dOutputScopePorts = {
      settings: { mode: "selected", nodeIds: ["cafe"] }, selectedCount: 0, missingCount: 0, disabled: false, error: null, change,
    };
    const host = { exportCurrentSceneFile: saveFile(), sharedCharacters: [{ elementId: "actor", label: "서연" }],
      sharedCharacterCaptureElementIds: ["actor"], includeSharedCharactersInCapture: true };
    const panel = (scope: StudioBg3dOutputScopePorts) => <StudioStageShotFile h={{ ...host, outputScope: scope }} disabled={false} />;
    const all = { ...outputScope, settings: null };
    const view = render(panel(all));
    expect(screen.queryByRole("button", { name: "전체 객체로 변경" })).toBeNull();
    view.rerender(panel(outputScope));
    fireEvent.change(picker(), { target: { value: "psd" } });
    expect(screen.getByRole("button", { name: "파일 저장", description: /객체 1개와 하위 객체만 저장해요.*인물이나 소품/u })).toBeTruthy();
    expect(screen.getByRole("status").textContent).not.toContain("원고 인물 1명 포함");
    expect(change).not.toHaveBeenCalled();
    act(() => resetScope().focus());
    fireEvent.click(resetScope());
    expect(change).toHaveBeenCalledExactlyOnceWith("all");
    expect(host.exportCurrentSceneFile).not.toHaveBeenCalled();
    view.rerender(panel(all));
    expect(document.activeElement).toBe(save());
    expect(screen.getByRole("status").textContent).toContain("원고 인물 1명 포함");
    expect(screen.queryByText(/인물이나 소품이 빠질/u)).toBeNull();
    expect(readAssistantHostSnapshot(createHost({ outputScope: all }))).not.toBe(readAssistantHostSnapshot(createHost({ outputScope })));
    view.rerender(panel(outputScope));
    expect(resetScope().disabled).toBe(false);
    await act(async () => { fireEvent.click(save()); });
    expect(host.exportCurrentSceneFile).toHaveBeenCalledExactlyOnceWith("psd", expect.any(AbortSignal));
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("출력만 막힌 동안에도 객체 제한을 해제할 수 있지만 편집 잠금은 지킨다", () => {
    const change = vi.fn();
    const outputScope: StudioBg3dOutputScopePorts = {
      settings: { mode: "excluded", nodeIds: ["desk"] }, selectedCount: 0, missingCount: 1, disabled: false, error: null, change,
    };
    const h = { outputScope, exportCurrentSceneFile: saveFile(), shotBatchBlockedReason: "장면의 객체를 확인해 주세요." };
    const view = render(<StudioStageShotFile h={h} disabled={true} />);
    expect(resetScope().disabled).toBe(true);
    view.rerender(<StudioStageShotFile h={h} disabled={false} />);
    expect(save().hasAttribute("disabled")).toBe(true);
    expect(resetScope().disabled).toBe(false);
    fireEvent.click(resetScope());
    expect(change).toHaveBeenCalledExactlyOnceWith("all");
    expect(h.exportCurrentSceneFile).not.toHaveBeenCalled();
  });

  it("객체가 사라진 경우와 변경 실패를 안내하고 촬영 중에는 출력 범위를 바꾸지 않는다", async () => {
    const task = deferredCapture<StageShotFileOutcome>();
    const change = vi.fn();
    const outputScope: StudioBg3dOutputScopePorts = {
      settings: { mode: "excluded", nodeIds: ["prop"] }, selectedCount: 0, missingCount: 1, disabled: true, error: "장면이 변경됐어요.", change,
    };
    const captureInFlightRef = { current: false };
    const h = { outputScope, captureInFlightRef, exportCurrentSceneFile: saveFile().mockReturnValueOnce(task.promise) };
    const view = render(<StudioStageShotFile h={h} disabled={false} />);
    expect(screen.getByRole("alert").textContent).toBe(outputScope.error);
    expect(screen.getByText(/지정한 객체 일부가 장면에 없어요/u)).toBeTruthy();
    expect(resetScope().disabled).toBe(true);
    h.outputScope = { ...outputScope, disabled: false, missingCount: 0, error: null };
    view.rerender(<StudioStageShotFile h={h} disabled={false} />);
    expect(resetScope().disabled).toBe(false);
    captureInFlightRef.current = true;
    fireEvent.click(resetScope());
    captureInFlightRef.current = false;
    fireEvent.click(save());
    expect(resetScope().disabled).toBe(true);
    fireEvent.click(cancel());
    expect(resetScope().disabled).toBe(true);
    await act(async () => { task.resolve("cancelled"); await task.promise; });
    expect(resetScope().disabled).toBe(false);
    expect(change).not.toHaveBeenCalled();
  });

  it("저장된 파일의 모델 출처를 직접 복사하고 다음 출력에서는 초기화한다", async () => {
    const credit = "Synthetic model by Author · CC BY 4.0";
    const exportCurrentSceneFile = saveFile().mockResolvedValueOnce({ ...receipt, credit });
    copyText.mockClear();
    render(<StudioStageShotFile h={{ exportCurrentSceneFile }} disabled={false} />);
    expect(screen.queryByLabelText("3D 모델 출처")).toBeNull();
    await act(async () => { fireEvent.click(save()); });
    const disclosure = screen.getByText("3D 모델 출처 복사");
    fireEvent.click(disclosure);
    expect((screen.getByLabelText("3D 모델 출처") as HTMLTextAreaElement).value).toBe(credit);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "출처 복사" })); });
    expect(copyText).toHaveBeenCalledExactlyOnceWith(credit);
    expect(screen.getByText("복사했어요.")).toBeTruthy();
    expect(exportCurrentSceneFile).toHaveBeenCalledTimes(1);
    fireEvent.change(picker(), { target: { value: "psd" } });
    expect(screen.queryByLabelText("3D 모델 출처")).toBeNull();
  });

  it("원본·작화·PSD를 구별하며 투명 배경과 레이어 범위를 실제 저장 전에 안내한다", async () => {
    const exportCurrentSceneFile = saveFile();
    render(<StudioStageShotFile h={{ exportCurrentSceneFile, transparentInsert: true }} disabled={false} />);
    expect(screen.getByRole("region", { name: "현재 장면을 파일로 저장" })).toBeTruthy();
    expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["원본 PNG", "작화 합성 PNG", "레이어 PSD"]);
    expect(screen.getByRole("status").textContent).toMatch(/2160px · 투명 배경/);
    for (const format of ["beauty", "lt-composite", "psd"]) {
      fireEvent.change(picker(), { target: { value: format } });
      if (format === "psd") expect(screen.getByRole("status").textContent).toMatch(/인물과 배경.*1080px/);
      await act(async () => { fireEvent.click(save()); });
      expect(exportCurrentSceneFile).toHaveBeenLastCalledWith(format, expect.any(AbortSignal));
      expect(save().dataset.fileStatus).toBe("requested");
      expect(screen.getByRole("status").textContent).toContain("다운로드를 요청");
    }
    expect(exportCurrentSceneFile).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("status").textContent).toContain("1728 × 972px · toonstudio-scene.psd");
    fireEvent.change(picker(), { target: { value: "beauty" } });
    expect(screen.getByRole("status").textContent).not.toContain(receipt.name);
    expect(screen.getByRole("status").textContent).toContain("세로 최대 2160px");
  });

  it("취소 버튼은 촬영 중에도 남고, 취소가 끝날 때까지 다음 촬영을 잠근다", async () => {
    const task = deferredCapture<StageShotFileOutcome>();
    const exportCurrentSceneFile = saveFile().mockReturnValueOnce(task.promise);
    const h = { exportCurrentSceneFile };
    const view = render(<StudioStageShotFile h={h} disabled={false} />);
    fireEvent.click(save());
    const signal = exportCurrentSceneFile.mock.calls[0]?.[1];
    view.rerender(<StudioStageShotFile h={{ ...h, shotBatchBlockedReason: "진행 중" }} disabled />);
    expect(picker().hasAttribute("disabled")).toBe(true);
    expect(cancel().hasAttribute("disabled")).toBe(false);
    fireEvent.click(cancel());
    fireEvent.click(cancel());
    expect(signal?.aborted).toBe(true);
    expect(cancel().dataset.fileStatus).toBe("cancelling");
    expect(exportCurrentSceneFile).toHaveBeenCalledOnce();
    await act(async () => { task.resolve("cancelled"); await task.promise; });
    view.rerender(<StudioStageShotFile h={h} disabled={false} />);
    expect(save().dataset.fileStatus).toBe("cancelled");
    expect(save().hasAttribute("disabled")).toBe(false);
  });

  it("다른 원고가 열리면 진행 중인 저장을 중지하고 이전 완료 알림을 버린다", async () => {
    const task = deferredCapture<StageShotFileOutcome>();
    const exportCurrentSceneFile = saveFile().mockReturnValueOnce(task.promise);
    const h = { exportCurrentSceneFile };
    const view = render(<StudioStageShotFile key="old-page" h={h} disabled={false} />);
    fireEvent.click(save());
    const signal = exportCurrentSceneFile.mock.calls[0]?.[1];
    view.rerender(<StudioStageShotFile key="another-page" h={h} disabled={false} />);
    expect(signal?.aborted).toBe(true);
    await act(async () => { task.resolve(receipt); await task.promise; });
    expect(save().dataset.fileStatus).toBe("idle");
  });

  it("헤더에서 저장을 취소하면 파일 형식을 유지하고 재시도 버튼으로 돌아온다", async () => {
    const task = deferredCapture<StageShotFileOutcome>();
    const exportCurrentSceneFile = saveFile().mockReturnValueOnce(task.promise);
    const h = { exportCurrentSceneFile };
    const view = render(<StudioStageShotFile h={h} disabled={false} />);
    fireEvent.change(picker(), { target: { value: "psd" } });
    fireEvent.click(save());
    view.rerender(<StudioStageShotFile h={{ ...h, isBatchRenderingShots: true }} disabled />);
    expect(screen.queryByRole("button", { name: "저장 취소" })).toBeNull();
    expect(screen.getByRole("button", { name: "저장 중" }).hasAttribute("disabled")).toBe(true);
    await act(async () => { task.resolve("cancelled"); await task.promise; });
    view.rerender(<StudioStageShotFile h={h} disabled={false} />);
    expect(screen.getByRole("status").textContent).toBe("파일 저장을 취소했어요.");
    expect(document.activeElement).toBe(save());
    await act(async () => { fireEvent.click(save()); });
    expect(exportCurrentSceneFile).toHaveBeenCalledTimes(2);
    expect(exportCurrentSceneFile).toHaveBeenLastCalledWith("psd", expect.any(AbortSignal));
    expect(save().dataset.fileStatus).toBe("requested");
  });

  it("공유 인물 불일치·중복·미연결이나 출력 제한이 있으면 파일을 요청하지 않는다", () => {
    const exportCurrentSceneFile = saveFile();
    const host = { exportCurrentSceneFile, sharedCharacters: [{ elementId: "a", label: "도진" }],
      includeSharedCharactersInCapture: true, targetHasLinkedCharacters: true };
    const view = render(<StudioStageShotFile h={host} disabled={false} />);
    for (const ids of [[], ["missing"], ["a", "a"]]) {
      view.rerender(<StudioStageShotFile h={{ ...host, sharedCharacterCaptureElementIds: ids }} disabled={false} />);
      expect(save().hasAttribute("disabled")).toBe(true);
      expect(screen.getByRole("status").textContent).toMatch(/인물 연결/);
      fireEvent.click(save());
    }
    for (const issue of ["scope", "six-pass"] as const) {
      view.rerender(<StudioStageShotFile h={{ exportCurrentSceneFile, framingExportIssue: issue }} disabled={false} />);
      expect(save().hasAttribute("disabled")).toBe(true);
      fireEvent.click(save());
    }
    view.rerender(<StudioStageShotFile h={{ ...host, sharedCharacterCaptureElementIds: ["a"] }} disabled={false} />);
    expect(save().hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("status").textContent).toMatch(/원고 인물 1명 포함/);
    expect(exportCurrentSceneFile).not.toHaveBeenCalled();
  });
});
