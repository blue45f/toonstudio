// @vitest-environment jsdom

/** 영어 화면의 스마트 필터와 효과 레시피에 한국어가 남지 않는지 지킨다. */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioSmartFiltersPanel } from "../StudioSmartFiltersPanel";
import { STUDIO_EFFECT_RECIPES } from "../workspace/effects-workspace";

import { STUDIO_ADJUSTMENT_ENGINE_IDS, studioAdjustmentDefaultParams } from "./adjustment-stack";
import { STUDIO_FILTER_DIALOG_CATALOG } from "./studio-filter-catalog";
import { studioFilterTitle } from "./studio-filter-names";

import type { ComponentProps, ReactNode } from "react";
import type { StudioAdjustmentEntry, StudioAdjustmentStack } from "./adjustment-stack";

// 도구 설명은 머무를 때만 나온다. 시험에서는 늘 펼쳐 글자를 본다.
vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ hint, children }: { hint: { title: string; description: string; tip?: string }; children: ReactNode }) =>
    <span>{children}<i>{hint.title}</i><i>{hint.description}</i><i>{hint.tip}</i></span>,
}));

type Engine = StudioAdjustmentEntry["engine"];

const entry = (engine: Engine, index: number, patch: Partial<StudioAdjustmentEntry> = {}): StudioAdjustmentEntry =>
  ({ id: `${engine}-${index}`, engine, enabled: true, params: studioAdjustmentDefaultParams(engine), ...patch });
const stackOf = (...engines: readonly Engine[]): StudioAdjustmentStack => ({ version: 1, entries: engines.map((engine, index) => entry(engine, index)) });

function Panel({ start, ...props }: { start?: StudioAdjustmentStack } & Partial<ComponentProps<typeof StudioSmartFiltersPanel>>) {
  const [stack, setStack] = useState(start);
  return <StudioSmartFiltersPanel stack={stack} onChange={setStack} {...props} />;
}

const show = (start?: StudioAdjustmentStack, props: Partial<ComponentProps<typeof StudioSmartFiltersPanel>> = {}) =>
  render(<Panel start={start} {...props} />).container;
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 스마트 필터", () => {
  it("비어 있을 때 필터 목록과 안내에 한글이 남지 않는다", () => {
    const container = show();
    expect(container.textContent).toContain("Gaussian blur");
    expect(container.textContent).toContain("No filters yet");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("모든 필터의 이름·설명·조절값에 한글이 남지 않는다", () => {
    const container = show(stackOf(...STUDIO_ADJUSTMENT_ENGINE_IDS));
    expect(container.querySelectorAll("li input[type=range]").length).toBeGreaterThan(200);
    expect(container.querySelector('[aria-label="Turn off Gaussian blur"]')).not.toBeNull();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("영어로 필터를 찾아 넣고 고칠 수 있다", () => {
    const container = show();
    const search = screen.getByRole("searchbox", { name: "Search filters" });
    for (const [word, name] of [["sharp", "Unsharp mask"], ["cloud", "Cloud texture"], ["gamma", "Exposure / Gamma / Offset"]] as const) {
      fireEvent.change(search, { target: { value: word } });
      expect(button(name), word).toBeTruthy();
      expect(hangulOnScreen(container), word).toEqual([]);
    }
    fireEvent.click(button("Exposure / Gamma / Offset"));
    fireEvent.click(button("Clear search"));
    for (const name of ["Copy Exposure / Gamma / Offset", "Turn off Exposure / Gamma / Offset"]) {
      fireEvent.click(screen.getAllByRole("button", { name })[0]!);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    fireEvent.change(search, { target: { value: "zzzz" } });
    expect(container.textContent).toContain("No matching filters");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("위쪽 «필터» 메뉴와 같은 영어 이름을 쓴다", () => {
    const menu = JSON.parse(readFileSync(resolve(process.cwd(), "apps/web/public/i18n/studio/en.json"), "utf8")) as Record<string, string>;
    for (const { kind, title } of STUDIO_FILTER_DIALOG_CATALOG) {
      expect(studioFilterTitle((_ko, en) => en, kind, title), kind).toBe(menu[`studio.mainMenu.item.filter.${kind}`]);
    }
  });

  it("한 레이어의 필터 수를 넘기면 영어로 알린다", () => {
    const container = show(stackOf("blur"), { maxEntries: 2 });
    fireEvent.click(button("Add to these effects: Scan repair"));
    expect(screen.getByRole("alert").textContent).toBe("This layer can keep up to 2 filters.");
    expect(hangulOnScreen(container)).toEqual([]);
  });
});

describe("영어 화면의 효과 레시피", () => {
  it("모든 레시피와 분류에 한글이 남지 않는다", () => {
    const container = show();
    fireEvent.click(button(`Show all ${STUDIO_EFFECT_RECIPES.length} recipes`));
    expect(container.querySelectorAll("article")).toHaveLength(STUDIO_EFFECT_RECIPES.length);
    expect(hangulOnScreen(container)).toEqual([]);
    for (const category of ["Repair", "Line art", "Color", "Light · focus", "Motion · distortion", "Print · tone", "Texture · style"]) {
      fireEvent.click(button(category));
      expect(container.querySelectorAll("article").length, category).toBeGreaterThan(0);
    }
  });

  it("영어로 레시피를 찾아 넣고 바꾸고 지우는 동안 한글이 남지 않는다", () => {
    const container = show();
    const search = screen.getByRole("searchbox", { name: "Search effect recipes" });
    fireEvent.change(search, { target: { value: "night" } });
    for (const name of ["Add to these effects: Night neon", "Replace these effects", "Replace these effects: Night neon", "Remove all effects", "Press again to remove all effects"]) {
      fireEvent.click(button(name));
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    fireEvent.change(search, { target: { value: "zzzz" } });
    expect(container.textContent).toContain("No matching recipes");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each([
    ["비어 있음", [], ["No active effects"]],
    ["많은 효과", Array.from({ length: 12 }, () => "invert" as const), ["Many effects", "Same effect repeated"]],
    ["느린 효과", ["lens-blur", "field-iris-blur", "tilt-shift-blur"], ["Several slow effects", "Several blurs"]],
    ["왜곡", ["wave-warp", "twirl"], ["Several distortions"]],
    ["투명화 뒤의 효과", ["color-to-alpha", "gaussian-blur"], ["Effects after transparency"]],
    ["흑백 뒤의 색 보정", ["grayscale", "color-balance"], ["Color after black and white"]],
  ] as const)("진단 글에 한글이 남지 않는다: %s", (_name, engines, titles) => {
    const container = show(stackOf(...engines));
    for (const title of titles) expect(container.textContent).toContain(title);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("0%로 둔 효과의 진단 글에 한글이 남지 않는다", () => {
    const container = show({ version: 1, entries: [entry("invert", 0, { opacity: 0 })] });
    expect(container.textContent).toContain("Effects at 0%");
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
