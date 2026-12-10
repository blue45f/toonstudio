// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioCanvasDimensionsForm } from "./StudioCanvasDimensionsForm";

vi.mock("@/shared/lib/i18n", () => ({ useT: () => (_key: string, fallback: string) => fallback }));
afterEach(cleanup);

function fields() {
  return {
    width: screen.getByRole("spinbutton", { name: "대지 폭 (px)" }) as HTMLInputElement,
    height: screen.getByRole("spinbutton", { name: "대지 높이 (px)" }) as HTMLInputElement,
    apply: screen.getByRole("button", { name: "현재 페이지 크기 적용" }) as HTMLButtonElement,
  };
}

describe("대지 실제 크기 입력", () => {
  it("입력한 1920×1080을 실제 명령에 전달하고 수락했을 때만 완료를 알린다", () => {
    const onApply = vi.fn(() => true);
    render(<StudioCanvasDimensionsForm size={{ width: 720, height: 1280 }} disabled={false} onApply={onApply} />);
    const { width, height, apply } = fields();
    fireEvent.change(width, { target: { value: "1920" } });
    fireEvent.change(height, { target: { value: "1080" } });
    fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledExactlyOnceWith({ width: 1920, height: 1080 });
    expect(screen.getByRole("status").textContent).toContain("대지 크기를 적용했습니다.");
  });

  it.each(["99", "4001", "720.5", ""])("폭 %s 는 원입력 그대로 표시하고 적용을 차단한다", (value) => {
    const onApply = vi.fn(() => true);
    render(<StudioCanvasDimensionsForm size={{ width: 720, height: 1080 }} disabled={false} onApply={onApply} />);
    const { width, apply } = fields();
    fireEvent.change(width, { target: { value } });
    expect(width.value).toBe(value);
    expect(width.getAttribute("aria-invalid")).toBe("true");
    expect(apply.disabled).toBe(true);
    fireEvent.submit(screen.getByRole("form", { name: "대지 실제 크기" }));
    expect(onApply).not.toHaveBeenCalled();
  });

  it("허용 높이를 넘으면 값을 줄이지 않고 오류와 비활성 적용을 표시한다", () => {
    render(<StudioCanvasDimensionsForm size={{ width: 1920, height: 1080 }} disabled={false} onApply={() => true} />);
    const { height, apply } = fields();
    fireEvent.change(height, { target: { value: "30001" } });
    expect(height.value).toBe("30001");
    expect(apply.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("대지 높이는");
  });

  it.each(["false", "throw"])("명령이 %s 로 거부되면 완료 메시지가 없다", (mode) => {
    const onApply = vi.fn(() => { if (mode === "throw") throw new Error("rejected"); return false; });
    render(<StudioCanvasDimensionsForm size={{ width: 1920, height: 1080 }} disabled={false} onApply={onApply} />);
    fireEvent.click(fields().apply);
    expect(screen.getByRole("status").textContent).toContain("적용하지 못했습니다");
    expect(screen.queryByText(/대지 크기를 적용했습니다/)).toBeNull();
  });

  it("연결 없는 화면과 조작 차단 상태에서는 입력과 적용이 모두 비활성이다", () => {
    const { rerender } = render(<StudioCanvasDimensionsForm size={{ width: 720, height: 1080 }} disabled={false} />);
    expect(Object.values(fields()).every((field) => field.disabled)).toBe(true);
    const onApply = vi.fn(() => true);
    rerender(<StudioCanvasDimensionsForm size={{ width: 720, height: 1080 }} disabled onApply={onApply} />);
    fireEvent.submit(screen.getByRole("form", { name: "대지 실제 크기" }));
    expect(onApply).not.toHaveBeenCalled();
  });

  it("페이지별 key가 바뀌면 이전 페이지의 미적용 입력을 새 페이지에 가져오지 않는다", () => {
    const { rerender } = render(<StudioCanvasDimensionsForm key="wide" size={{ width: 1920, height: 1080 }} disabled={false} onApply={() => true} />);
    fireEvent.change(fields().width, { target: { value: "2000" } });
    rerender(<StudioCanvasDimensionsForm key="legacy" size={{ width: 720, height: 1280 }} disabled={false} onApply={() => true} />);
    expect(fields().width.value).toBe("720");
    expect(fields().height.value).toBe("1280");
  });
});
