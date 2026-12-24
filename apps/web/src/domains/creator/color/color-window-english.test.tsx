// @vitest-environment jsdom

/** 영어 화면의 색 단추 도움말과 색상 창(고르기·팔레트·배색), 내 팔레트에 한국어가 남지 않는지 지킨다. */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioSpectralBlendPreviewChip } from "../canvas-chrome/StudioSpectralBlendPreviewChip";
import { studioColorPopoverTriggerHint, type StudioColorPopoverPurpose } from "../studio-color-popover-hints";
import { StudioColorPopover } from "../StudioColorPopover";
import { StudioPaletteLibraryPanel } from "../StudioPaletteLibraryPanel";

import { STUDIO_PALETTES } from "./color-palettes";
import { paletteErrorText } from "./color-window-names";
import { createPalette } from "./palette-library";
import { getProductStudioPaletteSqliteRepository } from "./palette-sqlite-repository";
import { StudioColorWorkspaceProvider } from "./StudioColorWorkspaceContext";
import { StudioPinnedColorPanel } from "./StudioPinnedColorPanel";

import type { ComponentProps, ReactNode } from "react";
import type { StudioPaletteLibraryRepository } from "../StudioPaletteLibraryPanel";
import type { StudioNamedPalette } from "./palette-library";

// 도움말 풍선은 잠깐 머물러야 뜬다. 그 안의 글도 함께 보도록 늘 펼쳐 둔다.
vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ hint, children }: { hint: { title: string; description: string; tip?: string }; children: ReactNode }) =>
    <div>{children}<p>{[hint.title, hint.description, hint.tip].join(" ")}</p></div>,
}));

const nothingLeft = (note?: string) => expect(hangulOnScreen(document.body), note).toEqual([]);
const PURPOSES: readonly StudioColorPopoverPurpose[] = ["brush-shape", "bubble-fill", "stroke", "fill", "text", "bubble-stroke", "shadow", "generic"];

function openWindow(props: Partial<ComponentProps<typeof StudioColorPopover>> = {}) {
  render(<StudioColorPopover value="#336699" onChange={vi.fn()} recentColors={["#336699", "#ff8800"]} documentColors={["#112233"]} label="Text color" purpose="text" initialOpen onPinToWorkspace={vi.fn()} onRequestCanvasEyedropper={vi.fn()} {...props} />);
  return screen.getByRole("dialog");
}

/** 기억 속에만 두는 내 팔레트. */
function memoryRepository(initial: readonly StudioNamedPalette[]): StudioPaletteLibraryRepository {
  let items = [...initial];
  const all = async () => [...items];
  return {
    authority: "injected", list: all,
    save: async (palette) => { items = [palette, ...items.filter(({ id }) => id !== palette.id)]; return all(); },
    rename: async (id, name) => { items = items.map((item) => item.id === id ? { ...item, name } : item); return all(); },
    delete: async (id) => { items = items.filter((item) => item.id !== id); return all(); },
  };
}

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  showStudioIn("ko");
});

describe("색 단추의 도움말", () => {
  it.each(PURPOSES)("%s 단추에 머물면 뜨는 글은 그때의 화면 언어를 따른다", (purpose) => {
    const words = () => { const { title, description, tip } = studioColorPopoverTriggerHint("Text color", purpose); return [title, description, tip ?? ""]; };
    expect(words().filter((text) => /[가-힣]/u.test(text))).toEqual([]);
    showStudioIn("ko");
    expect(words().filter((text) => /[가-힣]/u.test(text))).toHaveLength(2);
  });
});

