// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AUTH_MODAL_REQUEST_EVENT } from "@/shared/lib/auth-modal-intent";
import { useI18n } from "@/shared/lib/i18n";

import { PlazaPresenceSheet } from "./PlazaPresenceSheet";
import { PLAZA_CAST_IDLE_URL } from "./avatar/plaza-cast-sprites";
import type { PlazaActor, PlazaAvatarArchetypeId, PlazaSelf, PlazaSelfInput } from "./plaza-types";

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

const EMPTY_SELF: PlazaSelf = { visible: false, roleCode: null, availability: null, tools: [], cutRateKrw: undefined };
const ACTOR: PlazaActor = { userId: "user-abcdef", displayName: null };

function Harness({
  actor = ACTOR,
  self = EMPTY_SELF,
  archetypeId,
  onChangeArchetype,
  onSubmit = vi.fn(() => Promise.resolve()),
}: {
  readonly actor?: PlazaActor;
  readonly self?: PlazaSelf;
  readonly archetypeId?: PlazaAvatarArchetypeId | null;
  readonly onChangeArchetype?: (id: PlazaAvatarArchetypeId) => void;
  readonly onSubmit?: (input: PlazaSelfInput) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        여는 단추
      </button>
      <PlazaPresenceSheet
        open={open}
        onClose={() => setOpen(false)}
        actor={actor}
        self={self}
        liveness="live"
        primaryId="presence-submit"
        initialZone="coloring-vfx"
        archetypeId={archetypeId}
        onChangeArchetype={onChangeArchetype}
        onSubmit={onSubmit}
        onLeave={vi.fn()}
      />
    </div>
  );
}

