// @vitest-environment jsdom

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { searchStudioQuickAccessCommands } from "../studio-quick-access";
import {
  buildStudioQuickAccessCommandCatalog,
  STUDIO_QUICK_ACCESS_COMMAND_IDS,
} from "../studio-quick-access-integration";
import { StudioQuickAccessCommandIcon } from "./StudioQuickAccessCommandIcon";
import { localizeQuickAccessCatalog } from "./studio-quick-access-presentation";

vi.mock("./local-database-runtime", () => ({ acquireStudioLocalDatabase: vi.fn() }));

afterEach(cleanup);

describe("빠른 액세스 명령 그림", () => {
  it("기본 명령마다 다른 컬러 그림과 대체 선 아이콘을 제공한다", () => {
    const { container } = render(<>
      {STUDIO_QUICK_ACCESS_COMMAND_IDS.map((id) => <StudioQuickAccessCommandIcon key={id} commandId={id} />)}
    </>);
    const icons = [...container.querySelectorAll("svg.action-icon")];
    expect(icons).toHaveLength(STUDIO_QUICK_ACCESS_COMMAND_IDS.length);
    const glyphs = icons.map((icon) => {
      expect(icon.getAttribute("aria-hidden")).toBe("true");
      expect(icon.getAttribute("width")).toBe("24");
      expect(icon.querySelector("[data-icon-lines]")).toBeTruthy();
      const glyph = icon.querySelector("image")?.getAttribute("data-icon-art");
      expect(glyph).toBeTruthy();
      expect(glyph).not.toBe("all-menu");
      return glyph;
    });
    expect(new Set(glyphs).size).toBe(icons.length);
  });

  it("변경한 크기를 적용하고 그림을 못 읽으면 선 아이콘을 남긴다", () => {
    const { container } = render(<StudioQuickAccessCommandIcon commandId="wet-mix" size={18} />);
    expect(container.querySelector("svg")?.getAttribute("height")).toBe("18");
    const art = container.querySelector('image[data-icon-art="wetMix"]');
    if (!art) throw new Error("혼색 그림이 없습니다.");
    fireEvent.load(art);
    expect(art.getAttribute("data-ready")).toBe("true");
    fireEvent.error(art);
    expect(art.hasAttribute("data-ready")).toBe(false);
    expect(container.querySelector("[data-icon-lines]")).toBeTruthy();
  });

  it.each(["my-tool", "__proto__", "constructor"])("알 수 없는 명령 %s에는 공통 그림을 쓴다", (commandId) => {
    const { container } = render(<StudioQuickAccessCommandIcon commandId={commandId} />);
    expect(container.querySelector('image[data-icon-art="all-menu"]')).toBeTruthy();
    expect(container.querySelector("[data-icon-lines]")).toBeTruthy();
  });
});

describe("빠른 액세스 명령 번역", () => {
  const catalog = buildStudioQuickAccessCommandCatalog({ pen: true, undo: true });
  const korean = (ko: string) => ko;
  const english = (_ko: string, en: string) => en;

  it("기본 문구만 번역하고 순서와 실행 가능 여부, 단축키, 기존 검색어를 유지한다", () => {
    const localized = localizeQuickAccessCatalog(catalog, english);
    expect(localized.map(({ id }) => id)).toEqual(STUDIO_QUICK_ACCESS_COMMAND_IDS);
    for (const command of localized) {
      const original = catalog.find(({ id }) => id === command.id);
      expect(command.available).toBe(original?.available);
      expect(command.shortcut).toBe(original?.shortcut);
      expect(command.keywords).toEqual(expect.arrayContaining([...(original?.keywords ?? [])]));
      for (const text of [command.label, command.description, command.category]) {
        expect(text).toMatch(/[a-z]/iu);
        expect(text).not.toMatch(/[가-힣]/u);
      }
    }
    expect(localized.find(({ id }) => id === "fit-canvas")?.label).toBe("Fit width");
    expect(catalog.find(({ id }) => id === "fit-canvas")?.label).toBe("화면에 맞게");
  });

  it("한국어와 영어 어느 쪽에서도 두 언어를 섞어 검색할 수 있다", () => {
    for (const bt of [korean, english]) {
      const commands = localizeQuickAccessCatalog(catalog, bt);
      const matches = (query: string) => searchStudioQuickAccessCommands(commands, query).map(({ id }) => id);
      expect(matches("초안 draft")).toEqual(["save"]);
      expect(matches("스포이드 PICK")).toEqual(["eyedropper"]);
      expect(matches("폭이 width")).toEqual(["fit-canvas"]);
      expect(matches("도형 editable")).toEqual(["correct-current-stroke"]);
      expect(matches("색 추출")).toEqual(["eyedropper"]);
    }
  });

  it("직접 추가한 명령과 이름, 설명, 분류, 단축키를 덮어쓰지 않는다", () => {
    const custom = { id: "my-pen", label: "펜", description: "펜촉 선택" };
    const renamed = { id: "pen", label: "내 펜", keywords: ["내 도구"], available: false };
    const edited = { id: "undo", label: "되돌리기", description: "직전 획", category: "원고", shortcut: "F8" };
    const result = localizeQuickAccessCatalog([custom, renamed, edited], english);
    expect(result[0]).toBe(custom);
    expect(result[1]).toBe(renamed);
    expect(result[2]).toMatchObject({ ...edited, label: "Undo" });
  });
});
