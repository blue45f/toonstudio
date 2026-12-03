// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioVirtualExperienceArtPreview } from "./StudioVirtualExperienceArtPreview";
import { StudioVirtualSpaceManualDisclosure } from "./StudioVirtualSpaceManualDisclosure";

const here = resolve(process.cwd(), "apps/web/src/domains/creator/virtual-space");

afterEach(() => {
  cleanup();
  act(() => useI18n.getState().setLang("ko"));
});

describe("사용 설명 진입점", () => {
  it("닫혀 있는 동안 패널을 마운트하지 않고, 열면 그때 lazyRetry로 마운트한다", async () => {
    act(() => useI18n.getState().setLang("ko"));
    render(<StudioVirtualSpaceManualDisclosure />);
    const disclosure = screen.getByTestId("studio-manual-spectacle-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelector("summary")?.textContent).toBe("사용 설명 보기");
    expect(screen.queryByTestId("studio-manual-spectacle-panel")).toBeNull();

    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    await waitFor(() => expect(screen.getByTestId("studio-manual-spectacle-panel")).toBeTruthy());
  });

  it("영어 모드에서는 이름표에 한글이 없다", () => {
    act(() => useI18n.getState().setLang("en"));
    render(<StudioVirtualSpaceManualDisclosure />);
    const summary = screen.getByTestId("studio-manual-spectacle-disclosure").querySelector("summary");
    expect(summary?.textContent).toBe("How it works");
    expect(summary?.textContent ?? "").not.toMatch(/[가-힣]/u);
  });

  it("썸네일은 그림만 그리고 단추 안에 대화형 요소를 넣지 않는다", () => {
    const view = render(
      <button type="button">
        <StudioVirtualExperienceArtPreview kind="landmarks" artStyle="ink" frame={0} />
      </button>,
    );
    const button = view.container.querySelector("button");
    expect(button?.querySelector("details, summary, a, button, input, select, textarea")).toBeNull();
    expect(button?.textContent ?? "").toBe("");
    expect(screen.queryByTestId("studio-manual-spectacle-disclosure")).toBeNull();
  });

  it("진입점은 꾸미기 패널에 한 번만 있고, 아트 스타일 썸네일을 그리는 로비·꾸미기 화면에는 없다", () => {
    const side = readFileSync(resolve(here, "hud/VirtualSpaceSidePanelContent.tsx"), "utf8");
    expect(side.match(/<StudioVirtualSpaceManualDisclosure \/>/gu)?.length).toBe(1);
    for (const file of [
      "StudioVirtualSpaceEntryLobby.tsx",
      "StudioVirtualSpaceCustomizationPanel.tsx",
      "StudioVirtualSpaceDecorationEditor.tsx",
      "StudioVirtualExperienceArtPreview.tsx",
    ]) {
      const source = readFileSync(resolve(here, file), "utf8");
      expect(source, file).not.toContain("StudioVirtualSpaceManualDisclosure");
      expect(source, file).not.toContain("3분 인터랙티브 매뉴얼");
    }
  });
});
