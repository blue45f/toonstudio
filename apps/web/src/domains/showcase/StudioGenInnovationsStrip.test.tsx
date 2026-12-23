// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { StudioNextGenInnovationsStrip } from "./StudioGenInnovationsStrip";

const open = (locale: "ko" | "en") => {
  render(<MemoryRouter><StudioNextGenInnovationsStrip locale={locale} /></MemoryRouter>);
  for (const toggle of screen.getAllByTestId(/^nextgen-innov-toggle-/u)) fireEvent.click(toggle);
};

afterEach(() => { cleanup(); });

describe("공개 비교 페이지의 구현 카드", () => {
  it("모듈로 적은 파일이 저장소에 실제로 있다", () => {
    open("ko");
    const paths = screen.getAllByTestId(/^nextgen-innov-panel-/u).flatMap((panel) => within(panel).getAllByRole("listitem").map((item) => item.textContent!));
    expect(paths.length).toBeGreaterThanOrEqual(8);
    expect(paths.filter((path) => !existsSync(resolve(process.cwd(), path)))).toEqual([]);
  });

  it.each(["ko", "en"] as const)("게임 대사 카드는 실제로 만드는 파일만 말하고, 그 도구가 있는 곳으로 이어 준다 (%s)", (locale) => {
    open(locale);
    const card = screen.getByTestId("nextgen-innov-card-crossmedia-ip");
    expect(card.textContent).toContain("Ren'Py");
    expect(card.textContent).toContain("CSV");
    expect(card.textContent).not.toMatch(/Unity|Unreal|Godot|Phaser|Remotion|LOD|Ink|Yarn|6-?방향|6-way|자동 감사|license audit/iu);
    expect(within(card).getByRole("link").getAttribute("href")).toBe("/studio/growth-ip");
  });
});