describe("영어 화면의 색상 창", () => {
  it("여는 단추와 창의 제목·단추, 고르기 탭의 모든 방식에 한글이 남지 않는다", () => {
    const dialog = openWindow();
    expect(within(dialog).getByRole("heading", { name: "Text color" })).toBeTruthy();
    expect(within(dialog).getAllByRole("tab").slice(0, 3).map(({ textContent }) => textContent)).toEqual(["Pick", "Palettes", "Harmony"]);
    expect(within(dialog).getByRole("button", { name: "Apply color" }).textContent).toBe("Apply");
    nothingLeft();
    for (const space of ["HSV / HSB", "HSL", "CMYK", "CIELAB", "RGB"]) {
      fireEvent.click(within(dialog).getByRole("tab", { name: `${space} sliders` }));
      nothingLeft(space);
    }
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Picker shape" }), { target: { value: "wheel" } });
    nothingLeft("wheel");
    fireEvent.click(within(dialog).getByRole("button", { name: "Show wetness and gloss" }));
    nothingLeft("paint mix");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "HEX color code" }), { target: { value: "#zz" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Apply color" }));
    nothingLeft("invalid code");
  });

  it("이름을 주지 않은 색 단추도 영어로 부른다", () => {
    openWindow({ label: undefined, purpose: undefined, recentColors: [], documentColors: [] });
    expect(screen.getByRole("dialog", { name: "Pick a color" })).toBeTruthy();
    nothingLeft();
  });

  it.each(["loading", "saving", "session-only"] as const)("최근 색이 %s 상태일 때도 영어다", (historyStatus) => {
    openWindow({ historyStatus, onRetryHistory: vi.fn(), recentColors: historyStatus === "loading" ? [] : ["#336699"] });
    nothingLeft();
  });

  it("배색 탭의 규칙·색역·단계 믹서·웹툰 음영·색약 보기에 한글이 남지 않는다", () => {
    const dialog = openWindow({ initialTab: "harmonies" });
    for (const name of ["Analogous", "Triadic", "Split", "Tetradic", "Mono", "Complementary"]) {
      fireEvent.click(within(dialog).getByRole("tab", { name }));
      nothingLeft(name);
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "Lock base color" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Lock brightness" }));
    for (const name of ["Warm sunlight", "Cool night", "Pastel", "Vivid pop"]) {
      fireEvent.click(within(dialog).getByRole("button", { name }));
      nothingLeft(name);
    }
    const vision = within(dialog).getByRole<HTMLSelectElement>("combobox", { name: "Color-blind preview" });
    for (const { value } of [...vision.options]) {
      fireEvent.change(vision, { target: { value } });
      nothingLeft(value);
    }
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Harmony type" }), { target: { value: "cel" } });
    nothingLeft("cool shadow maker");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Skin tone presets" }));
    nothingLeft("skin tones");
  });

  it("팔레트 탭의 추천 팔레트와 저장 결과에 한글이 남지 않고, 실패한 안내만 경고 색이다", async () => {
    const save = vi.spyOn(getProductStudioPaletteSqliteRepository(), "save").mockResolvedValue([]);
    vi.spyOn(getProductStudioPaletteSqliteRepository(), "list").mockRejectedValue(new Error("팔레트 SQLite load 데이터를 처리하지 못했어요"));
    const dialog = openWindow({ initialTab: "palettes" });
    const palettes = await within(dialog).findByRole<HTMLSelectElement>("combobox", { name: "Suggested palette" });
    await waitFor(() => expect(dialog.textContent).toContain("This device couldn't save the palette."), { timeout: 10_000 });
    for (const { id } of STUDIO_PALETTES) {
      fireEvent.change(palettes, { target: { value: id } });
      nothingLeft(id);
    }
    const keep = () => fireEvent.click(within(dialog).getByRole("button", { name: "Save these colors to my palettes on this device" }));
    keep();
    await waitFor(() => expect(screen.getByRole("status", { name: "Color result" }).className).toContain("text-fg-2"));
    expect(save.mock.calls[0]?.[0].name).toBe("Working colors #336699");
    nothingLeft("saved");
    save.mockRejectedValue(new Error("full"));
    keep();
    await waitFor(() => expect(screen.getByRole("status", { name: "Color result" }).className).toContain("text-warn"));
    nothingLeft("save failed");
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy the color code" }));
    await waitFor(() => expect(screen.getByRole("status", { name: "Color result" }).className).toContain("text-warn"));
    nothingLeft("copy failed");
  }, 30_000);

  it("고정한 색상 패널에도 한글이 남지 않는다", async () => {
    render(
      <StudioColorWorkspaceProvider value={{
        ownerKey: "page", selectionKey: "", elements: [], onRevealDock: vi.fn(), onBeforePopupOpen: vi.fn(), primary: "#336699", secondary: "#ffffff", isMobile: false, pinned: true, onPinnedChange: vi.fn(), onPrimaryChange: vi.fn(), onSecondaryChange: vi.fn(),
      }}><StudioPinnedColorPanel /></StudioColorWorkspaceProvider>,
    );
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole("region", { name: "Pinned color panel" })).toBeTruthy();
    nothingLeft();
  });

  it("물감 섞임은 색의 차이마다 다른 말도 영어로 적는다", () => {
    for (const [front, base] of [["#ffe600", "#0033cc"], ["#808080", "#7f7f7f"], ["#ff0000", "#00ffff"], ["#336699", "#ffffff"], ["#e8d400", "#0a4fa0"]]) {
      render(<StudioSpectralBlendPreviewChip foregroundHex={front!} canvasBaseHex={base} onPickMixedColor={vi.fn()} />);
      nothingLeft(`${front} + ${base}`);
      cleanup();
    }
  });
});

