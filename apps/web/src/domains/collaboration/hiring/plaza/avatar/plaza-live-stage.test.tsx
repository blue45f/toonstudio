// @vitest-environment jsdom
/**
 * 무대 조작 시험: 조작 줄의 조작은 [무대 설정]·[반응] 팝오버 두 개로 모이고(기능은 전부 남는다),
 * 명소는 실제 일(모집 목록·광장 대화·요청 팁·면접실)을 하며, 캐릭터 발밑 고리는 색이 아니라 표지 모양으로 상태를 가른다.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaFloorEngine, TOKEN_FRONT_PX } from "../floor/PlazaFloorEngine";
import { MeToken, NoteToken, PersonToken } from "../floor/PlazaFloorToken";
import { floorWorld, zoneCenter, zoneRect } from "../floor/plaza-floor-world";
import { fakePerson } from "../plaza-shell.test-fixtures";
import { resetPlazaStore, usePlazaStore } from "../plaza-store";
import type { PlazaActor, PlazaStageThemeId } from "../plaza-types";

import { PlazaAvatarFigure } from "./PlazaAvatarFigure";
import { PlazaFortuneModalCard } from "./PlazaFortuneModalCard";
import { PlazaLandmarkMenuItems } from "./PlazaLandmarkMenuItems";
import { PlazaStageHud } from "./PlazaStageHud";
import { PlazaVirtualWorldLayer } from "./PlazaVirtualWorldLayer";
import { LANDMARK_BOX_PX, PLAZA_STAGE_THEMES } from "./plaza-avatar-catalog";
import { PLAZA_EMOTE_MOTIFS, resetPlazaSoundEngine } from "./plaza-sound";
import { resetPlazaStageStore, usePlazaStageStore } from "./plaza-stage-store";
import { SELF_SPEAKER_KEY, usePlazaLiveStage } from "./use-plaza-live-stage";

vi.mock("@/platform/studio-ecosystem-client", () => ({
  studioEcosystemClient: {
    postPlazaMessage: vi.fn(() => Promise.resolve({})),
    triggerPlazaEmote: vi.fn(() => Promise.resolve({})),
    upsertPlazaPresence: vi.fn(() => Promise.resolve({})),
  },
}));
vi.mock("@/shared/lib/auth-modal-intent", () => ({ requestAuthModalOpen: vi.fn() }));

function LiveStageProbe({ actor = { userId: "u-test", displayName: "하린" }, onDraft = vi.fn() }: { readonly actor?: PlazaActor; readonly onDraft?: (text: string) => void }) {
  const stage = usePlazaLiveStage({
    actor,
    self: { visible: true, roleCode: "001.003", availability: "now", tools: ["clip-studio-ex"], cutRateKrw: 18000 },
    liveness: "live",
    activeZone: "character-art",
    streamEvents: [],
    onShareFortuneToChat: onDraft,
  });
  return (
    <div>
      <PlazaStageHud
        visualMode={stage.visualMode}
        themeId={stage.themeId}
        lightingId={stage.lightingId}
        archetypeId={stage.archetypeId}
        headline={stage.headline}
        soundEnabled={stage.soundEnabled}
        peerCount={stage.peers.length}
        fountainBuffSecLeft={stage.fountainBuffSecLeft}
        stageToast={stage.stageToast}
        onChangeVisualMode={stage.setVisualMode}
        onChangeTheme={stage.setThemeId}
        onChangeLighting={stage.setLightingId}
        onChangeArchetype={stage.setArchetypeId}
        onApplyHeadline={stage.setHeadline}
        onToggleSound={stage.toggleSound}
        onTriggerEmote={stage.triggerEmote}
        onSendQuickBubble={stage.sendQuickBubble}
      />
      <PlazaFortuneModalCard open={stage.fortuneOpen} fortuneIndex={stage.fortuneIndex} onRedraw={stage.redrawFortune} onShareToChat={stage.shareFortuneToChat} onClose={stage.closeFortune} />
      <button type="button" onClick={() => stage.interactLandmark("fortune-capsule")}>
        capsule
      </button>
      <output data-testid="probe-mode">{stage.visualMode}</output>
      <output data-testid="probe-lighting">{stage.lightingId}</output>
      <output data-testid="probe-emote">{stage.emotesBySpeaker.get(SELF_SPEAKER_KEY)?.emoteId ?? ""}</output>
      <output data-testid="probe-bubble">{stage.speechBySpeaker.get(SELF_SPEAKER_KEY)?.text ?? ""}</output>
    </div>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  resetPlazaStore();
  resetPlazaStageStore();
});

afterEach(() => {
  cleanup();
  resetPlazaSoundEngine();
  useI18n.setState({ lang: "ko" });
});

describe("무대 조작은 팝오버 두 개로 모인다", () => {
  it("닫힌 상태에서 보이는 조작은 [무대 설정]·[반응] 둘뿐이다", () => {
    render(<LiveStageProbe />);
    const hud = screen.getByTestId("plaza-stage-hud");
    expect(within(hud).getAllByRole("button")).toHaveLength(2);
    expect(within(hud).queryByRole("combobox")).toBeNull();
    expect(within(hud).queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "무대 설정" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("[무대 설정]: 보기 전환·바탕 무늬·효과음은 그 자리에서, 캐릭터·간판은 내 상태 시트로 간다", () => {
    render(<LiveStageProbe />);
    fireEvent.click(screen.getByRole("button", { name: "무대 설정" }));
    const panel = screen.getByRole("dialog", { name: "무대 설정" });
    expect(within(panel).getByRole("combobox", { name: "바탕 무늬" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "원고 도면" }));
    expect(screen.getByTestId("probe-mode").textContent).toBe("blueprint");
    expect(within(panel).queryByRole("combobox", { name: "바탕 무늬" })).toBeNull();
    expect(within(panel).getByTestId("plaza-stage-look").textContent).toContain("간판 없음");
    fireEvent.click(within(panel).getByRole("button", { name: "꺼짐" }));
    expect(within(panel).getByRole("button", { name: "켜짐" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(panel).getByRole("button", { name: "내 상태에서 바꾸기" }));
    expect(usePlazaStore.getState().sheet).toBe("presence");
    expect(screen.queryByRole("dialog", { name: "무대 설정" })).toBeNull();
  });

  it("Escape는 팝오버를 닫고 여는 단추로 초점을 돌리며 Tab/Shift+Tab은 팝오버 내부를 순환한다", () => {
    render(<LiveStageProbe />);
    const trigger = screen.getByRole("button", { name: "반응" });
    fireEvent.click(trigger);
    const panel = screen.getByRole("dialog", { name: "반응" });
    const focusables = [...panel.querySelectorAll<HTMLElement>("button:not([disabled]), select:not([disabled]), input:not([disabled])")];
    expect(focusables.length).toBeGreaterThan(2);
    expect(document.activeElement).toBe(focusables[0]);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(focusables[focusables.length - 1]);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(focusables[0]);
    fireEvent.keyDown(document.activeElement ?? panel, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "반응" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("아래 자리가 모자라고 위가 넓으면 팝오버를 위로 열고, 높이는 위쪽 자리까지만 쓴다", () => {
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const isTrigger = this.getAttribute("data-testid") === "plaza-stage-react-trigger";
      return { x: 0, y: isTrigger ? 600 : 0, top: isTrigger ? 600 : 0, bottom: isTrigger ? 644 : 0, left: 0, right: 0, width: 44, height: isTrigger ? 44 : 0, toJSON: () => ({}) } as DOMRect;
    });
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("role") === "dialog" ? 480 : 0;
    });
    try {
      render(<LiveStageProbe />);
      fireEvent.click(screen.getByRole("button", { name: "반응" }));
      const panel = screen.getByRole("dialog", { name: "반응" });
      expect(panel.getAttribute("data-plaza-popover-place")).toBe("up");
      expect(panel.className).toContain("bottom-full");
      // 화면 높이 768(jsdom) · 사이트 머리 60 → 위쪽 자리 600 − 60 − 12 = 528
      expect(panel.style.maxHeight).toBe("528px");
    } finally {
      rect.mockRestore();
      scroll.mockRestore();
    }
  });

  it("[반응]: 반응 여섯은 내 캐릭터에 바로, 외침 문장은 대화 입력창 초안으로만 간다", () => {
    const onDraft = vi.fn();
    render(<LiveStageProbe onDraft={onDraft} />);
    fireEvent.click(screen.getByRole("button", { name: "반응" }));
    const panel = screen.getByRole("dialog", { name: "반응" });
    expect(within(panel).getAllByRole("button").filter((b) => b.getAttribute("data-testid")?.startsWith("plaza-emote-btn-"))).toHaveLength(6);
    expect(within(panel).getByTestId("plaza-react-scope").textContent).toContain("광장에 있는 사람 모두");
    fireEvent.click(within(panel).getByTestId("plaza-emote-btn-ink-slash"));
    expect(screen.getByTestId("probe-emote").textContent).toBe("ink-slash");
    fireEvent.click(within(panel).getByTestId("plaza-shout-preset-ink"));
    expect(onDraft).toHaveBeenCalledWith(expect.stringContaining("선화 작가님을 구해요"));
    expect(screen.getByTestId("probe-bubble").textContent).toBe("");
  });

  it("손님에게는 반응이 이 화면에만 보인다고 말하고, 열린 팝오버 안에서는 상태 토스트가 가려지지 않는다", () => {
    render(<LiveStageProbe actor={{ userId: null, displayName: null }} />);
    act(() => {
      usePlazaStageStore.getState().showNotice({ kind: "reaction", text: "잠시 뒤에 다시 눌러 주세요." });
    });
    const floatingToast = screen.getByTestId("plaza-stage-toast");
    expect(floatingToast.getAttribute("data-plaza-toast-placement")).toBe("floating");

    fireEvent.click(screen.getByRole("button", { name: "반응" }));
    const panel = screen.getByRole("dialog", { name: "반응" });
    expect(screen.getByTestId("plaza-react-scope").textContent).toContain("이 화면에만");
    const embeddedToast = within(panel).getByTestId("plaza-stage-toast");
    expect(embeddedToast.getAttribute("data-plaza-toast-placement")).toBe("popover");
    expect(embeddedToast.textContent).toContain("잠시 뒤에 다시 눌러 주세요.");
  });

  it("영어 모드에서 두 팝오버 모두 한글·금지어가 없고 제목 태그·주 단추 표지를 쓰지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<LiveStageProbe />);
    const hud = screen.getByTestId("plaza-stage-hud");
    for (const name of ["Stage settings", "React"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(hud.textContent ?? "").not.toMatch(/[가-힣]|Invite|초대|\blive\b/u);
      expect(hud.querySelector("h1, h2, h3, [data-plaza-primary='true']")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name }));
    }
  });
});

describe("명소는 실제 일을 한다", () => {
  it("요청 팁: 결과를 약속하지 않는 팁, [다른 팁], [대화 입력창에 넣기]", () => {
    const onDraft = vi.fn();
    render(<LiveStageProbe onDraft={onDraft} />);
    fireEvent.click(screen.getByText("capsule"));
    const card = screen.getByTestId("plaza-fortune-card");
    const first = card.textContent ?? "";
    expect(first).not.toMatch(/두 배|행운|궁합|한 번에 통과/);
    fireEvent.click(within(card).getByRole("button", { name: "다른 팁" }));
    expect(screen.getByTestId("plaza-fortune-card").textContent).not.toBe(first);
    fireEvent.click(within(screen.getByTestId("plaza-fortune-card")).getByRole("button", { name: "대화 입력창에 넣기" }));
    expect(onDraft).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("plaza-fortune-card")).toBeNull();
  });

  it("[⋯] 메뉴 항목: 모집 보기 → 모집 목록, 광장 대화 → 대화 탭, 요청 팁 → 팁 카드, 면접실 → 링크", () => {
    const onDone = vi.fn();
    usePlazaStore.setState({ paneTab: "people", postView: "detail" });
    render(<PlazaLandmarkMenuItems onDone={onDone} />);
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["모집 보기", "광장 대화", "요청 팁", "면접실"]);
    fireEvent.click(items[0]);
    expect(usePlazaStore.getState()).toMatchObject({ paneTab: "posts", postView: "list" });
    fireEvent.click(items[1]);
    expect(usePlazaStore.getState().paneTab).toBe("talk");
    fireEvent.click(items[2]);
    expect(usePlazaStageStore.getState().tipOpen).toBe(true);
    expect(items[3].tagName).toBe("A");
    expect(items[3].getAttribute("href")).toBe("/team/recruiting?panel=rooms");
    expect(onDone).toHaveBeenCalledTimes(3);
  });

  it("바닥 명소: 테두리 단추 + 선 아이콘(알약·그림자·후광·생성 그림 0), 면접실은 링크, 내 다른 탭은 사람이 아닌 흐린 표지", () => {
    const onInteract = vi.fn();
    const { container } = render(
      <div>
        <PlazaVirtualWorldLayer
          world={floorWorld("landscape")}
          scale={0.73}
          activeZone={null}
          visualMode="studio"
          themeId="cyber-neon"
          peers={[{ tabId: "tab-a", x: 300, y: 300, facing: "down", updatedAtMs: Date.now() }]}
          onInteractLandmark={onInteract}
        />
      </div>,
    );
    const landmarks = [...container.querySelectorAll<HTMLElement>("[data-plaza-landmark]")];
    expect(landmarks).toHaveLength(4);
    for (const el of landmarks) {
      expect(el.className).not.toMatch(/rounded-full|shadow|scale-/);
      expect(el.getAttribute("tabindex")).toBe("-1");
    }
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-plaza-pattern='speed']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-landmark='interview-conservatory']")?.tagName).toBe("A");
    fireEvent.click(landmarks[0]);
    expect(onInteract).toHaveBeenCalledWith("inspiration-fountain", landmarks[0]);
    const tab = container.querySelector("[data-plaza-other-tab='tab-a']");
    expect(tab?.textContent).toBe("내 다른 탭");
    expect(tab?.querySelector("[data-plaza-avatar-figure]")).toBeNull();
  });
});

describe("캐릭터 발밑 고리는 표지 모양으로 상태를 가른다(L9)", () => {
  const draw = (availability: "now" | "with-notice" | "on-deadline") => {
    const { container, unmount } = render(<PlazaAvatarFigure archetypeId="line-artist" availability={availability} />);
    const figure = container.querySelector("[data-plaza-avatar-figure]") as HTMLElement;
    const rings = [...figure.querySelectorAll("[data-plaza-figure-ring]")];
    const result = {
      state: figure.getAttribute("data-plaza-figure-state"),
      rings: rings.length,
      widths: rings.map((r) => r.getAttribute("stroke-width")),
      strokes: rings.map((r) => (r as SVGElement).style.stroke),
      marker: figure.querySelector("[data-plaza-figure-marker='now']") !== null,
    };
    unmount();
    return result;
  };

  it("지금 가능 = 고리 + 사각 표지 · 일정 맞춰 = 고리만 · 마감 중 = 이중 고리, 고리 굵기·색은 셋 다 같다", () => {
    const now = draw("now");
    const notice = draw("with-notice");
    const deadline = draw("on-deadline");
    expect(now).toMatchObject({ state: "now", rings: 1, marker: true });
    expect(notice).toMatchObject({ state: "with-notice", rings: 1, marker: false });
    expect(deadline).toMatchObject({ state: "on-deadline", rings: 2, marker: false });
    for (const r of [now, notice, deadline]) {
      expect(new Set(r.widths)).toEqual(new Set(["1.5"]));
      expect(new Set(r.strokes)).toEqual(new Set(["var(--color-line-strong)"]));
    }
  });

  it("무대 알림(반응·간판 실패)은 바닥 띠를 밀어내지 않고 위로 떠서 보이고 [알림 닫기]로 지운다", () => {
    render(<LiveStageProbe />);
    act(() => usePlazaStageStore.getState().showNotice({ kind: "reaction", text: "반응을 광장에 보내지 못했어요" }));
    const toast = screen.getByTestId("plaza-stage-toast");
    expect(toast.getAttribute("role")).toBe("alert");
    expect(toast.textContent).toContain("반응을 광장에 보내지 못했어요");
    expect(toast.className).toContain("absolute");
    expect(toast.className).toContain("bottom-full");
    expect(toast.className).toContain("right-0");
    expect(toast.className).toContain("z-[25]");
    fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("3단 무대 조명 설정(daylight/golden/night)은 닫힌 HUD 2버튼 계약을 유지하며 대화상자 안에서 전환된다", () => {
    render(<LiveStageProbe />);
    const hud = screen.getByTestId("plaza-stage-hud");
    expect(within(hud).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByTestId("probe-lighting").textContent).toBe("daylight");
    fireEvent.click(screen.getByRole("button", { name: "무대 설정" }));
    const panel = screen.getByRole("dialog", { name: "무대 설정" });
    fireEvent.click(within(panel).getByRole("button", { name: "노을 빛" }));
    expect(screen.getByTestId("probe-lighting").textContent).toBe("golden");
  });

  it("전신 아바타는 img 태그 없이 각 직군 고유 CSS 스프라이트를 북쪽 보행에도 유지하고 L9 고리와 recent 투명도를 함께 적용한다", () => {
    const { container, rerender } = render(<PlazaAvatarFigure archetypeId="colorist" pose="work" availability="now" />);
    expect(container.querySelector("img")).toBeNull();
    const sprite = container.querySelector("[data-plaza-cast-sprite='colorist']") as HTMLElement | null;
    expect(sprite?.getAttribute("data-plaza-cast-pose")).toBe("work");
    expect(sprite?.style.backgroundImage).toContain("colorist-work.webp");

    rerender(<PlazaAvatarFigure archetypeId="colorist" facing="up" moving availability="now" freshness="recent" />);
    expect(container.querySelector("img")).toBeNull();
    const outer = container.querySelector("[data-plaza-avatar-figure='colorist']") as HTMLElement;
    expect(outer.style.opacity).toBe("");
    const northSprite = container.querySelector("[data-plaza-cast-sprite='colorist']") as HTMLElement;
    expect(northSprite.getAttribute("data-plaza-cast-pose")).toBe("walk-up");
    expect(northSprite.style.backgroundImage).toContain("colorist-idle.webp");
    expect(northSprite.style.backgroundImage).not.toContain("creator-walk-up.webp");
    expect(northSprite.style.transform).toContain("scale(0.95)");
    expect(northSprite.style.transform).toContain("translateY(-3px)");
    expect(northSprite.style.filter).toContain("brightness(0.94)");
    expect(northSprite.style.opacity).toBe("0.7");
    expect(container.querySelector("[data-plaza-dust='true'] [data-plaza-north-stride='true']")).not.toBeNull();
    const coloristRings = [...outer.querySelectorAll("[data-plaza-figure-ring]")];
    expect(coloristRings).toHaveLength(1);
    expect(coloristRings[0].getAttribute("stroke-width")).toBe("1.5");
    expect((coloristRings[0] as SVGElement).style.stroke).toBe("var(--color-line-strong)");
    expect(outer.querySelector("[data-plaza-figure-marker='now']")).not.toBeNull();

    rerender(<PlazaAvatarFigure archetypeId="cat-mascot" facing="up" moving availability="on-deadline" />);
    expect(container.querySelector("img")).toBeNull();
    const catOuter = container.querySelector("[data-plaza-avatar-figure='cat-mascot']") as HTMLElement;
    const catSprite = container.querySelector("[data-plaza-cast-sprite='cat-mascot']") as HTMLElement;
    expect(catSprite.getAttribute("data-plaza-cast-pose")).toBe("walk-up");
    expect(catSprite.style.backgroundImage).toContain("studio-cat-mascot-idle.webp");
    expect(catSprite.style.backgroundImage).not.toContain("creator-walk-up.webp");
    expect(catSprite.style.transform).toContain("scale(0.95)");
    expect(catSprite.style.filter).toContain("brightness(0.94)");
    const catRings = [...catOuter.querySelectorAll("[data-plaza-figure-ring]")];
    expect(catRings).toHaveLength(2);
    for (const ring of catRings) {
      expect(ring.getAttribute("stroke-width")).toBe("1.5");
      expect((ring as SVGElement).style.stroke).toBe("var(--color-line-strong)");
    }
  });

  it("가상 세계 층은 6대 테마 고유 중정 원화·분위기 SVG·접지 매트·등불 헤일로·불투명 배지를 img 없이 렌더링한다", () => {
    const { container, rerender } = render(
      <PlazaVirtualWorldLayer
        world={floorWorld("landscape")}
        scale={0.73}
        activeZone="character-art"
        visualMode="studio"
        themeId="cyber-neon"
        lightingId="night"
        seats={[{ id: "p1", x: 240, y: 200, zone: "character-art" }]}
        peers={[{ tabId: "tab-b", x: 300, y: 300, facing: "down", updatedAtMs: Date.now() }]}
        onInteractLandmark={vi.fn()}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    const backdrop = container.querySelector("[data-plaza-studio-backdrop='cyber-neon'] > div") as HTMLElement;
    expect(backdrop.style.backgroundImage).toContain("plaza-sky-atrium.webp");
    expect(backdrop.className).toContain("opacity-[0.58]");
    expect(container.querySelector("[data-plaza-theme-atmosphere='cyber-neon']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-theme-detail='sky-atrium-brass']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-lighting-overlay='night']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-lantern-halos='night']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-medallion-lantern='true']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-active-threshold='character-art']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-desk-lamp='p1']")).not.toBeNull();
    const studioDesk = container.querySelector("[data-plaza-seat-desk='p1']") as SVGGElement;
    expect(studioDesk.getAttribute("data-plaza-desk-style")).toBe("studio");
    const matEllipse = studioDesk.querySelector("ellipse");
    expect(matEllipse).not.toBeNull();
    expect(matEllipse?.getAttribute("cy")).toBe("208");
    const otherTabPill = container.querySelector("[data-plaza-other-tab='tab-b'] span:last-child") as HTMLElement;
    expect(otherTabPill.className).toContain("bg-canvas");
    expect(otherTabPill.className).toContain("border-line-strong");

    // 명소 캡션·아이콘 호버 링·박스 크기 검증
    expect(LANDMARK_BOX_PX.landscape).toEqual({ w: 92, h: 68 });
    const firstLandmark = container.querySelector<HTMLElement>("[data-plaza-landmark]")!;
    expect(firstLandmark.style.width).toBe("92px");
    expect(firstLandmark.style.height).toBe("68px");
    const caption = firstLandmark.querySelectorAll("span")[firstLandmark.querySelectorAll("span").length - 1];
    expect(caption.className).toContain("shrink-0");
    expect(caption.className).toContain("max-w-[92px]");
    expect(firstLandmark.querySelector("span")?.className).toContain("group-hover:ring-2");

    rerender(
      <PlazaVirtualWorldLayer
        world={floorWorld("landscape")}
        scale={0.73}
        activeZone="character-art"
        visualMode="studio"
        themeId="romance-conservatory"
        lightingId="golden"
        seats={[{ id: "p1", x: 240, y: 200, zone: "character-art" }]}
        peers={[]}
        onInteractLandmark={vi.fn()}
      />,
    );
    const conservatoryBackdrop = container.querySelector("[data-plaza-studio-backdrop='romance-conservatory'] > div") as HTMLElement;
    expect(conservatoryBackdrop.style.backgroundImage).toContain("plaza-romance-conservatory.webp");
    expect(container.querySelector("[data-plaza-theme-detail='conservatory-botanical']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-lantern-halos='golden']")).not.toBeNull();

    rerender(
      <PlazaVirtualWorldLayer
        world={floorWorld("landscape")}
        scale={0.73}
        activeZone={null}
        visualMode="studio"
        themeId="seoul-editorial"
        lightingId="daylight"
        seats={[]}
        peers={[]}
        onInteractLandmark={vi.fn()}
      />,
    );
    const editorialBackdrop = container.querySelector("[data-plaza-studio-backdrop='seoul-editorial'] > div") as HTMLElement;
    expect(editorialBackdrop.style.backgroundImage).toContain("plaza-seoul-editorial.webp");
    expect(container.querySelector("[data-plaza-theme-detail='editorial-drafting']")).not.toBeNull();

    // 6대 테마 전체가 각각 고유 분위기 SVG 레이어를 img 없이 렌더링한다.
    const details = new Set<string>();
    for (const theme of PLAZA_STAGE_THEMES) {
      rerender(
        <PlazaVirtualWorldLayer
          world={floorWorld("landscape")}
          scale={0.73}
          activeZone={null}
          visualMode="studio"
          themeId={theme.id as PlazaStageThemeId}
          lightingId="daylight"
          seats={[]}
          peers={[]}
          onInteractLandmark={vi.fn()}
        />,
      );
      expect(container.querySelector("img")).toBeNull();
      const detail = container.querySelector("[data-plaza-theme-detail]")?.getAttribute("data-plaza-theme-detail");
      expect(detail).toBeTruthy();
      if (detail) details.add(detail);
    }
    expect(details.size).toBe(6);
  });

  it("토큰 간격·말풍선 꼬리·스튜디오 노치 숨김·빈 쪽지 + 단서를 정확히 렌더링한다", () => {
    const { container, rerender } = render(
      <div>
        <MeToken meRef={vi.fn()} label="나" roleCode="001.003" visualMode="studio" bubbleText="안녕!" />
        <PersonToken
          person={fakePerson({ id: "p-1", name: "서윤" })}
          x={120}
          y={120}
          label="서윤"
          ariaLabel="서윤"
          showLabel
          match={null}
          visualMode="studio"
          bubbleText="선화 작업 중"
          onPick={vi.fn()}
          tokenRef={vi.fn()}
        />
        <NoteToken
          kind="placeholder"
          x={200}
          y={60}
          figure=""
          urgent={false}
          sync="synced"
          provenance="server"
          selected={false}
          visualMode="studio"
          ariaLabel="새 모집"
          onPick={vi.fn()}
          noteKey="ph-1"
        />
      </div>,
    );
    expect(container.querySelector("[data-plaza-me-notch]")).toBeNull();
    const meBubble = container.querySelector<HTMLElement>("[data-plaza-speech-bubble='me']")!;
    expect(meBubble.className).toContain("mb-3");
    expect(meBubble.querySelector("[data-plaza-speech-tail='true']")).not.toBeNull();
    const mePill = container.querySelector("[data-plaza-me='true'] > span:last-child") as HTMLElement;
    expect(mePill.className).toContain("mt-2.5");

    const personBtn = container.querySelector<HTMLElement>("[data-plaza-token='person']")!;
    expect(personBtn.className).toContain("hover:z-[7]");
    const personBubble = container.querySelector<HTMLElement>("[data-plaza-speech-bubble='person']")!;
    expect(personBubble.className).toContain("mb-1.5");
    expect(personBubble.querySelector("[data-plaza-speech-tail='true']")).not.toBeNull();

    const placeholder = container.querySelector<HTMLElement>("[data-plaza-token='note-placeholder']")!;
    expect(placeholder.className).toContain("transition-[transform,translate]");
    expect(placeholder.className).not.toContain("transition-all");
    expect(placeholder.querySelector("[data-plaza-note-plus='true']")?.textContent).toBe("+");

    rerender(<MeToken meRef={vi.fn()} label="나" roleCode="001.003" visualMode="blueprint" />);
    expect(container.querySelector("[data-plaza-me-notch='true']")).not.toBeNull();
    const blueprintPill = container.querySelector("[data-plaza-me='true'] > span:last-child") as HTMLElement;
    expect(blueprintPill.className).toContain("mt-0.5");
  });

  it("walkToZone은 구역 중앙에 이미 사람이 앉아 있으면 겹치지 않도록 구역 안 안전 위치로 비켜 선다", () => {
    const engine = new PlazaFloorEngine({ raf: () => 1, cancelRaf: () => undefined, now: () => 0 });
    engine.setReducedMotion(true);
    engine.setSize(1200, 800);
    const world = floorWorld("landscape");
    const center = zoneCenter(world, "character-art");
    const rect = zoneRect(world, "character-art");
    const scale = engine.getSnapshot().scale;

    engine.setPeople([{ id: "occupied-1", x: center.x, y: center.y }]);
    engine.walkToZone("character-art");
    const dest = engine.meWorld();
    const dist = Math.hypot(dest.x - center.x, dest.y - center.y);
    expect(dist).toBeGreaterThanOrEqual(TOKEN_FRONT_PX / scale - 0.5);
    expect(dest.x).toBeGreaterThanOrEqual(rect.x);
    expect(dest.x).toBeLessThanOrEqual(rect.x + rect.w);
    expect(dest.y).toBeGreaterThanOrEqual(rect.y);
    expect(dest.y).toBeLessThanOrEqual(rect.y + rect.h);
    engine.destroy();
  });

  it("오디오 엔진은 6개 반응마다 고유한 2음 펜타토닉 모티프를 가지며 8ms 어택 램프와 단일 AudioContext를 사용한다", () => {
    const motifKeys = new Set(Object.values(PLAZA_EMOTE_MOTIFS).map(([a, b]) => `${a}-${b}`));
    expect(motifKeys.size).toBe(6);

    const linearRamp = vi.fn();
    const createOsc = vi.fn(() => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createGain = vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: linearRamp, exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }));
    let ctxCount = 0;
    class MockAudioContext {
      state = "running";
      currentTime = 1;
      destination = {};
      constructor() {
        ctxCount += 1;
      }
      createOscillator = createOsc;
      createGain = createGain;
      close = vi.fn(() => Promise.resolve());
    }
    vi.stubGlobal("AudioContext", MockAudioContext);
    try {
      render(<LiveStageProbe />);
      // 기본 꺼짐 상태에서는 AudioContext를 만들지 않는다.
      fireEvent.click(screen.getByRole("button", { name: "반응" }));
      fireEvent.click(screen.getByTestId("plaza-emote-btn-ink-slash"));
      expect(ctxCount).toBe(0);

      // 효과음을 켜면 확인 차임 2음을 재생하고 단일 AudioContext를 재사용한다.
      fireEvent.click(screen.getByRole("button", { name: "무대 설정" }));
      const panel = screen.getByRole("dialog", { name: "무대 설정" });
      fireEvent.click(within(panel).getByRole("button", { name: "꺼짐" }));
      expect(ctxCount).toBe(1);
      expect(createOsc).toHaveBeenCalledTimes(2);
      expect(linearRamp).toHaveBeenCalledWith(expect.any(Number), expect.closeTo(1.008, 4));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("요청 팁 카드에서 [대화 입력창에 넣기]를 누르면 #plaza-talk-draft로 초점을 이동한다", () => {
    const onDraft = vi.fn();
    render(
      <div>
        <input id="plaza-talk-draft" type="text" aria-label="대화 초안" />
        <LiveStageProbe onDraft={onDraft} />
      </div>,
    );
    const opener = screen.getByText("capsule");
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "대화 입력창에 넣기" }));
    expect(onDraft).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.getElementById("plaza-talk-draft"));
  });
});
