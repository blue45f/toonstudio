/** @vitest-environment jsdom */

/**
 * 모바일 시트의 스냅 상태 표시와 안전영역 계약을 고정한다.
 * 기존 `CharacterShaperMobileSheet.test.tsx`가 역할·ARIA 슬라이더 계약을,
 * 이 파일은 새로 생긴 시각 상태 표시만 담당한다.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CharacterShaperMobileSheet } from "./CharacterSculptMobileSheet";

import type { CharacterShaperMobileSheetProps } from "./character-sculpt-ui-contract";

const workspaceCss = readFileSync(join(import.meta.dirname, "studio-character-sculpt-workspace.css"), "utf8");

afterEach(cleanup);

function renderSheet(state: CharacterShaperMobileSheetProps["state"]): void {
  render(
    <CharacterShaperMobileSheet
      state={state}
      onStateChange={vi.fn()}
      title="프리셋"
      header={null}
    >
      <p>내용</p>
    </CharacterShaperMobileSheet>,
  );
}

describe("모바일 시트 스냅 상태 표시", () => {
  it.each([
    ["collapsed", 1],
    ["half", 2],
    ["full", 3],
  ] as const)("%s 상태에서 켜진 눈금 개수가 %d개다", (state, litCount) => {
    renderSheet(state);
    const snaps = document.querySelectorAll("[data-character-shaper-sheet-snap]");
    expect(snaps).toHaveLength(3);
    expect(document.querySelectorAll('[data-character-shaper-sheet-snap="on"]')).toHaveLength(litCount);
  });

  it.each(["collapsed", "half", "full"] as const)("%s 시트는 세로 본체의 배치를 따르고 헤어 미리보기 동안만 자리를 비운다", (state) => {
    const workspace = (preview: boolean) => (
      <div data-character-shaper-layout="mobile" data-groom-preview-active={preview ? "true" : undefined}>
        <style>{workspaceCss}</style>
        <div data-character-shaper-mobile-body="true" data-tools-open={state === "collapsed" ? undefined : "true"}>
          <div data-character-shaper-mobile-tools="true">
            <CharacterShaperMobileSheet state={state} onStateChange={vi.fn()} title="프리셋">
              <p>내용</p>
            </CharacterShaperMobileSheet>
          </div>
        </div>
        {preview && <div data-character-authoring-workbench="true" data-groom-preview="true" />}
      </div>
    );
    const { container, rerender } = render(workspace(false));
    const tools = container.querySelector("[data-character-shaper-mobile-tools]");
    if (!tools) throw new Error("모바일 도구 시트가 없습니다.");
    expect(getComputedStyle(tools).display).toBe("contents");
    rerender(workspace(true));
    expect(getComputedStyle(tools).display).toBe("none");
    rerender(workspace(false));
    expect(getComputedStyle(tools).display).toBe("contents");
  });

  it("스냅 눈금은 장식이라 스크린리더에 중복 노출하지 않는다", () => {
    renderSheet("half");
    expect(document.querySelector('[data-character-shaper-sheet-snaps="true"]')?.closest("[aria-hidden]"))
      .not.toBeNull();
  });

  it("그래버 슬라이더의 aria-valuenow가 스냅 표시와 같은 단계다", () => {
    renderSheet("full");
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuenow")).toBe("2");
    expect(document.querySelectorAll('[data-character-shaper-sheet-snap="on"]')).toHaveLength(3);
  });

  it("펼치기/접기 토글은 글자 수와 무관하게 고정 폭이라 헤더가 흔들리지 않는다", () => {
    renderSheet("collapsed");
    const toggle = screen.getByRole("button", { name: "펼치기" });
    expect(toggle.className).toContain("w-16");
    expect(toggle.className).toContain("shrink-0");
  });

  it("안전영역을 아래쪽 패딩으로 확보해 마지막 조작 행이 홈 인디케이터에 깔리지 않게 한다", () => {
    renderSheet("half");
    const content = document.querySelector('[data-character-shaper-sheet-safe-area="true"]');
    expect(content).not.toBeNull();
    // 간격 요소가 아니라 아래 패딩이어야 한다. 내용 패널이 flex-1이라 위쪽 간격은 흡수된다.
    expect(content?.querySelector('[data-character-shaper-sheet-safe-area]')).toBeNull();
    expect(content?.className).toContain("pb-[env(safe-area-inset-bottom)]");
  });
});
