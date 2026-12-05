// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaFortuneModalCard } from "./PlazaFortuneModalCard";
import { PlazaStageHud } from "./PlazaStageHud";
import { SELF_SPEAKER_KEY, usePlazaLiveStage } from "./use-plaza-live-stage";

vi.mock("@/platform/studio-ecosystem-client", () => ({
  studioEcosystemClient: {
    postPlazaMessage: vi.fn(() => Promise.resolve({})),
    triggerPlazaEmote: vi.fn(() => Promise.resolve({})),
    upsertPlazaPresence: vi.fn(() => Promise.resolve({})),
  },
}));

function LiveStageProbe() {
  const stage = usePlazaLiveStage({
    actor: { userId: "u-test", displayName: "하린" },
    self: { visible: true, roleCode: "001.003", availability: "now", tools: ["clip-studio-ex"], cutRateKrw: 18000 },
    liveness: "live",
    activeZone: "character-art",
    streamEvents: [],
  });
  const myBubble = stage.speechBySpeaker.get(SELF_SPEAKER_KEY)?.text ?? "";
  const myEmote = stage.emotesBySpeaker.get(SELF_SPEAKER_KEY)?.emoteId ?? "";
  return (
    <div>
      <PlazaStageHud
        visualMode={stage.visualMode}
        themeId={stage.themeId}
        archetypeId={stage.archetypeId}
        headline={stage.headline}
        soundEnabled={stage.soundEnabled}
        peerCount={stage.peers.length}
        fountainBuffSecLeft={stage.fountainBuffSecLeft}
        stageToast={stage.stageToast}
        onChangeVisualMode={stage.setVisualMode}
        onChangeTheme={stage.setThemeId}
        onChangeArchetype={stage.setArchetypeId}
        onApplyHeadline={stage.setHeadline}
        onToggleSound={stage.toggleSound}
        onTriggerEmote={stage.triggerEmote}
        onSendQuickBubble={stage.sendQuickBubble}
      />
      <PlazaFortuneModalCard
        open={stage.fortuneOpen}
        fortuneIndex={stage.fortuneIndex}
        onRedraw={stage.redrawFortune}
        onShareToChat={stage.shareFortuneToChat}
        onClose={stage.closeFortune}
      />
      <button type="button" onClick={() => stage.interactLandmark("inspiration-fountain")}>
        fountain
      </button>
      <button type="button" onClick={() => stage.interactLandmark("fortune-capsule")}>
        capsule
      </button>
      <output data-testid="probe-bubble">{myBubble}</output>
      <output data-testid="probe-emote">{myEmote}</output>
    </div>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("구인 광장 가상 스튜디오 라이브 무대 & HUD", () => {
  it("즉석 말풍선 전송·1클릭 프리셋 외침·감정 표현·분수대 오라 버프·작화 캡슐이 즉시 반영된다", () => {
    render(<LiveStageProbe />);

    fireEvent.change(screen.getByTestId("plaza-quick-bubble-input"), {
      target: { value: "선화 15컷 바로 투입 가능해요!" },
    });
    fireEvent.click(screen.getByTestId("plaza-quick-bubble-send"));
    expect(screen.getByTestId("probe-bubble").textContent).toBe("선화 15컷 바로 투입 가능해요!");

    fireEvent.click(screen.getByTestId("plaza-shout-preset-ink"));
    expect(screen.getByTestId("probe-bubble").textContent).toContain("선화 작가님 급구해요");

    fireEvent.click(screen.getByTestId("plaza-emote-btn-ink-slash"));
    expect(screen.getByTestId("probe-emote").textContent).toBe("ink-slash");

    fireEvent.click(screen.getByText("fountain"));
    expect(screen.getByTestId("plaza-fountain-buff-pill").textContent).toContain("영감 오라");

    fireEvent.click(screen.getByText("capsule"));
    expect(screen.getByTestId("plaza-fortune-card")).toBeTruthy();
  });

  it("영어 모드에서 HUD 크롬에 한글이나 금지어가 남지 않고 제목 태그(h1~h3)를 쓰지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<LiveStageProbe />);
    const hud = screen.getByTestId("plaza-stage-hud");
    expect(hud.querySelector("h1, h2, h3")).toBeNull();
    expect(hud.querySelector('[data-plaza-primary="true"]')).toBeNull();
    expect(hud.textContent ?? "").not.toMatch(/[가-힣]|Invite|초대/u);
  });
});
