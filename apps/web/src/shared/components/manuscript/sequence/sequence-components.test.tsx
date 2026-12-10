// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PanelProgress } from "./PanelProgress";
import { ProcessStrip } from "./ProcessStrip";
import { StoryboardFlow } from "./StoryboardFlow";
import type { FlowNode, PanelCell, ProcessStep } from "./sequence-types";
import { STAGE_GLYPHS_LEARN } from "./stage-glyphs-learn";
import { STAGE_GLYPHS_MAKE } from "./stage-glyphs-make";
import { STAGE_GLYPHS_SHARE } from "./stage-glyphs-share";

afterEach(cleanup);

const HERE = path.dirname(fileURLToPath(import.meta.url));

const STEPS: readonly ProcessStep[] = [
  { id: "plan", label: { ko: "기획", en: "Plan" }, glyph: "plan" },
  { id: "story", label: { ko: "콘티", en: "Boards" }, glyph: "storyboard" },
  { id: "ink", label: { ko: "펜선", en: "Ink" }, glyph: "ink" },
  { id: "color", label: { ko: "채색", en: "Color" }, glyph: "color" },
  { id: "letter", label: { ko: "식자", en: "Lettering" }, glyph: "lettering" },
];

function slotAt(element: Element): number {
  return Number.parseFloat((element as HTMLElement).style.getPropertyValue("--at") || "0");
}

describe("ProcessStrip", () => {
  it("탭 모드: tablist·aria-selected·aria-controls·로빙 tabIndex, 좌우 화살표로 고른다", () => {
    const onChange = vi.fn();
    render(
      <ProcessStrip
        steps={STEPS}
        plate="green"
        label={{ ko: "공정", en: "Stages" }}
        selection={{ value: "story", onChange, tabId: (id) => `t-${id}`, panelId: (id) => `p-${id}` }}
      />,
    );
    const tablist = screen.getByRole("tablist", { name: "공정" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]?.getAttribute("aria-controls")).toBe("p-story");
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, 0, -1, -1, -1]);
    fireEvent.keyDown(tabs[1]!, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("ink");
    fireEvent.keyDown(tabs[0]!, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("letter");
    // 위·아래 화살표는 쪽 스크롤 몫(가로 tablist).
    onChange.mockClear();
    fireEvent.keyDown(tabs[1]!, { key: "ArrowDown" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("링크 모드: 칸 이름이 링크 이름이고, 지금 칸은 aria-current=step", () => {
    render(
      <MemoryRouter>
        <ProcessStrip
          steps={STEPS.map((step) => ({ ...step, href: `/x/${step.id}` }))}
          current="ink"
          done={["plan", "story"]}
          plate="green"
          outputs="none"
          label={{ ko: "공정", en: "Stages" }}
        />
      </MemoryRouter>,
    );
    const links = within(screen.getByRole("list", { name: "공정" })).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/x/plan", "/x/story", "/x/ink", "/x/color", "/x/letter"]);
    expect(links[2]?.getAttribute("aria-current")).toBe("step");
    expect(links[0]?.textContent).toContain("끝냄");
  });

  it("칸 5개 이상이면 폰 두 줄 표시(data-many·cols), 놓임 합계 ≤ 700ms", () => {
    const { container } = render(<ProcessStrip steps={STEPS} plate="green" label={{ ko: "공정", en: "Stages" }} />);
    const frame = container.querySelector(".ps-frame") as HTMLElement;
    expect(frame.dataset.many).toBe("true");
    expect((container.querySelector(".ps") as HTMLElement).style.getPropertyValue("--ps-cols")).toBe("3");
    const cells = [...container.querySelectorAll(".ps-cell")];
    const last = Math.max(...cells.map(slotAt));
    expect(last + 220).toBeLessThanOrEqual(700);
    // 링크·탭이 없는 4칸 이하 띠만 스크롤 영역(region + tabindex=0)이 된다.
    expect(frame.getAttribute("role")).toBeNull();
  });

  it("4칸 이하·비상호작용이면 가로 스크롤 영역에 이름과 tabindex=0", () => {
    const { container } = render(<ProcessStrip steps={STEPS.slice(0, 4)} plate="green" label={{ ko: "공정", en: "Stages" }} />);
    const frame = container.querySelector(".ps-frame") as HTMLElement;
    expect(frame.dataset.many).not.toBe("true");
    expect(frame.getAttribute("role")).toBe("region");
    expect(frame.tabIndex).toBe(0);
  });
});

const CELLS: readonly PanelCell[] = [
  { id: "a", label: { ko: "목표", en: "Goal" }, state: "done" },
  { id: "b", label: { ko: "과제", en: "Task" }, state: "current" },
  { id: "c", label: { ko: "확인", en: "Check" }, state: "todo" },
  { id: "d", label: { ko: "참고", en: "Refs" }, state: "blank" },
];

describe("PanelProgress", () => {
  it("ol 순서·버튼 aria-current=step·상태 말은 버튼 밖 설명으로, 값 문장은 끝낸 수부터", () => {
    const onSelect = vi.fn();
    render(<PanelProgress cells={CELLS} plate="green" label={{ ko: "단계", en: "Steps" }} onSelect={onSelect} valueText={{ ko: "1개 끝냄 · 25%", en: "1 done · 25%" }} />);
    const list = screen.getByRole("list", { name: "단계" });
    expect(list.tagName).toBe("OL");
    const buttons = within(list).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["1목표", "2과제", "3확인", "4빈 칸참고"]);
    expect(buttons[1]?.getAttribute("aria-current")).toBe("step");
    expect(buttons[0]?.getAttribute("aria-current")).toBeNull();
    const describedBy = buttons[0]?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy)?.textContent).toBe("끝냄");
    expect(screen.getByText("1개 끝냄 · 25%").textContent?.startsWith("1개 끝냄")).toBe(true);
    fireEvent.click(buttons[2]!);
    expect(onSelect).toHaveBeenCalledWith("c", buttons[2]);
  });

  it("키보드로 옮기면(포인터 아님) 차오름 0 — 재생 상태가 붙지 않는다", () => {
    const { container, rerender } = render(<PanelProgress cells={CELLS} plate="green" onSelect={vi.fn()} valueText={{ ko: "v", en: "v" }} />);
    fireEvent.keyDown(window, { key: "Tab" });
    const moved = CELLS.map((cell) => ({ ...cell, state: cell.id === "c" ? "current" : cell.id === "b" ? "done" : cell.state })) as readonly PanelCell[];
    rerender(<PanelProgress cells={moved} plate="green" onSelect={vi.fn()} valueText={{ ko: "v", en: "v" }} />);
    expect(container.querySelectorAll('[data-pm-state="playing"]')).toHaveLength(0);
  });

  it("포인터로 옮기면 바뀐 칸 하나만 재생한다", () => {
    const { container, rerender } = render(<PanelProgress cells={CELLS} plate="green" onSelect={vi.fn()} valueText={{ ko: "v", en: "v" }} />);
    fireEvent.pointerDown(window);
    const moved = CELLS.map((cell) => ({ ...cell, state: cell.id === "c" ? "current" : cell.id === "b" ? "done" : cell.state })) as readonly PanelCell[];
    rerender(<PanelProgress cells={moved} plate="green" onSelect={vi.fn()} valueText={{ ko: "v", en: "v" }} />);
    const playing = container.querySelectorAll('[data-pm-state="playing"]');
    expect(playing).toHaveLength(1);
    expect(playing[0]?.closest("li")?.getAttribute("data-state")).toBe("current");
  });
});

const NODES: readonly FlowNode[] = [
  { id: "a", label: { ko: "썸네일", en: "Thumb" }, status: { label: { ko: "완료", en: "Done" }, mark: "done" }, deps: [] },
  { id: "b", label: { ko: "펜선", en: "Ink" }, status: { label: { ko: "막힘", en: "Blocked" }, mark: "blocked" }, deps: ["a"], tag: { ko: "9/20", en: "9/20" } },
  { id: "c", label: { ko: "채색", en: "Color" }, status: { label: { ko: "진행", en: "Doing" }, mark: "half" }, deps: ["b"] },
];

describe("StoryboardFlow", () => {
  it("figure 이름·노드 목록·간선·도장·선행 낭독", () => {
    render(<StoryboardFlow nodes={NODES} plate="teal" stamp="sample" label={{ ko: "흐름", en: "Flow" }} caption={{ ko: "설명", en: "Caption" }} />);
    const figure = screen.getByRole("figure", { name: "흐름" });
    const items = within(figure).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[1]?.textContent).toContain("선행: 썸네일");
    expect(items[1]?.textContent).toContain("9/20");
    expect(figure.querySelectorAll("path.sf-edge")).toHaveLength(2);
    expect(figure.textContent).toContain("견본");
    expect(figure.textContent).toContain("설명");
  });
});

