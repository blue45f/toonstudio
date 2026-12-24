// @vitest-environment jsdom

/** 영어 화면의 필터 창에 한국어가 남지 않는지 지킨다. */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { createStudioUiPreferencesRepository } from "../studio-ui-preferences-sqlite";

import { STUDIO_FILTER_DIALOG_CATALOG } from "./studio-filter-catalog";
import { STUDIO_FILTER_LIBRARY_DATA_POLICY } from "./studio-filter-library-sqlite-repository";
import { STUDIO_FILTER_PACK_DEFS } from "./studio-filter-pack";
import { studioFilterParamName } from "./studio-filter-names";
import { StudioFilterDialog } from "./StudioFilterDialog";

import type { ComponentProps } from "react";
import type { ProductFilterLibraryRepository, StudioFilterLibraryPreset } from "./studio-filter-library-sqlite-repository";

type DialogProps = ComponentProps<typeof StudioFilterDialog>;

const CANVAS_RECT = { bottom: 700, height: 500, left: 300, right: 1200, top: 200, width: 900, x: 300, y: 200 };
const PRESET: StudioFilterLibraryPreset = {
  id: "creator-pack:pack:one", packageId: "pack", entryId: "one", name: "Soft night", engine: "vignette",
  values: { darkness: 35, size: 45, roundness: 100, feather: 60 }, installedAt: 1, updatedAt: 1, category: "creator-pack", favorite: false,
  sortOrder: 0, packageVersion: "1.0.0", packageFingerprint: "fixture",
};

const library = (authority: ProductFilterLibraryRepository["authority"], count: number, hasMore = false): ProductFilterLibraryRepository => ({
  authority,
  legacyDataPolicy: STUDIO_FILTER_LIBRARY_DATA_POLICY,
  repository: {
    query: vi.fn().mockResolvedValue({ items: count === 0 ? [] : [PRESET], nextCursor: hasMore ? { sortOrder: 0, id: PRESET.id } : null, hasMore, totalCount: count }),
    getById: vi.fn(), put: vi.fn(), putMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(), setFavorite: vi.fn(),
  },
});

/** 캔버스가 있는 화면에 필터 창을 연다. */
function open(kind: DialogProps["kind"], props: Partial<DialogProps> = {}): HTMLElement {
  const root = document.createElement("div");
  const viewport = document.createElement("div");
  viewport.setAttribute("data-studio-canvas-viewport", "");
  viewport.getBoundingClientRect = () => ({ ...CANVAS_RECT, toJSON: () => ({}) });
  root.append(viewport);
  document.body.append(root);
  const values = new Map<string, string>();
  const preferences = createStudioUiPreferencesRepository({
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => { values.set(key, value); },
    delete: async (key) => { values.delete(key); },
  });
  return render(
    <StudioFilterDialog
      activeKey={`filter:${kind}`} kind={kind} image={{}} rootRef={{ current: root }} acquireUiPreferences={async () => preferences}
      acquireFilterLibrary={async () => library("sqlite", 0)} onPreview={vi.fn()} onApply={vi.fn()} onClose={vi.fn()} {...props}
    />,
  ).container;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.replaceChildren();
  showStudioIn("ko");
});

