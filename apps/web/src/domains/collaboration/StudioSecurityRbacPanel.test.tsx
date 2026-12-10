// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioSecurityRbacPanel } from "./StudioSecurityRbacPanel";

import { useI18n } from "@/shared/lib/i18n";

const HANGUL = /[ㄱ-ㆎ가-힣]/u;
const initialLang = useI18n.getState().lang;

function hangulLeaks(root: HTMLElement): string[] {
  const leaks: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent?.trim() ?? "";
    if (text && HANGUL.test(text)) leaks.push(text);
  }
  for (const el of [root, ...root.querySelectorAll("*")]) {
    for (const attr of ["aria-label", "title", "placeholder"]) {
      const value = el.getAttribute(attr);
      if (value && HANGUL.test(value)) leaks.push(`${el.tagName.toLowerCase()}[${attr}]=${value}`);
    }
  }
  return leaks;
}

beforeEach(() => {
  act(() => useI18n.setState({ lang: "ko" }));
});
afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: initialLang }));
});

describe("StudioSecurityRbacPanel", () => {
  it("멤버의 역할을 변경하고 감사 기록을 남긴다", () => {
    const onRoleChanged = vi.fn();
    render(<StudioSecurityRbacPanel onRoleChanged={onRoleChanged} />);

    expect(screen.getByRole("region", { name: "역할별 권한" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "역할 선택" }), {
      target: { value: "main_author" },
    });

    expect(onRoleChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/역할 변경: 선화 어시스턴트 → 메인 작가/u)).toBeTruthy();
  });

  it("영어 모드에서는 이름·보이는 글자·선택지에 한글이 남지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const onRoleChanged = vi.fn();
    render(<StudioSecurityRbacPanel onRoleChanged={onRoleChanged} />);

    const region = screen.getByRole("region", { name: "Role permissions" });
    fireEvent.change(screen.getByRole("combobox", { name: "Choose role" }), {
      target: { value: "main_author" },
    });

    expect(onRoleChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/role changed: Line art assistant → Lead author/u)).toBeTruthy();
    expect(screen.getByRole("option", { name: "Guest reviewer (read-only)" })).toBeTruthy();
    expect(screen.getByPlaceholderText("e.g. 10.0.1.5")).toBeTruthy();
    expect(hangulLeaks(region)).toEqual([]);
  });

  it("바깥 펼침 머리와 같은 제목을 화면에 다시 쓰지 않고 영역 이름으로만 남긴다", () => {
    render(<StudioSecurityRbacPanel />);

    const region = screen.getByRole("region", { name: "역할별 권한" });
    const heading = screen.getByRole("heading", { name: "역할별 권한" });
    expect(region.contains(heading)).toBe(true);
    expect(heading.className.split(/\s+/u)).toContain("sr-only");
  });

  it("역할 선택칸과 IP 입력칸은 넓은 화면에서도 44px 아래로 줄지 않는다", () => {
    render(<StudioSecurityRbacPanel />);

    const controls = [
      screen.getByRole("combobox", { name: "역할 선택" }),
      screen.getByRole("textbox"),
    ];
    for (const control of controls) {
      expect(control.className).toContain("min-h-11");
      expect(control.className).not.toMatch(/(?:^|\s)\w+:min-h-(?:[0-9]|10)(?:\s|$)/u);
    }
  });
});