describe("영어 화면의 내 팔레트", () => {
  it("추천 색 복사, 새로 만들기, 이름 바꾸기, 복제, 삭제, 검색, 내보내기 형식에 한글이 남지 않는다", async () => {
    const many = Array.from({ length: 12 }, (_, index) => `#1122${(16 + index).toString(16)}`);
    const repository = memoryRepository([createPalette("Hero", many), createPalette("Night", ["#000011"]), createPalette("Noon", ["#ffeecc"])]);
    const { container } = render(<StudioPaletteLibraryPanel onPickColor={vi.fn()} seedColors={["#abcdef"]} repository={repository} />);
    const settled = () => waitFor(() => expect(container.querySelector("section")?.getAttribute("aria-busy")).toBe("false"));
    const press = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await settled(); };
    const saying = (text: string) => waitFor(() => expect(container.textContent).toContain(text));
    await screen.findByRole("button", { name: "Duplicate Hero" });
    nothingLeft();
    await press("Show all 12 colors of Hero");
    await press("Add the current color #abcdef to Night");
    await press("Duplicate Hero");
    await saying("Duplicated “Hero (copy)”.");
    await press("From recent colors");
    await saying("Recent colors");
    nothingLeft("copied");
    await press("Rename Noon");
    nothingLeft("renaming");
    fireEvent.blur(screen.getByRole("textbox", { name: "New name for Noon" }));
    await settled();
    const formats = screen.getByRole<HTMLSelectElement>("combobox", { name: "Export format" });
    for (const { value } of [...formats.options]) {
      fireEvent.change(formats, { target: { value } });
      nothingLeft(value);
    }
    await press("Type color codes");
    fireEvent.change(screen.getByRole("textbox", { name: "New palette color codes" }), { target: { value: "nope" } });
    await press("Make the palette");
    expect(screen.getByRole("alert").textContent).toContain("None of these are valid colors.");
    nothingLeft("no valid color");
    fireEvent.change(screen.getByRole("textbox", { name: "Search palettes" }), { target: { value: "zzz" } });
    nothingLeft("nothing found");
    await press("Clear the search");
    await press("Delete Night");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete Night" })).toBeNull());
    fireEvent.click(screen.getByRole("tab", { name: "Webtoon suggestions" }));
    nothingLeft("suggestions");
    await press("Copy to my palettes: Webtoon skin tones");
    await saying("Saved the webtoon preset “Webtoon skin tones”.");
    nothingLeft("suggestion saved");
  }, 30_000);

  it("저장소 오류는 할 일로 바꿔 적고, 작가가 한국어로 지은 이름은 건드리지 않는다", async () => {
    expect(paletteErrorText(new Error("팔레트 라이브러리는 200개를 넘을 수 없어요. 기존 항목을 먼저 삭제해 주세요."), false)).toBe("You can keep up to 200 palettes. Delete one first.");
    expect(paletteErrorText(new Error("팔레트 라이브러리 계약이 올바르지 않아요."), false)).toMatch(/^This device couldn't save/u);
    expect(paletteErrorText(new Error("빈 파일이에요. .gpl 팔레트 파일을 선택해주세요."), true)).toBe("빈 파일이에요. .gpl 팔레트 파일을 선택해주세요.");
    render(<StudioPaletteLibraryPanel onPickColor={vi.fn()} repository={memoryRepository([createPalette("밤하늘", ["#000011"])])} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duplicate 밤하늘" }));
    expect(await screen.findByText("Duplicated “밤하늘 (copy)”.")).toBeTruthy();
  });
});