function openSheet() {
  const opener = screen.getByRole("button", { name: "여는 단추" });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe("PlazaPresenceSheet", () => {
  it("열면 dialog·aria-modal, 초점이 안으로 들어가고 Tab 이 시트 안에서 돈다. 닫으면 연 단추로 돌아간다", async () => {
    render(<Harness />);
    const opener = openSheet();
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    const focusables = [...dialog.querySelectorAll<HTMLElement>("button, input")];
    const last = focusables[focusables.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(focusables[0]);
    fireEvent.keyDown(focusables[0], { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener), { timeout: 5000 });
  });

  it("범례(모양 셋 + 낱말)와 공개 범위 두 줄이 있고, 칸 카드의 분야가 펼쳐져 있으며 document.body 포털에 2.5D 미리보기를 그린다", () => {
    render(<Harness />);
    openSheet();
    const sheet = screen.getByTestId("plaza-presence-sheet");
    expect(sheet.parentElement).toBe(document.body);
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("[data-plaza-self-preview] [data-plaza-cast-portrait]")).not.toBeNull();
    expect(dialog.querySelector("[data-plaza-preview-room='coloring-vfx']")).not.toBeNull();
    const legend = dialog.querySelector("[data-plaza-legend]");
    expect(legend?.querySelectorAll("[data-plaza-glyph]")).toHaveLength(3);
    expect(legend?.textContent).toContain("지금 가능");
    expect(legend?.textContent).toContain("일정 맞춰");
    expect(legend?.textContent).toContain("마감 중");
    expect(screen.getByText("다른 사람에게는 걷는 위치가 아니라 내 분야 칸의 자리가 보여요.")).toBeTruthy();
    expect(screen.getByText("광장을 떠나도 최대 30분 동안 보일 수 있어요.")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "채색·효과" })).toBeTruthy();
    expect(dialog.querySelectorAll("[data-plaza-primary='true']")).toHaveLength(1);
  });

  it("도구는 5개까지 — 6번째는 막고 문구를 보인다", () => {
    render(<Harness />);
    openSheet();
    const chips = [...document.querySelectorAll<HTMLButtonElement>("[data-plaza-tool]")];
    expect(chips).toHaveLength(6);
    chips.slice(0, 5).forEach((chip) => fireEvent.click(chip));
    fireEvent.click(chips[5]);
    expect(chips[5].getAttribute("aria-pressed")).toBe("false");
    expect(chips.filter((c) => c.getAttribute("aria-pressed") === "true")).toHaveLength(5);
    expect(screen.getByText("도구는 5개까지 올릴 수 있어요")).toBeTruthy();
  });

  it("검증: 직군·도구·금액(5,000원 이상)이 없으면 보내지 않고, 다 채우면 그 값을 한 번 보낸다", async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    render(<Harness onSubmit={onSubmit} />);
    openSheet();
    const submit = screen.getByRole("button", { name: "광장에 나타나기" });
    fireEvent.click(submit);
    expect(screen.getByText("직군을 골라 주세요")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.click(submit);
    expect(screen.getByText("도구를 하나 이상 골라 주세요")).toBeTruthy();
    fireEvent.click(document.querySelector("[data-plaza-tool='photoshop']") as Element);
    fireEvent.change(screen.getByLabelText("컷당 희망 금액"), { target: { value: "4000" } });
    fireEvent.click(submit);
    expect(screen.getByText("컷당 5,000원부터 올릴 수 있어요")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("컷당 희망 금액"), { target: { value: "16000" } });
    await act(async () => {
      fireEvent.click(submit);
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ roleCode: "001.004", availability: "now", tools: ["photoshop"], cutRateKrw: 16000 });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
  });

  it("− 단추는 5,000원 아래로 내려가지 않고, 실패하면 시트에 남아 실패를 말한다", async () => {
    const onSubmit = vi.fn(() => Promise.reject(new Error("server")));
    render(<Harness self={{ visible: false, roleCode: "001.003", availability: "now", tools: ["clip-studio-ex"], cutRateKrw: 6000 }} onSubmit={onSubmit} />);
    openSheet();
    const down = screen.getByRole("button", { name: "1,000원 내리기" });
    fireEvent.click(down);
    fireEvent.click(down);
    expect((screen.getByLabelText("컷당 희망 금액") as HTMLInputElement).value).toBe("5000");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "광장에 나타나기" }));
    });
    expect(await screen.findByText("광장에 올리지 못했어요", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("손님은 로그인 안내만 보고, [로그인]은 로그인 창을 부른다", () => {
    const listener = vi.fn();
    globalThis.addEventListener(AUTH_MODAL_REQUEST_EVENT, listener);
    render(<Harness actor={{ userId: null, displayName: null }} />);
    openSheet();
    expect(screen.getByText("로그인하면 광장에 나타날 수 있어요")).toBeTruthy();
    expect(document.querySelectorAll("[data-plaza-tool]")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    expect(listener).toHaveBeenCalledTimes(1);
    globalThis.removeEventListener(AUTH_MODAL_REQUEST_EVENT, listener);
  });

  it("영어 모드에는 사용자 콘텐츠 밖 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    render(<Harness onChangeArchetype={vi.fn()} />);
    openSheet();
    const clone = screen.getByRole("dialog").cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-user-content]").forEach((n) => n.remove());
    expect(/[가-힣]/.test(clone.textContent ?? "")).toBe(false);
    const labels = [...screen.getByRole("dialog").querySelectorAll("[aria-label]")].map((n) => n.getAttribute("aria-label") ?? "");
    expect(labels.some((l) => /[가-힣]/.test(l))).toBe(false);
  });

  it("캐릭터 선택 버튼은 32px 캐스트 스프라이트 썸네일을 쓰고, 직접 누르기 전까지 직군 전환에 따라 기본 캐릭터가 자동 매핑된다", () => {
    const onChangeArchetype = vi.fn();
    render(<Harness archetypeId="line-artist" onChangeArchetype={onChangeArchetype} />);
    openSheet();
    const dialog = screen.getByRole("dialog");

    // 8종 버튼 모두 PlazaAvatarFigure 대신 size-8 캐스트 스프라이트 썸네일을 렌더링한다.
    const sprites = [...dialog.querySelectorAll<HTMLElement>("[data-plaza-presence-sprite]")];
    expect(sprites).toHaveLength(8);
    expect(dialog.querySelector("[data-plaza-avatar-figure]")).toBeNull();
    for (const sprite of sprites) {
      const id = sprite.getAttribute("data-plaza-presence-sprite") as PlazaAvatarArchetypeId;
      expect(sprite.className).toContain("size-8");
      expect(sprite.className).toContain("[forced-colors:hidden]");
      expect(sprite.style.backgroundImage).toContain(PLAZA_CAST_IDLE_URL[id]);
    }

    // 직군을 채색·효과 계열(initialZone)에서 고르면 직접 잠그기 전이므로 colorist로 자동 매핑된다.
    fireEvent.click(screen.getAllByRole("radio")[0]);
    expect(dialog.querySelector("[data-plaza-self-preview] [data-plaza-cast-portrait]")?.getAttribute("data-plaza-cast-portrait")).toBe("colorist");

    // 직접 치즈냥 동반자를 누르면 customArchetype이 잠겨 이후 직군을 바꿔도 유지된다.
    const catBtn = dialog.querySelector<HTMLButtonElement>("[data-plaza-presence-archetype='cat-mascot']");
    expect(catBtn).not.toBeNull();
    fireEvent.click(catBtn!);
    expect(catBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(dialog.querySelector("[data-plaza-self-preview] [data-plaza-cast-portrait]")?.getAttribute("data-plaza-cast-portrait")).toBe("cat-mascot");

    fireEvent.click(screen.getAllByRole("radio")[1]);
    expect(dialog.querySelector("[data-plaza-self-preview] [data-plaza-cast-portrait]")?.getAttribute("data-plaza-cast-portrait")).toBe("cat-mascot");
  });
});
