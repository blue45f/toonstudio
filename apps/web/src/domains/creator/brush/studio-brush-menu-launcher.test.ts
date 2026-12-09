// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { findStudioBrushManagerLauncher, findStudioBrushMenuLauncher } from "./studio-brush-menu-launcher";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("브러시 메뉴 열기와 키보드 포커스 복귀 대상", () => {
  function button(root: HTMLElement, attribute: string, value: string, width = 44) {
    const item = document.createElement("button");
    item.setAttribute(attribute, value);
    root.append(item);
    vi.spyOn(item, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, width, 44));
    return item;
  }

  function more(root: HTMLElement, mobile = true) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.setAttribute("data-studio-clarity-more-trigger", "true");
    summary.setAttribute("aria-controls", mobile ? "studio-drawing-clarity-mobile-menu" : "studio-drawing-clarity-more-menu");
    summary.textContent = "더보기";
    details.append(summary); root.append(details);
    vi.spyOn(summary, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 44, 44));
    return summary;
  }

  it("보이는 인스펙터 카탈로그를 우선하고 CSS로 숨겨지면 현재 브러시로 복귀한다", () => {
    const current = button(document.body, "data-studio-core-draw-control", "brush");
    const inspector = button(document.body, "data-studio-brush-catalog-launcher", "true");
    expect(findStudioBrushMenuLauncher(document.body)).toBe(inspector);
    inspector.style.visibility = "hidden";
    expect(findStudioBrushMenuLauncher(document.body)).toBe(current);
    current.disabled = true;
    const menu = button(document.body, "data-studio-main-menu-trigger", "brush");
    expect(findStudioBrushMenuLauncher(document.body)).toBe(menu);
  });

  it("숨은 레일이나 다른 원고의 버튼 대신 현재 모바일 도크를 사용한다", () => {
    button(document.body, "data-studio-brush-catalog-launcher", "true");
    const draft = document.createElement("section");
    document.body.append(draft);
    button(draft, "data-studio-core-draw-control", "brush", 0);
    const background = button(draft, "data-studio-main-menu-trigger", "brush");
    background.setAttribute("inert", "");
    const dock = button(draft, "data-studio-mobile-tool", "brush");
    expect(findStudioBrushMenuLauncher(draft)).toBe(dock);
    dock.hidden = true;
    expect(findStudioBrushMenuLauncher(draft)).toBeNull();
    expect(findStudioBrushMenuLauncher(null)).toBeNull();
  });

  it("기존 버튼을 우선하고 모바일 더보기의 실제 summary와 재마운트된 복귀점을 사용한다", () => {
    const trigger = more(document.body);
    const catalog = button(document.body, "data-studio-brush-catalog-launcher", "true");
    expect(findStudioBrushManagerLauncher(document.body)).toBe(catalog);
    catalog.disabled = true;
    expect(findStudioBrushMenuLauncher(document.body)).toBeNull();
    expect(findStudioBrushManagerLauncher(document.body)).toBe(trigger);
    expect(trigger).not.toBeInstanceOf(HTMLButtonElement);
    trigger.parentElement?.remove();
    const movedTrigger = more(document.body);
    expect(trigger.isConnected).toBe(false);
    expect(findStudioBrushManagerLauncher(document.body)).toBe(movedTrigger);
  });

  it("현재 원고 밖·데스크톱·비활성·숨긴 더보기는 저장 관리의 복귀점으로 삼지 않는다", () => {
    more(document.body);
    const draft = document.createElement("section"); document.body.append(draft);
    more(draft, false);
    expect(findStudioBrushManagerLauncher(draft)).toBeNull();
    const trigger = more(draft);
    for (const attribute of ["hidden", "inert", "aria-hidden", "disabled", "aria-disabled"]) {
      trigger.setAttribute(attribute, "true");
      expect(findStudioBrushManagerLauncher(draft)).toBeNull();
      trigger.removeAttribute(attribute);
    }
    trigger.parentElement?.setAttribute("inert", "");
    expect(findStudioBrushManagerLauncher(draft)).toBeNull();
    trigger.parentElement?.removeAttribute("inert");
    trigger.style.visibility = "hidden";
    expect(findStudioBrushManagerLauncher(draft)).toBeNull();
    trigger.style.visibility = "visible";
    vi.mocked(trigger.getBoundingClientRect).mockReturnValue(new DOMRect(0, 0, 0, 44));
    expect(findStudioBrushManagerLauncher(draft)).toBeNull();
    expect(findStudioBrushManagerLauncher(null)).toBeNull();
  });
});
