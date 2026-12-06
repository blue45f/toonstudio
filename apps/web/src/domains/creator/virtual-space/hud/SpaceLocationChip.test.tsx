// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SpaceLocationChip } from "./SpaceLocationChip";

const css = readFileSync("apps/web/src/domains/creator/virtual-space/hud/space-hud.css", "utf8");
const mobile = Array.from(css.matchAll(/@media \(max-width: 1023\.98px\) \{[\s\S]*?\n\}/gu), ([block]) => block).join("\n");

afterEach(cleanup);

describe("모바일·데스크톱 위치 칩 (순수 2D 단일화)", () => {
  it("모바일에서 구역명 말줄임표를 유지하고 3D 전환 버튼을 노출하지 않는다", () => {
    expect(mobile).toMatch(/\.space-location\[data-compact\] \.space-location__text \{[^}]*min-width:\s*0\s*;/u);
    expect(css).toMatch(/\.space-location__zone-name \{[^}]*text-overflow:\s*ellipsis\s*;/u);
  });

  it("긴 프라이빗 구역명에서 나가기·검색 동작을 유지하고 3D 전환 버튼을 렌더링하지 않는다", () => {
    const onExit = vi.fn();
    const onOpenSearch = vi.fn();
    const zoneLabel = "모바일에서도 현재 구역을 읽을 수 있는 긴 프라이빗 작화 오픈 데스크";
    render(<SpaceLocationChip
      spaceName="나의 스튜디오"
      zone={{ roomId: null, labelKo: zoneLabel, labelEn: "A long private drawing desk", privateZone: true }}
      onExit={onExit}
      onOpenSearch={onOpenSearch}
    />);

    expect(screen.queryByRole("button", { name: /3D/iu })).toBeNull();
    expect(screen.getByText(zoneLabel)).toBeTruthy();
    const searchBtn = screen.getByRole("button", { name: /빠른 찾기/u });
    fireEvent.click(searchBtn);
    expect(onOpenSearch).toHaveBeenCalledOnce();
    expect(onExit).not.toHaveBeenCalled();

    const exitBtn = screen.getByRole("button", { name: "가상 스튜디오 나가기" });
    fireEvent.click(exitBtn);
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("onExit을 생략하면 도크와 중복되는 나가기 버튼을 숨기고 펄스 버튼은 44px 최소 높이를 유지한다", () => {
    render(<SpaceLocationChip
      spaceName="나의 스튜디오"
      zone={{ roomId: null, labelKo: "작화 데스크", labelEn: "Drawing desk", privateZone: false }}
    />);
    expect(screen.queryByRole("button", { name: "가상 스튜디오 나가기" })).toBeNull();
    expect(css).toMatch(/\.space-location__pulse \{[^}]*min-height:\s*44px;/u);
  });
});
