// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlazaClassBoardSheet } from "./PlazaClassBoardSheet";
import { PlazaTalkComposer } from "./PlazaTalkComposer";
import { PlazaFloorEngine } from "./floor/PlazaFloorEngine";
import { PlazaFloorStage } from "./floor/PlazaFloorStage";
import { PlazaZoneCard } from "./floor/PlazaProximityCard";
import { fakePlazaData } from "./plaza-shell.test-fixtures";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";

vi.mock("@/platform/studio-ecosystem-client", () => ({
  studioEcosystemClient: { listAcademyClassrooms: async () => ({ items: [] }) },
}));
vi.mock("@/shared/lib/auth-modal-intent", () => ({ requestAuthModalOpen: vi.fn() }));
vi.mock("./plaza-copy", () => ({
  usePlazaCopy: () => ({
    isKo: false,
    pc: (key: string) => key,
    zoneLabel: (zone: string) => zone,
  }),
}));

beforeEach(resetPlazaStore);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("구인 광장 입력", () => {
  it("바닥 키보드와 포인터 이동을 각각 받는다", () => {
    const setKey = vi.spyOn(PlazaFloorEngine.prototype, "setKey");
    const walk = vi.spyOn(PlazaFloorEngine.prototype, "walkToStagePoint");
    const { self } = fakePlazaData();
    render(
      <PlazaFloorStage
        people={[]}
        posts={[]}
        self={self}
        liveness="down"
        selectedPostId={null}
        selectedSlotId={null}
        matchIds={new Set()}
        primaryId={null}
        fitFor={() => undefined}
        inviteGate={() => ({ ok: false, reason: "no-slot" })}
        onTalk={vi.fn()}
        onAssign={vi.fn()}
        onSelectPost={vi.fn()}
        onFilterPeopleByZone={vi.fn()}
        onNearbyChange={vi.fn()}
        exampleMode={false}
        startZone={null}
        onComposeInZone={vi.fn()}
        onPresenceInZone={vi.fn()}
        onExampleOn={vi.fn()}
        streamEvents={[]}
      />,
    );
    const controls = screen.getByRole("button", { name: "stage.aria" });
    controls.focus();
    fireEvent.keyDown(controls, { key: "ArrowRight" });
    fireEvent.keyUp(controls, { key: "ArrowRight" });
    expect(setKey).toHaveBeenCalledWith("right", true);
    expect(setKey).toHaveBeenCalledWith("right", false);

    const floor = screen.getByTestId("plaza-spatial-floor-canvas");
    for (const type of ["pointerdown", "pointerup"]) {
      const event = new MouseEvent(type, { bubbles: true, clientX: 30, clientY: 45 });
      Object.defineProperties(event, {
        isPrimary: { value: true },
        pointerId: { value: 1 },
        pointerType: { value: "mouse" },
      });
      fireEvent(floor, event);
    }
    expect(walk).toHaveBeenCalledWith(30, 45);
  });

  it("수업 보드에서 Escape로 닫고 요청 버튼으로 초점을 돌린다", async () => {
    function Example() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Open board</button>
          <PlazaClassBoardSheet open={open} onClose={() => setOpen(false)} actor={{ userId: null, displayName: null }} />
        </>
      );
    }
    render(<Example />);
    const opener = screen.getByRole("button", { name: "Open board" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText("No boards yet");
    const close = within(dialog).getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(within(dialog).getByRole("spinbutton"));
    fireEvent.keyDown(document.activeElement ?? close, { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog")).toBe(dialog);
    fireEvent.keyDown(document.activeElement ?? close, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("근접 카드의 버튼에서 Escape로 카드를 닫는다", () => {
    const close = vi.fn();
    render(
      <PlazaZoneCard
        variant="band" x={0} y={0} animate={false} zone="character-art" peopleCount={0}
        onCompose={vi.fn()} onPresence={vi.fn()} onSeePeople={vi.fn()} onClose={close}
      />,
    );
    const button = screen.getByRole("button", { name: "zone.compose" });
    fireEvent.keyDown(button, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });

  it("새 초안을 한 번 받아 입력에 초점을 두고 작성 중인 문장을 보존한다", () => {
    const send = vi.fn();
    render(
      <StrictMode>
        <PlazaTalkComposer scope="all" actor={{ userId: "artist", displayName: "Artist" }} liveness="live" primaryId={null} onSend={send} />
      </StrictMode>,
    );
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "tab.talk" });
    const draft = (text: string) => act(() => usePlazaStore.getState().setTalkDraft({ text, targetId: null, targetProvenance: null }));
    draft("First draft");
    expect(input.value).toBe("First draft");
    expect(document.activeElement).toBe(input);
    expect(usePlazaStore.getState().talkDraft).toBeNull();
    expect(send).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "Editing this" } });
    draft("Second draft");
    expect(input.value).toBe("Editing this");
    fireEvent.click(screen.getByRole("button", { name: "talk.draftInsert" }));
    expect(input.value).toBe("Second draft");
    expect(send).not.toHaveBeenCalled();
  });
});
