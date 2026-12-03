// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CO_CREATION_PICK_STORAGE_KEY, CutsFandomCoCreationBar } from "./CutsFandomCoCreationBar";

function renderBar() {
  return render(
    <MemoryRouter>
      <CutsFandomCoCreationBar />
    </MemoryRouter>,
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("CutsFandomCoCreationBar", () => {
  it("고를 수 있는 연출 세 가지만 버튼으로 두고, 피드를 바꾸지 않는 렌즈 칩은 두지 않는다", () => {
    renderBar();
    expect(screen.getByRole("heading", { name: "다음에 보고 싶은 연출 고르기" })).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "30대+ 서사·직장인" })).toBeNull();
    expect(screen.getByRole("link", { name: /판권 제안 기록 열기/ }).getAttribute("href")).toBe("/studio/growth-ip#rights");
  });

  it("집계가 없으므로 참여자 수·비율을 보여 주지 않는다", () => {
    const { container } = renderBar();
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\d+\s*명/);
    expect(text).not.toMatch(/\d+\s*%/);
    expect(screen.getByText(/다른 독자의 선택은 아직 모으지 않아요/)).toBeTruthy();
  });

  it("고른 선택지를 '골랐어요'로 표시하고 이 기기에만 기억한다", () => {
    renderBar();
    const option = screen.getByRole("button", { name: /숨겨진 조력자 시점 프리퀄 3컷/ });
    expect(option.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(option);
    expect(option.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("골랐어요")).toBeTruthy();
    expect(window.localStorage.getItem(CO_CREATION_PICK_STORAGE_KEY)).toBe("opt-prequel");

    cleanup();
    renderBar();
    expect(
      screen.getByRole("button", { name: /숨겨진 조력자 시점 프리퀄 3컷/ }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("고른 연출이 파일럿으로 넘어가는 것처럼 말하지 않는다(링크는 선택값을 넘기지 않는다)", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: /숨겨진 조력자 시점 프리퀄 3컷/ }));
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/고른 연출로/);
    expect(screen.getByText(/스튜디오의 IP 확장 화면에서 따로 기록해요/)).toBeTruthy();
    // 목적지(판권 제안 기록)에 없는 "3컷 파일럿 시작"을 약속하지 않는다.
    expect(screen.queryByRole("link", { name: /3컷 파일럿/ })).toBeNull();
    expect(screen.getByRole("link", { name: /판권 제안 기록 열기/ }).getAttribute("href")).toBe("/studio/growth-ip#rights");
  });

  it("저장된 값이 알 수 없는 선택지면 무시한다", () => {
    window.localStorage.setItem(CO_CREATION_PICK_STORAGE_KEY, "opt-unknown");
    renderBar();
    expect(screen.queryByText("골랐어요")).toBeNull();
  });

  it("터치 대상이 폭 640px 이상에서도 44px 아래로 줄지 않는다", () => {
    const source = readFileSync("apps/web/src/domains/cuts/CutsFandomCoCreationBar.tsx", "utf8");
    expect(source).not.toMatch(/\bsm:min-h-(?:[0-9]|10)\b/);
    expect(source).not.toMatch(/votes:\s*\d+/);
  });
});
