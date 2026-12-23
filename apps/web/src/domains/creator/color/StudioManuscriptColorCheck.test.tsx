// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  StudioLiveCanvasBridgeContext,
  type StudioLiveCanvasBridgeValue,
} from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { StudioManuscriptColorCheck } from "./StudioManuscriptColorCheck";

import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";

const palettes = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("./palette-sqlite-repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./palette-sqlite-repository")>()),
  getProductStudioPaletteSqliteRepository: () => ({ save: palettes.save }),
}));

let nextId = 0;
function stroke(color: string, patch: Partial<DrawEl> = {}): El {
  nextId += 1;
  return {
    id: `el-${nextId}`, type: "draw", points: [0, 0, 100, 0], stroke: color, strokeWidth: 6,
    brush: "pen", brushCatalogId: "pen", brushCatalogName: "펜", ...patch,
  };
}
const page = (id: string, elements: El[]): PageState =>
  ({ id, elements, bg: "#ffffff", bgGrad: null, canvasH: 1200 });

const session = {
  color: "#111111",
  title: "7화",
  setColor: vi.fn(),
  setStrokeWidth: vi.fn(),
  setBrushOpacity: vi.fn(),
  applyStudioBrushCatalogSelection: vi.fn(),
};
const onClose = vi.fn();
let committed: PageState[][] = [];

function Harness({ initial, refuse = false }: { readonly initial: PageState[]; readonly refuse?: boolean }) {
  const [pages, setPages] = useState(initial);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const bridge: StudioLiveCanvasBridgeValue = {
    projectId: "p", documentTitleKo: "7화", pages, currentPageId: pages[0]?.id ?? "",
    commitPages: (next) => {
      if (refuse) return false;
      committed.push(next);
      setPages(next);
      return true;
    },
  };
  return (
    <StudioLiveCanvasBridgeContext.Provider value={bridge}>
      <button ref={triggerRef} type="button">열기</button>
      <StudioManuscriptColorCheck session={session} onClose={onClose} triggerRef={triggerRef} />
    </StudioLiveCanvasBridgeContext.Provider>
  );
}
const colorsOf = (pages: readonly PageState[] | undefined) =>
  pages?.flatMap((entry) => entry.elements.map((element) => (element as DrawEl).stroke));
const status = () => screen.getByRole("status").textContent ?? "";

