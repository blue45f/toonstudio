// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dShotList } from "./StudioBg3dShotList";
import { shotAspectDocument } from "./studio-bg3d-shot-framing.test-fixture";
import { createStudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";

afterEach(cleanup);
function props() {
  return { document: shotAspectDocument(), excludedIds: new Set(["shot-2"]), onSetExcludedIds: vi.fn(),
    onApply: vi.fn(), onMove: vi.fn(), onRemove: vi.fn(), onEditAspect: vi.fn(() => true), disabled: false };
}

describe("컷 출력 비율과 선택 목록", () => {
  it("설정값을 선택한 뒤 현재·선택·모든 컷을 구분하여 명령에 전달한다", () => {
    const input = props(); render(<StudioBg3dShotList {...input} />);
    fireEvent.change(screen.getByRole("combobox", { name: "적용할 비율" }), { target: { value: String(9 / 16) } });
    expect(input.onEditAspect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "현재 컷" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 컷 (2)" }));
    fireEvent.click(screen.getByRole("button", { name: "모든 컷" }));
    expect(input.onEditAspect.mock.calls).toEqual([["current", 9 / 16], ["selected", 9 / 16], ["all", 9 / 16]]);
    expect(screen.getByRole("status").textContent).toBe("컷 비율을 적용했어요.");
  });

  it("기존 컷 적용·순서·삭제 동작을 유지하며 저장된 컷 비율을 표시한다", () => {
    const input = props(); render(<StudioBg3dShotList {...input} />);
    fireEvent.click(screen.getByRole("button", { name: /2\. 컷 2 9:16/ }));
    fireEvent.click(screen.getByRole("button", { name: "컷 2 위로 이동" }));
    fireEvent.click(screen.getByRole("button", { name: "컷 2 삭제 · 실행 취소 가능" }));
    expect(input.onApply).toHaveBeenCalledWith("shot-1");
    expect(input.onMove).toHaveBeenCalledWith("shot-1", 0);
    expect(input.onRemove).toHaveBeenCalledWith("shot-1");
    expect(screen.getByRole("checkbox", { name: "컷 3 배치 렌더 선택" }).matches(":checked")).toBe(false);
    expect(screen.getByRole("button", { name: "모든 컷" }).className).toContain("min-h-11");
  });

  it("모바일의 소수점 뷰포트에서 적용 전 프레임과 예상 LT 출력 크기를 표시한다", () => {
    const input = props();
    const host = {
      viewportBoxSize: { width: 327.25, height: 339.265625 },
      deviceQuality: { renderWidth: 245, renderHeight: 254, maxRenderPixels: 1_000_000 },
    };
    const viewport = createStudioBg3dWorkbenchHostPorts(host).shotOutputViewport;
    const { rerender } = render(<StudioBg3dShotList {...input} viewport={viewport} />);
    fireEvent.change(screen.getByRole("spinbutton", { name: "직접 입력할 너비 (px)" }), { target: { value: "800" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "출력 높이 (px)" }), { target: { value: "600" } });
    expect(screen.getByRole("img", { name: "현재 뷰포트 안의 출력 프레임" }).getAttribute("viewBox")).toBe("0 0 327.25 339.265625");
    expect(screen.getByText("현재 컷 예상 LT 출력 800 × 600 px")).toBeTruthy();
    expect(screen.getByRole("button", { name: /컷 2.*360 × 640 px/ })).toBeTruthy();
    expect(input.onEditAspect).not.toHaveBeenCalled();
    const limited = createStudioBg3dWorkbenchHostPorts({ ...host, deviceQuality: { ...host.deviceQuality, maxRenderPixels: 300_000 } });
    rerender(<StudioBg3dShotList {...input} viewport={limited.shotOutputViewport} />);
    expect(screen.getByText("현재 컷 예상 LT 출력 632 × 474 px · 기기 한도 적용")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "현재 컷" }));
    expect(input.onEditAspect).toHaveBeenCalledWith("current", 4 / 3, { height: 600, keepShotRatios: false });
    const saved = { ...input.document, output: { ...input.document.output, exportHeight: 600, exportAspectRatio: 4 / 3 } };
    rerender(<StudioBg3dShotList {...input} document={saved} viewport={viewport} />);
    expect(screen.getByRole("status").textContent).toBe("컷 출력 크기를 적용했어요.");
    rerender(<StudioBg3dShotList {...input} document={{ ...saved, activeShotId: "shot-1" }} viewport={viewport} />);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(screen.getByRole("spinbutton", { name: "출력 높이 (px)" }), { target: { value: "255" } });
    expect(screen.queryByRole("img", { name: "현재 뷰포트 안의 출력 프레임" })).toBeNull();
    expect(screen.getByRole("button", { name: "현재 컷" }).matches(":disabled")).toBe(true);
  });

  it("캡처 중 편집과 빈 선택 적용을 잠그고 외부 컷 적용 시 현재 비율을 반영한다", () => {
    const input = props(); const { rerender } = render(<StudioBg3dShotList {...input} disabled />);
    expect(screen.getByRole("combobox").matches(":disabled")).toBe(true); expect(screen.getByRole("button", { name: "현재 컷" }).matches(":disabled")).toBe(true);
    expect(screen.getByRole("checkbox", { name: "컷 1 배치 렌더 선택" }).matches(":disabled")).toBe(true);
    rerender(<StudioBg3dShotList {...input} excludedIds={new Set(["shot-0", "shot-1", "shot-2"])} />);
    expect(screen.getByRole("button", { name: "선택 컷 (0)" }).matches(":disabled")).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    rerender(<StudioBg3dShotList {...input} document={{ ...input.document, output: { ...input.document.output, exportAspectRatio: 4 / 3 } }} />);
    expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe(String(4 / 3));
  });
});
