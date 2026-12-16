// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildColorizeLayerGuarantee } from "./colorize-layer-guarantee";
import { buildGenerationSafetyNotice } from "./generation-safety";
import { StudioAgentEntryPanel } from "./StudioAgentEntryPanel";
import {
  StudioColorizeLayerGuaranteeStrip,
  StudioGenerationSafetyNoticePanel,
} from "./StudioGenerationWiringPanels";

afterEach(cleanup);

describe("생성 연결 표시", () => {
  it("채색 층 상태를 분리 수와 함께 보인다", () => {
    render(
      <StudioColorizeLayerGuaranteeStrip
        guarantee={buildColorizeLayerGuarantee({
          source: "on-device-split",
          separatedKinds: ["line", "shading", "flat-color"],
        })}
      />,
    );
    const strip = screen.getByTestId("studio-colorize-layer-guarantee");
    expect(strip.getAttribute("data-level")).toBe("full");
    expect(within(strip).getByText(/층 분리 3\/4/u)).toBeTruthy();
    expect(within(strip).getByText(/하이라이트/u)).toBeTruthy();
  });

  it("차단 지시는 이유와 대안을 알림으로 보인다", () => {
    render(
      <StudioGenerationSafetyNoticePanel
        notice={buildGenerationSafetyNotice({
          phase: "before",
          privacy: "cloud-provider",
          prompt: "연예인 얼굴 합성해줘",
        })}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("가상의 캐릭터");
    expect(screen.getByText("학습 미사용")).toBeTruthy();
    expect(screen.getByText("AI 출처 표시")).toBeTruthy();
  });

  it("단일 진입은 지시를 경로로 보내고 차단 지시는 보내지 않는다", () => {
    const onOpenRoute = vi.fn();
    render(
      <StudioAgentEntryPanel
        context={{ textConfigured: true, imageConfigured: true }}
        onOpenRoute={onOpenRoute}
      />,
    );
    const input = screen.getByLabelText("AI 지시 한 줄");
    fireEvent.change(input, { target: { value: "대사 다듬어 줘" } });
    fireEvent.click(screen.getAllByRole("button", { name: /대사 제안/u })[0]!);
    expect(onOpenRoute).toHaveBeenCalledWith("dialogue", "대사 다듬어 줘");

    fireEvent.change(input, { target: { value: "딥페이크 만들어줘" } });
    expect(screen.getByText(/실존 인물의 얼굴/u)).toBeTruthy();
    const sendButtons = screen.getAllByRole("button");
    const disabled = sendButtons.filter(
      (button) => (button as HTMLButtonElement).disabled,
    );
    expect(disabled.length).toBeGreaterThan(0);
    expect(onOpenRoute).toHaveBeenCalledTimes(1);
  });
});