beforeEach(() => {
  committed = [];
  vi.clearAllMocks();
  palettes.save.mockResolvedValue([]);
  act(() => useI18n.setState({ lang: "ko" }));
});
afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("원고에서 쓴 색과 붓", () => {
  it("거의 같은 색을 고른 색으로 맞추고, 되돌리는 방법을 알려 준다", () => {
    render(<Harness initial={[
      page("a", [stroke("#3a2a1e"), stroke("#3a2a1e"), stroke("#3b2b1f")]),
      page("b", [stroke("#f2c9a8")]),
    ]} />);
    const group = within(screen.getByRole("region", { name: "거의 같은 색" }));
    expect(group.getByRole("button", { name: "#3b2b1f 색으로 맞추기" })).toBeTruthy();
    expect(group.queryByRole("button", { name: /#f2c9a8/u })).toBeNull();

    fireEvent.click(group.getByRole("button", { name: "#3a2a1e 색으로 맞추기" }));

    expect(committed).toHaveLength(1);
    expect(colorsOf(committed[0])).toEqual(["#3a2a1e", "#3a2a1e", "#3a2a1e", "#f2c9a8"]);
    expect(status()).toContain("1곳을 #3a2a1e 색으로 맞췄어요.");
    expect(status()).toContain("실행 취소");
    expect(screen.getByText("거의 같은 색은 없어요.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "원고에서 쓴 색과 붓" }));
  });

  it("잠근 레이어는 바꾸지 않고 그대로 두었다고 말한다", () => {
    render(<Harness initial={[page("a", [stroke("#3a2a1e"), stroke("#3b2b1f"), stroke("#3b2b1f", { locked: true })])]} />);
    fireEvent.click(screen.getByRole("button", { name: "#3a2a1e 색으로 맞추기" }));
    expect(colorsOf(committed[0])).toEqual(["#3a2a1e", "#3a2a1e", "#3b2b1f"]);
    expect(status()).toContain("잠근 레이어 1개는 그대로 두었어요.");
  });

  it("모두 잠겨 있으면 원고를 건드리지 않는다", () => {
    render(<Harness initial={[page("a", [stroke("#3a2a1e"), stroke("#3b2b1f", { locked: true })])]} />);
    fireEvent.click(screen.getByRole("button", { name: "#3a2a1e 색으로 맞추기" }));
    expect(committed).toEqual([]);
    expect(status()).toContain("잠겨 있어서");
  });

  it("원고가 수정을 받지 않으면 맞췄다고 말하지 않는다", () => {
    render(<Harness refuse initial={[page("a", [stroke("#3a2a1e"), stroke("#3b2b1f")])]} />);
    fireEvent.click(screen.getByRole("button", { name: "#3a2a1e 색으로 맞추기" }));
    expect(status()).toContain("지금은 원고를 바꿀 수 없어요.");
    expect(status()).not.toContain("맞췄어요");
  });

  it("쓴 색을 누르면 그 색으로 그린다", () => {
    render(<Harness initial={[page("a", [stroke("#111111")]), page("b", [stroke("#d00000")])]} />);
    const used = within(screen.getByRole("region", { name: "쓴 색 2개" }));
    expect(used.getByRole("button", { name: /#111111/u }).getAttribute("aria-pressed")).toBe("true");
    const red = used.getByRole("button", { name: /#d00000/u });
    expect(red.textContent).toContain("2쪽");
    fireEvent.click(red);
    expect(session.setColor).toHaveBeenCalledExactlyOnceWith("#d00000");
    expect(status()).toContain("#d00000");
  });

  it("색이 많으면 일부만 보여 주고 나머지를 펼칠 수 있다", () => {
    const many = Array.from({ length: 30 }, (_, index) => stroke(`#${(index * 8).toString(16).padStart(2, "0")}40c0`));
    render(<Harness initial={[page("a", many)]} />);
    const used = within(screen.getByRole("region", { name: "쓴 색 30개" }));
    expect(used.getAllByRole("button", { pressed: false })).toHaveLength(24);
    fireEvent.click(used.getByRole("button", { name: "나머지 6개 더 보기" }));
    expect(used.getAllByRole("button", { pressed: false })).toHaveLength(30);
  });

  it("쓴 붓과 굵기를 누르면 그 붓을 그 굵기와 농도로 고른다", async () => {
    render(<Harness initial={[page("a", [stroke("#111111", { strokeWidth: 14, opacity: 0.5 })])]} />);
    fireEvent.click(screen.getByRole("button", { name: /펜 14px · 불투명도 50%/u }));
    await waitFor(() => expect(session.setStrokeWidth).toHaveBeenCalledWith(14));
    expect(session.applyStudioBrushCatalogSelection).toHaveBeenCalledOnce();
    expect(session.applyStudioBrushCatalogSelection.mock.calls[0]?.[0]).toMatchObject({ catalogId: "pen", operation: "paint" });
    expect(session.applyStudioBrushCatalogSelection.mock.calls[0]?.[0].defaultColor).toBeUndefined();
    expect(session.setBrushOpacity).toHaveBeenCalledWith(0.5);
    expect(status()).toContain("펜 14px");
  });

  it("목록에 없는 붓은 굵기만 맞추고 그렇게 말한다", async () => {
    render(<Harness initial={[page("a", [stroke("#111111", { brushCatalogId: "gone", brushCatalogName: "지운 붓", strokeWidth: 9 })])]} />);
    fireEvent.click(screen.getByRole("button", { name: /지운 붓 9px/u }));
    await waitFor(() => expect(status()).toContain("굵기만 9px"));
    expect(session.applyStudioBrushCatalogSelection).not.toHaveBeenCalled();
    expect(session.setStrokeWidth).toHaveBeenCalledWith(9);
  });

  it("쓴 색을 내 팔레트에 저장하고, 실패하면 저장했다고 말하지 않는다", async () => {
    render(<Harness initial={[page("a", [stroke("#111111"), stroke("#d00000")])]} />);
    fireEvent.click(screen.getByRole("button", { name: "내 팔레트에 저장" }));
    await waitFor(() => expect(status()).toContain("색 2개를 저장했어요."));
    expect(palettes.save.mock.calls[0]?.[0]).toMatchObject({ name: "7화 색", colors: ["#111111", "#d00000"] });

    palettes.save.mockRejectedValueOnce(new Error("가득 참"));
    fireEvent.click(screen.getByRole("button", { name: "내 팔레트에 저장" }));
    await waitFor(() => expect(status()).toContain("저장하지 못했어요."));
  });

  it("그린 것이 없으면 무엇이 모이는지만 알려 준다", () => {
    render(<Harness initial={[page("a", [])]} />);
    expect(screen.getByText("아직 그린 것이 없어요. 그리면 쓴 색과 붓이 여기에 모여요.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "내 팔레트에 저장" })).toBeNull();
  });

  it("창 안에서 누른 Escape와 닫기 단추로 닫고, 연 단추로 초점을 돌려준다", () => {
    render(<Harness initial={[page("a", [stroke("#111111")])]} />);
    fireEvent.keyDown(screen.getByRole("heading", { name: "원고에서 쓴 색과 붓" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "열기" }));
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("캔버스에서 누른 Escape는 선택 해제에 쓰도록 가로채지 않는다", () => {
    const canvasEscape = vi.fn();
    document.addEventListener("keydown", canvasEscape);
    try {
      render(<Harness initial={[page("a", [stroke("#111111")])]} />);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(onClose).not.toHaveBeenCalled();
      expect(canvasEscape).toHaveBeenCalledOnce();
      expect(canvasEscape.mock.calls[0]?.[0].defaultPrevented).toBe(false);
    } finally {
      document.removeEventListener("keydown", canvasEscape);
    }
  });

  it("영어 화면에는 한국어가 남지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    render(<Harness initial={[
      page("a", [stroke("#3a2a1e", { brushCatalogName: "매끈한 펜" }), stroke("#3b2b1f", { brushCatalogName: "매끈한 펜" })]),
      page("b", [stroke("#d00000", { brushCatalogName: undefined })]),
    ]} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).not.toMatch(/[가-힣]/u);
    for (const button of within(dialog).getAllByRole("button")) {
      expect(button.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});
