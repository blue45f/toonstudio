// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { PlazaActor, PlazaSelf } from "../plaza-types";

import { PlazaFortuneModalCard } from "./PlazaFortuneModalCard";
import { PlazaStageHud } from "./PlazaStageHud";
import { SELF_SPEAKER_KEY, usePlazaLiveStage } from "./use-plaza-live-stage";

vi.mock("@/platform/studio-ecosystem-client", () => ({
  studioEcosystemClient: {
    postPlazaMessage: vi.fn(() => Promise.resolve({ id: "m1" })),
    triggerPlazaEmote: vi.fn(() => Promise.resolve({ id: "e1" })),
    upsertPlazaPresence: vi.fn(() => Promise.resolve({})),
  },
}));

const ACTOR: PlazaActor = { userId: "u-1234", displayName: "하린" };
const SELF: PlazaSelf = { visible: true, roleCode: "001.003", availability: "now", tools: ["clip-studio-ex"], cutRateKrw: 18000 };

function StageHarness({ onShare }: { readonly onShare?: (text: string) => void }) {
  const stage = usePlazaLiveStage({
    actor: ACTOR,
    self: SELF,
    liveness: "live",
    activeZone: "character-art",
    streamEvents: [],
    onShareFortuneToChat: onShare,
  });
  return (
    <div>
      <div data-testid="self-bubble">{stage.speechBySpeaker.get(SELF_SPEAKER_KEY)?.text ?? ""}</div>
      <div data-testid="self-emote">{stage.emotesBySpeaker.get(SELF_SPEAKER_KEY)?.emoteId ?? ""}</div>
      <button type="button" onClick={() => stage.interactLandmark("inspiration-fountain")}>hit-fountain</button>
      <button type="button" onClick={() => stage.interactLandmark("fortune-capsule")}>hit-capsule</button>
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

describe("PlazaStageHud & usePlazaLiveStage", () => {
  it("즉석 말풍선 입력·감정 표현·영감의 분수대 오라·작화 캡슐 공유가 즉시 동작한다", () => {
    const onShare = vi.fn();
    render(<StageHarness onShare={onShare} />);

    fireEvent.change(screen.getByTestId("plaza-quick-bubble-input"), {
      target: { value: "오늘 밤 선화 12컷 가능해요!" },
    });
    fireEvent.click(screen.getByTestId("plaza-quick-bubble-send"));
    expect(screen.getByTestId("self-bubble").textContent).toBe("오늘 밤 선화 12컷 가능해요!");

    fireEvent.click(screen.getByTestId("plaza-emote-btn-coffee-cheers"));
    expect(screen.getByTestId("self-emote").textContent).toBe("coffee-cheers");

    fireEvent.click(screen.getByText("hit-fountain"));
    expect(screen.getByTestId("plaza-fountain-buff-pill").textContent).toContain("영감 오라");

    fireEvent.click(screen.getByText("hit-capsule"));
    expect(screen.getByTestId("plaza-fortune-card")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "대화에 공유하기" }));
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  it("영어 모드에서 무대 HUD 및 운세 카드에 한글과 금지어가 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<StageHarness />);
    act(() => {
      fireEvent.click(screen.getByText("hit-capsule"));
    });
    const hud = screen.getByTestId("plaza-stage-hud");
    expect(hud.querySelector("h1, h2, h3")).toBeNull();
    expect(hud.querySelector('[data-plaza-primary="true"]')).toBeNull();
    expect(hud.textContent ?? "").not.toMatch(/[가-힣]|Invite|초대/u);
    expect(container.querySelector('[data-testid="plaza-fortune-card"]')?.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