describe("영어 화면의 필터 창", () => {
  it.each(STUDIO_FILTER_DIALOG_CATALOG.map(({ kind }) => kind))("%s 필터의 이름과 조절값에 한글이 남지 않는다", async (kind) => {
    const container = open(kind);
    if (container.querySelector("[data-studio-filter-library-authority]")) await screen.findByText("Installed presets: 0 · saved on this device");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("한 필터 안의 영어 조절값 이름은 서로 다르다", () => {
    for (const [kind, { params }] of Object.entries(STUDIO_FILTER_PACK_DEFS)) {
      const names = params.map(({ label }) => studioFilterParamName((_ko, en) => en, label));
      expect(new Set(names).size, `${kind}: ${names.join(", ")}`).toBe(names.length);
    }
  });

  it("다른 필터를 영어로 찾고 고르고 즐겨찾기에 넣는 동안 한글이 남지 않는다", () => {
    const container = open("vignette");
    const gallery = within(screen.getByRole("region", { name: "Filter list" }));
    const pickAnother = () => fireEvent.click(gallery.getByRole("button", { name: /^Browse other filters/u }));
    pickAnother();
    expect(gallery.getAllByRole("button", { name: /^Choose /u })).toHaveLength(STUDIO_FILTER_DIALOG_CATALOG.length);
    expect(hangulOnScreen(container)).toEqual([]);
    for (const view of gallery.getAllByRole("radio")) {
      fireEvent.click(view);
      expect(hangulOnScreen(container), view.textContent ?? "").toEqual([]);
    }
    fireEvent.click(gallery.getByRole("radio", { name: "All" }));
    fireEvent.change(gallery.getByRole("searchbox", { name: "Search filters" }), { target: { value: "sharp" } });
    fireEvent.click(gallery.getByRole("button", { name: "Favorite Sharpen more" }));
    fireEvent.click(gallery.getByRole("button", { name: "Choose Sharpen more" }));
    expect(screen.getByRole("heading", { name: "Sharpen more" })).toBeTruthy();
    expect(container.textContent).toContain("Switched to the Sharpen more filter");
    pickAnother();
    fireEvent.change(gallery.getByRole("searchbox", { name: "Search filters" }), { target: { value: "zzzz" } });
    expect(gallery.getByRole("status").textContent).toBe("No filters match the search or category.");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each([
    ["선택한 곳", { selectionAvailable: true, selectionFeatherPx: 8, selectionInverted: true }, "Selection (inverted) · feather 8 px"],
    ["페이지 합성", { targetKind: "page-composite" }, "Your original stays as it is."],
    ["레이어 합성", { targetKind: "layer-composite" }, "The original layer is hidden."],
    ["잠긴 문서", { mutationLocked: true }, "is locked"],
    ["적용하는 중", { applying: true }, "Applying…"],
  ] as const)("%s에 적용할 때의 안내에 한글이 남지 않는다", (_name, props, text) => {
    const container = open("gaussian-blur", props);
    expect(container.textContent).toContain(text);
    expect(hangulOnScreen(container)).toEqual([]);
    if (!("selectionAvailable" in props)) return;
    fireEvent.click(screen.getByRole("radio", { name: "Outside" }));
    expect(screen.getByRole("button", { name: "Apply outside selection" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each([
    ["기기에 저장된 프리셋", async () => library("sqlite", 3, true), "Installed presets: 3 · saved on this device"],
    ["이번 세션의 프리셋", async () => library("memory-session", 1), "Installed presets: 1 · not saved · gone when you close the browser"],
    ["불러오지 못한 프리셋", async () => { throw new Error("offline"); }, "Couldn't load your installed presets. You can still use the filter."],
  ] as const)("%s을 알리는 글이 쉬운 영어로 나온다", async (_name, acquireFilterLibrary, text) => {
    const container = open("vignette", { acquireFilterLibrary });
    expect(container.textContent).toContain("Checking installed presets…");
    await screen.findByText(text);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("즐겨찾기를 저장하지 못할 때의 안내에 한글이 남지 않는다", async () => {
    const container = open("gaussian-blur", { acquireUiPreferences: () => Promise.reject(new Error("blocked")) });
    expect((await screen.findByRole("status")).textContent).toContain("this tab");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each([["gaussian-blur", "Drag across the canvas to adjust · Radius", /^Radius \d+px$/u], ["motion-blur", /^Drag on the canvas/u, /^Distance \d+px · Angle -?\d+°$/u],
    ["vignette", "Drag across the canvas to adjust · Darkness", /^Darkness \d+%$/u]] as const)("%s을 캔버스에서 끌 때 값이 영어로 보인다", (kind, before, during) => {
    const container = open(kind);
    const hint = () => container.querySelector("[data-studio-filter-canvas-scrub-hint]")?.textContent;
    const scrim = container.querySelector("[data-studio-modal-backdrop='true']")!;
    expect(hint()).toMatch(before);
    fireEvent.pointerDown(scrim, { pointerId: 7, button: 0, clientX: 400, clientY: 300 });
    fireEvent.pointerMove(scrim, { pointerId: 7, clientX: 625, clientY: 320 });
    expect(hint()).toMatch(during);
  });
});

describe("영어 화면의 톤 커브", () => {
  it("채널을 바꾸고 점을 더하고 지우는 동안 한글이 남지 않는다", () => {
    const container = open("color-curves");
    for (const name of ["Add point", "Strong contrast", "R", "Add point", "Delete point", "Back to original"]) {
      click(name);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
  });
});

describe("영어 화면의 필터 비교와 미리보기 도구", () => {
  it("원본과 비교하는 세 방식에 한글이 남지 않는다", () => {
    const container = open("gaussian-blur");
    click("Split view");
    for (const name of ["Top and bottom", "Four previews", "Left and right"]) {
      click(name);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
  });

  it("부분 조정·선화 따기·빛과 질감 효과의 결과를 영어로 알리고, 그림은 바뀌지 않는다고 말한다", async () => {
    const container = open("gaussian-blur");
    const said = async (text: RegExp) => {
      // 도구는 처음 쓸 때 불러온다. 느린 기계에서도 다 불러온 뒤에 본다.
      await act(async () => { await vi.dynamicImportSettled(); });
      await waitFor(() => expect(container.textContent).toMatch(text));
      expect(hangulOnScreen(container), String(text)).toEqual([]);
    };
    for (const name of ["Brighten", "More contrast", "Glow brush", "Color fringe brush"]) {
      click(name);
      click("Paint a sample stroke");
      await said(new RegExp(`Painted on the small preview: ${name}\\. Your art doesn't change\\.`, "u"));
    }
    click("Trace lines");
    await said(/Traced the lines on the small preview\. Your art doesn't change\./u);
    click("Relief HQ");
    await said(/On the small preview: Relief HQ\. Your art doesn't change\./u);
    click("Inflate");
    await said(/On the small preview: Relief HQ · Inflate\. Your art doesn't change\./u);
    click("Turn off all effects");
    await said(/All effects are off\./u);
  });

  it("빠른 보정 값은 그림에 적용되지 않는다고 영어로 알린다", async () => {
    const container = open("gaussian-blur");
    click("Preview values");
    await screen.findByText("No values changed.");
    fireEvent.change(screen.getByRole("slider", { name: "Contrast" }), { target: { value: "30" } });
    click("Preview values");
    await screen.findByText("Your values: Contrast 30%. They show only in the small preview. Your art doesn't change.");
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