describe("단계 글리프 표", () => {
  const tables = { ...STAGE_GLYPHS_MAKE, ...STAGE_GLYPHS_SHARE, ...STAGE_GLYPHS_LEARN };

  it("40종, 각 글리프는 판 망점 면 ≥1 + 먹 굵기 ≥2", () => {
    expect(Object.keys(tables)).toHaveLength(40);
    for (const [id, Glyph] of Object.entries(tables)) {
      const html = renderToStaticMarkup(<svg>{Glyph({ plate: "green", defsId: "g" })}</svg>);
      expect(html, id).toMatch(/url\(#g-p\d\)/u);
      const widths = new Set([...html.matchAll(/stroke-width="([\d.]+)"/gu)].map((match) => match[1]));
      expect(widths.size, id).toBeGreaterThanOrEqual(2);
    }
  });

  it("글리프 파일은 표 하나만 내보낸다", () => {
    for (const file of ["stage-glyphs-make.tsx", "stage-glyphs-share.tsx", "stage-glyphs-learn.tsx"]) {
      const source = readFileSync(path.join(HERE, file), "utf8");
      const exports = [...source.matchAll(/^export\s+(?:const|function|default|type|interface)\s+(\w+)?/gmu)];
      expect(exports.map((match) => match[1]), file).toEqual([expect.stringMatching(/^STAGE_GLYPHS_/u)]);
    }
  });
});
