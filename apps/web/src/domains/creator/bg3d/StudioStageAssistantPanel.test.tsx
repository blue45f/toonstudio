// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { activateStudioModalSheet } from "../workspace/useStudioModalSheet";
import { SheetHandle } from "./StudioBg3dSceneAssistantChrome";
import { StageActorDetailTools } from "./StudioStageActorDetailView";
import { StudioStageAssistantPanel } from "./StudioStageAssistantPanel";
import { StudioStageRecastPicker } from "./StudioStageRecastPicker";
import { createStudioBg3dSceneKeyboardHandler } from "./studio-bg3d-scene-keyboard";
import { webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";
import type { StageActorDetailView } from "./useStageActorDetailView";
import { useStageToolAnchor } from "./useStageToolAnchor";

afterEach(cleanup);

function Hands() {
  const anchor = useStageToolAnchor("hands");
  const [expanded, setExpanded] = useState(false);
  return <div {...anchor}>
    <button type="button" data-stage-disclosure aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>손 모양</button>
    {expanded && <button type="button">주먹</button>}
  </div>;
}

function Pose() {
  return <section {...useStageToolAnchor("pose")} tabIndex={-1} aria-label="연기">대화</section>;
}

function PropsTool() {
  return <section {...useStageToolAnchor("props")} tabIndex={-1} aria-label="소품 편집">컵</section>;
}

function ActorTools({ actor, busy = false }: { actor?: WebtoonStageActor; busy?: boolean }) {
  return <StudioStageAssistantPanel arrange handle={null} detail="정밀 편집" onDetail={vi.fn()}>
    {inlineSteps => <div className="scene-assistant__panel-scroll">{inlineSteps}
      {actor && <>
        <StudioStageRecastPicker instanceId="lead" currentHash={"sha256:" + webtoonStageModel(actor, "mobile").sha256}
          profile="mobile" disabled={busy} onSpawn={vi.fn()} />
        <Pose />
        <Hands />
        <PropsTool />
        <StageActorDetailTools detail={{ focus: () => null, disabled: false, restore: null, clear: vi.fn() }} locked={false} />
      </>}
    </div>}
  </StudioStageAssistantPanel>;
}

function Fixture({ ready = true, arrange = true, onDetail = vi.fn() }) {
  return <StrictMode>
    <StudioStageAssistantPanel arrange={arrange} title="배치·포즈" steps={<button type="button">구도 단계</button>} handle={null} detail="장면 템플릿" onDetail={onDetail}>
      {inlineSteps => <div className="scene-assistant__panel-scroll">{inlineSteps}
        <Pose />
        {ready && <Hands />}
      </div>}
    </StudioStageAssistantPanel>
  </StrictMode>;
}

const bar = () => screen.getByRole("group", { name: "선택 인물 바로 가기" });
describe("선택한 인물의 편집 도구로 이동", () => {
  it.each([
    ["ko", "옆모습 보기", "얼굴 크게 보기", "왼손 크게 보기", "손등 맞춤"],
    ["en", "Frame side view", "Frame face", "Frame left hand", "Hand angle"],
  ] as const)("%s에서 실제 구도만 표시하고 카메라를 직접 옮기면 손등 맞춤도 감춘다", (lang, side, face, hand, angle) => {
    const previous = useI18n.getState().lang;
    useI18n.setState({ lang });
    try {
      const focus = vi.fn<StageActorDetailView["focus"]>(() => null);
      const view = (activeShot: StageActorDetailView["activeShot"], activeHandAligned = true) =>
        <StageActorDetailTools locked={false} detail={{
          activeShot, activeHandAligned, focus, restore: () => true, clear: vi.fn(), disabled: false,
        }} />;
      const { rerender } = render(view("sideView"));
      const current = () => screen.queryAllByRole("button", { pressed: true });
      expect(current()).toEqual([screen.getByRole("button", { name: side })]);
      expect(screen.queryByRole("button", { name: angle })).toBeNull();
      rerender(view("headshot"));
      const frontLabel = lang === "ko" ? "얼굴 정면" : "Face front";
      expect(current()).toEqual([screen.getByRole("button", { name: frontLabel }), screen.getByRole("button", { name: face })]);
      expect(screen.queryByRole("button", { name: angle })).toBeNull();
      rerender(view("leftHand", false));
      expect(screen.queryByRole("button", { name: frontLabel })).toBeNull();
      expect(current()).toEqual([screen.getByRole("button", { name: hand })]);
      fireEvent.click(screen.getByRole("button", { name: angle, pressed: false }));
      expect(focus).toHaveBeenCalledWith("leftHand", true);
      rerender(view(null));
      expect(current()).toHaveLength(0);
      expect(screen.queryByRole("button", { name: angle })).toBeNull();
      expect(focus).toHaveBeenCalledOnce();
    } finally { useI18n.setState({ lang: previous }); }
  });

  it("좁은 화면에서 구도를 직접 눌러도 바로 가기와 같은 위치에 도구를 맞추고 다른 스크롤은 유지한다", () => {
    let narrow = true;
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() { return narrow && query.includes("max-width: 1023px"); },
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    try {
      const { container } = render(<ActorTools actor="seoyun" />);
      const content = container.querySelector<HTMLElement>(".scene-assistant__panel-scroll");
      const panel = container.querySelector<HTMLElement>(".scene-assistant__panel");
      if (!content || !panel) throw new Error("배치 패널이 없어요.");
      const section = screen.getByRole("region", { name: "자세 살펴보기" });
      vi.spyOn(content, "getBoundingClientRect").mockReturnValue(new DOMRect(8, 534, 358, 212));
      vi.spyOn(section, "getBoundingClientRect").mockImplementation(() => new DOMRect(22, 562 - content.scrollTop, 330, 102));
      const side = screen.getByRole("button", { name: "옆모습 보기" });
      side.focus();
      fireEvent.click(side, { detail: 1 });
      expect(content.scrollTop).toBe(26);
      expect(document.activeElement).toBe(side);
      fireEvent.click(within(bar()).getByRole("button", { name: "확대 바로 가기" }));
      expect(content.scrollTop).toBe(26);
      expect(document.activeElement).toBe(section);
      narrow = false;
      content.scrollTop = 5;
      fireEvent.click(side);
      expect(content.scrollTop).toBe(5);
      expect(panel.scrollTop).toBe(0);
      expect(window.scrollY).toBe(0);
    } finally { vi.unstubAllGlobals(); }
  });

  it("바로 가기와 도구에서 누른 삭제 키는 장면의 인물을 지우지 않는다", () => {
    render(<ActorTools actor="seoyun" />);
    const deleteSelected = vi.fn();
    const onKey = createStudioBg3dSceneKeyboardHandler({
      selectedIdsRef: { current: new Set(["lead"]) }, captureInFlightRef: { current: false },
      physicsPhaseRef: { current: "idle" }, webXrSessionStateRef: { current: { status: "idle" } },
      measurementActiveRef: { current: false }, deleteSelected,
      undo: vi.fn(), redo: vi.fn(), cancelMeasurement: vi.fn(), setTransformMode: vi.fn(),
    });
    window.addEventListener("keydown", onKey);
    try {
      const shortcuts = within(bar()).getAllByRole("button");
      expect(shortcuts).toHaveLength(5);
      for (const button of shortcuts) {
        fireEvent.click(button, { detail: 1 });
        const target = document.getElementById(button.getAttribute("aria-controls") ?? "");
        const focused = document.activeElement;
        if (!target || !focused) throw new Error("도구가 연결되지 않았습니다.");
        expect(target.contains(focused)).toBe(true);
        for (const key of ["Delete", "Backspace"]) {
          fireEvent.keyDown(button, { key });
          fireEvent.keyDown(target, { key });
          fireEvent.keyDown(focused, { key });
        }
      }
      expect(deleteSelected).not.toHaveBeenCalled();
      fireEvent.keyDown(document.body, { key: "Delete" });
      expect(deleteSelected).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("keydown", onKey);
    }
  });

  it("키보드로 교체하면 새 모델을 준비한 뒤 같은 자리의 배역 버튼과 바로 가기로 돌아간다", () => {
    const { rerender } = render(<ActorTools actor="seoyun" />);
    const shortcut = () => within(bar()).getByRole("button", { name: "배역 바로 가기" });
    fireEvent.click(shortcut(), { detail: 0 });
    const search = screen.getByRole("searchbox");
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "도진" } });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    const card = screen.getByRole("button", { name: /배역 교체 도진/u });
    expect(document.activeElement).toBe(card);
    fireEvent.click(card);
    rerender(<ActorTools actor="seoyun" busy />);
    rerender(<ActorTools />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    rerender(<ActorTools actor="dojin" busy />);
    expect(document.activeElement).toBe(document.body);
    rerender(<ActorTools actor="dojin" />);
    const toggle = screen.getByRole("button", { name: "배역 바꾸기", description: /현재 · 도진/u });
    expect(document.activeElement).toBe(toggle);
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(document.activeElement).toBe(shortcut());
    fireEvent.click(shortcut(), { detail: 1 });
    expect(document.activeElement).toBe(toggle);
  });

  it("원고 모달에서 첫 Escape는 선택 도구로 돌아가고 다음 Escape만 편집기를 닫는다", () => {
    const dismiss = vi.fn();
    render(<div role="dialog" aria-modal="true"><ActorTools actor="sian" /></div>);
    const dialog = screen.getByRole("dialog");
    const release = activateStudioModalSheet({ dialog, document, root: document.body, onDismiss: dismiss });
    try {
      const pose = within(bar()).getByRole("button", { name: "포즈 바로 가기" });
      fireEvent.click(pose);
      const section = screen.getByRole("region", { name: "연기" });
      expect(document.activeElement).toBe(section);
      fireEvent.keyDown(section, { key: "Escape", isComposing: true });
      fireEvent.keyDown(section, { key: "Escape" });
      expect(dismiss).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(pose);
      const cast = within(bar()).getByRole("button", { name: "배역 바로 가기" });
      fireEvent.click(cast);
      const search = screen.getByRole("searchbox");
      fireEvent.change(search, { target: { value: "도진" } });
      fireEvent.keyDown(search, { key: "Escape" });
      expect(search).toHaveProperty("value", "");
      fireEvent.keyDown(search, { key: "Escape" });
      expect(screen.queryByRole("searchbox")).toBeNull();
      fireEvent.keyDown(screen.getByRole("button", { name: "배역 바꾸기" }), { key: "Escape" });
      expect(document.activeElement).toBe(cast);
      expect(dismiss).not.toHaveBeenCalled();
      fireEvent.keyDown(cast, { key: "Escape" });
      expect(dismiss).toHaveBeenCalledOnce();
    } finally {
      release();
    }
  });

  it("표정 카드보다 짧은 화면에서는 단계 버튼만 본문으로 옮기고 도구와 편집 상태를 유지한다", () => {
    const changes = new EventTarget();
    let short = false;
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() { return short && query.includes("orientation: portrait") && query.includes("max-height"); },
      addEventListener: changes.addEventListener.bind(changes),
      removeEventListener: changes.removeEventListener.bind(changes),
    }));
    try {
      const { container } = render(<Fixture />);
      const scroll = container.querySelector(".scene-assistant__panel-scroll");
      const step = () => screen.getByRole("button", { name: "구도 단계" });
      expect(scroll?.contains(step())).toBe(false);
      const button = screen.getByRole("button", { name: "손 모양" });
      fireEvent.click(button);
      const gesture = screen.getByRole("button", { name: "주먹" });
      for (const portrait of [true, false, true]) {
        short = portrait;
        act(() => { changes.dispatchEvent(new Event("change")); });
        expect(scroll?.contains(step())).toBe(short);
        expect(scroll?.contains(bar())).toBe(false);
        expect(screen.getByRole("button", { name: "주먹" })).toBe(gesture);
        expect(button.getAttribute("aria-expanded")).toBe("true");
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("짧은 가로 화면에서는 바로 접고 세로로 돌아오면 같은 손잡이로 높이를 늘린다", () => {
    const changes = new EventTarget();
    let horizontal = false;
    const onChange = vi.fn();
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        const minWidth = Number(query.match(/min-width: (\d+)px/u)?.[1]);
        return horizontal && query.includes("orientation: landscape") && minWidth <= 568;
      },
      addEventListener: changes.addEventListener.bind(changes),
      removeEventListener: changes.removeEventListener.bind(changes),
    }));
    try {
      render(<SheetHandle state="half" onChange={onChange} buttonRef={null} placementActive={false} onOpenInsertSettings={undefined} />);
      const handle = screen.getByRole("button", { name: "도구 패널 펼치기" });
      horizontal = true;
      act(() => { changes.dispatchEvent(new Event("change")); });
      expect(screen.getByRole("button", { name: "도구 패널 접기" })).toBe(handle);
      fireEvent.click(handle);
      expect(onChange).toHaveBeenLastCalledWith("peek");
      horizontal = false;
      act(() => { changes.dispatchEvent(new Event("change")); });
      expect(screen.getByRole("button", { name: "도구 패널 펼치기" })).toBe(handle);
      fireEvent.click(handle);
      expect(onChange).toHaveBeenLastCalledWith("full");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("같은 바로 가기가 가로 화면에서는 바깥 패널, 세로로 돌아오면 본문 안에서만 이동한다", () => {
    const { container } = render(<Fixture />);
    const panel = container.querySelector<HTMLElement>(".scene-assistant__panel");
    const content = container.querySelector<HTMLElement>(".scene-assistant__panel-scroll");
    if (!panel || !content) throw new Error("배치 패널이 없어요.");
    panel.style.overflowY = "auto";
    content.style.overflowY = "visible";
    const pose = within(bar()).getByRole("button", { name: "포즈 바로 가기" });
    const target = screen.getByRole("region", { name: "연기" });
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 40, 320, 228));
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 330, 280, 90));
    fireEvent.click(pose);
    expect(panel.scrollTop).toBe(288);
    expect(content.scrollTop).toBe(0);
    expect(document.activeElement).toBe(target);
    fireEvent.keyDown(target, { key: "Escape" });
    expect(panel.scrollTop).toBe(0);
    expect(document.activeElement).toBe(pose);
    content.style.overflowY = "auto";
    vi.spyOn(content, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 140, 320, 130));
    fireEvent.click(pose);
    expect(panel.scrollTop).toBe(0);
    expect(content.scrollTop).toBe(188);
    expect(document.activeElement).toBe(target);
    fireEvent.keyDown(target, { key: "Escape" });
    expect(document.activeElement).toBe(pose);
    expect(window.scrollY).toBe(0);
  });

  it("패널만 움직이고 같은 바로 가기를 다시 눌러도 접지 않는다", () => {
    const { container } = render(<Fixture />);
    const scroll = container.querySelector<HTMLElement>(".scene-assistant__panel-scroll");
    if (!scroll) throw new Error("편집 영역이 없어요.");
    const hands = within(bar()).getByRole("button", { name: "손 바로 가기" });
    const toggle = screen.getByRole("button", { name: "손 모양" });
    const target = document.getElementById(hands.getAttribute("aria-controls") ?? "");
    if (!target) throw new Error("손 조절 영역이 없어요.");
    vi.spyOn(target, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 300 - scroll.scrollTop, 290, 600));
    vi.spyOn(scroll, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 300, 180));
    fireEvent.click(hands);
    fireEvent.click(hands);
    expect(scroll.scrollTop).toBe(198);
    expect(window.scrollY).toBe(0);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(toggle);
    const fist = screen.getByRole("button", { name: "주먹" });
    fist.focus();
    fireEvent.keyDown(fist, { key: "Escape", isComposing: true });
    expect(document.activeElement).toBe(fist);
    fireEvent.keyDown(fist, { key: "Escape" });
    expect(document.activeElement).toBe(hands);
  });

  it("단계 전환과 양손 점유에 맞춰 이동 가능한 영역만 표시하고 정밀 편집을 유지한다", () => {
    const onDetail = vi.fn();
    const { rerender } = render(<Fixture onDetail={onDetail} />);
    expect(within(bar()).getAllByRole("button")).toHaveLength(2);
    const button = within(bar()).getByRole("button", { name: "포즈 바로 가기" });
    fireEvent.click(button);
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "연기" }));
    fireEvent.click(screen.getByRole("button", { name: "장면 템플릿" }));
    expect(onDetail).toHaveBeenCalledOnce();
    rerender(<Fixture ready={false} />);
    expect(screen.queryByRole("group")).toBeNull();
    rerender(<Fixture arrange={false} />);
    expect(screen.queryByRole("group")).toBeNull();
    rerender(<Fixture />);
    expect(within(bar()).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "손 모양" }).getAttribute("aria-expanded")).toBe("false");
  });
});
