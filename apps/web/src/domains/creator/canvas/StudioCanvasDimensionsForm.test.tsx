// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { StudioCanvasDimensionsForm } from "./StudioCanvasDimensionsForm";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioPageCanvasSize, StudioPageMovePlanner } from "./studio-page-canvas-size";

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
    expect(onApply).toHaveBeenCalledExactlyOnceWith({ width: 1920, height: 1080 }, expect.any(Function));
    expect(screen.getByRole("status").textContent).toBe("대지 크기를 바꿨어요. 원고에 놓인 것은 그 자리에 그대로 있어요.");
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
    expect(screen.getByRole("status").textContent).toBe("대지 크기를 바꾸지 못했어요. 지금 편집할 수 있는 원고인지 확인해 주세요.");
    expect(screen.queryByText(/대지 크기를 바꿨어요/)).toBeNull();
  });

  it("높이가 소수인 페이지를 열어도 오류로 시작하지 않고, 올려 적은 높이에서 바로 고칠 수 있다", () => {
    const onApply = vi.fn(() => true);
    render(<StudioCanvasDimensionsForm size={{ width: 720, height: 1460.37 }} disabled={false} onApply={onApply} />);
    const { height, apply } = fields();
    expect(height.value).toBe("1461");
    expect(height.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    // 아래쪽을 기준점으로 골라도 고친 것이 없으므로 내용이 1px 옮겨진다고 적지 않는다.
    fireEvent.click(screen.getByRole("radio", { name: "아래 가운데" }));
    expect(screen.queryByText(/옮겨져요/u)).toBeNull();
    fireEvent.change(height, { target: { value: "1561" } });
    expect(screen.getByText("페이지의 내용이 모두 아래로 100px 옮겨져요.")).toBeDefined();
    fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledExactlyOnceWith({ width: 720, height: 1561 }, expect.any(Function));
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

describe("기준점과 선택에 맞춰 자르기", () => {
  const elements = [
    { id: "cut", type: "frame", x: 100, y: 300, width: 400, height: 500 },
    { id: "ink", type: "image", src: "/ink.png", x: 600, y: 20, width: 100, height: 100, rotation: 0 },
    { id: "dot", type: "frame", x: 0, y: 0, width: 50, height: 50 },
  ] as El[];

  /** 받은 계산을 지금 페이지에 대고 실제로 넣는 화면. */
  function Page({ selectedIds = [], moved }: { selectedIds?: readonly string[]; moved: (elements: El[], size: StudioPageCanvasSize) => void }) {
    const [page, setPage] = useState<PageState>({ id: "p1", elements, bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 1000 });
    const onApply = (_: StudioPageCanvasSize, plan: StudioPageMovePlanner) => {
      const move = plan(page);
      if (!move) return false;
      moved(move.elements, move.size);
      setPage({ ...page, elements: move.elements, canvasW: move.size.width, canvasH: move.size.height });
      return true;
    };
    return <StudioCanvasDimensionsForm size={{ width: page.canvasW!, height: page.canvasH }} elements={page.elements} selectedIds={selectedIds} disabled={false} onApply={onApply} />;
  }

  it("아래쪽을 기준점으로 고르고 높이를 늘리면 내용이 내려가 위가 비고, 고르기 전에 그렇다고 알린다", () => {
    const moved = vi.fn();
    render(<Page moved={moved} />);
    fireEvent.change(fields().height, { target: { value: "1400" } });
    expect(screen.queryByText(/옮겨져요/u)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "아래 가운데" }));
    expect(screen.getByText("페이지의 내용이 모두 아래로 400px 옮겨져요.")).toBeDefined();
    fireEvent.click(fields().apply);
    expect(moved).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ y: 700 }), expect.objectContaining({ y: 420 }), expect.objectContaining({ y: 400 })], { width: 720, height: 1400 });
    // 적용한 뒤에도 안내가 남고, 칸은 새 크기를 보여 준다.
    expect(screen.getByRole("status").textContent).toBe("페이지를 720×1400px로 맞췄어요. 되돌리기 한 번으로 돌아와요.");
    expect(fields().height.value).toBe("1400");
  });

  it("고른 요소에 맞춰 자르고, 페이지 밖으로 나간 것은 지우지 않았다고 알린다", () => {
    const moved = vi.fn();
    render(<Page moved={moved} selectedIds={["cut"]} />);
    expect(screen.getByText("그림 1개, 컷 1개가 페이지 밖으로 나가요. 지우지 않고 남겨 두니, 페이지를 다시 늘리면 보여요.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "선택에 맞춰 자르기 (400×500px)" }));
    expect(moved.mock.calls[0]).toMatchObject([[{ id: "cut", x: 0, y: 0, width: 400 }, { id: "ink", x: 500, y: -280 }, { id: "dot", x: -100 }], { width: 400, height: 500 }]);
    expect(screen.getByRole("status").textContent).toContain("페이지를 400×500px로 맞췄어요.");
    expect(screen.getByRole("status").textContent).toContain("지우지 않고 남겨 두니");
  });

  it("페이지 밖으로 나갈 댓글 핀은 가장자리에 붙고 되돌려야 돌아온다고, 누르기 전과 뒤에 몇 개인지 알린다", () => {
    const pin = (y: number, extra = {}) => ({ anchor: { type: "point" as const, pageId: "p1", x: 0.3, y }, resolved: false, ...extra });
    const comments = [
      pin(0.5), pin(0.9), pin(0.95, { resolved: true }), { anchor: { type: "point" as const, pageId: "other", x: 0.3, y: 0.9 }, resolved: false },
      { anchor: { type: "region" as const, pageId: "p1", x: 0.2, y: 0.4, width: 0.3, height: 0.35 }, resolved: false }, { anchor: { type: "page" as const, pageId: "p1" }, resolved: false },
    ];
    const onApply = vi.fn(() => true);
    render(<StudioCanvasDimensionsForm size={{ width: 720, height: 1000 }} elements={elements} selectedIds={["cut"]} pageId="p1" comments={comments} disabled={false} onApply={onApply} />);
    const said = (n: number) => `이 원고의 댓글 핀 ${n}개가 페이지 밖으로 나가 가장자리에 붙어요. 페이지를 다시 늘려도 제자리로 가지 않고, 되돌리기를 해야 돌아와요.`;
    // 고른 컷(300~800px)에 맞추면 900px의 핀만 나간다.
    expect(screen.getByText(new RegExp(said(1), "u"))).toBeDefined();
    fireEvent.change(fields().height, { target: { value: "700" } });
    expect(screen.getByText(said(2))).toBeDefined();
    fireEvent.change(fields().height, { target: { value: "1400" } });
    expect(screen.queryByText(said(2))).toBeNull();
    fireEvent.change(fields().height, { target: { value: "700" } });
    fireEvent.click(fields().apply);
    expect(screen.getByRole("status").textContent).toContain(said(2));
  });

  it("고른 것이 없거나 페이지로 쓰기에 너무 작으면 까닭을 적고 단추를 끈다", () => {
    const { rerender } = render(<Page moved={vi.fn()} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "선택에 맞춰 자르기" }).disabled).toBe(true);
    rerender(<Page moved={vi.fn()} selectedIds={["dot"]} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "선택에 맞춰 자르기 (50×50px)" }).disabled).toBe(true);
    expect(screen.getByText("고른 것이 페이지로 쓸 수 있는 크기를 벗어나 맞출 수 없어요.")).toBeDefined();
  });
});
