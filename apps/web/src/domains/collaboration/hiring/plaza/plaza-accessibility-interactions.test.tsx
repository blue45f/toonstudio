// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AcademyClassroomView } from "@/platform/studio-ecosystem-client";
import { useI18n } from "@/shared/lib/i18n";

import { THREE_CUT_TRIAL_CHECKLIST } from "../plaza-global-sourcing-bridge";

import { PlazaClassBoardSheet } from "./PlazaClassBoardSheet";
import { PlazaStatusLine } from "./PlazaStatusLine";
import type { PlazaLiveStageState } from "./avatar/use-plaza-live-stage";
import { PlazaFloorEngine } from "./floor/PlazaFloorEngine";
import { PlazaFloorStage } from "./floor/PlazaFloorStage";
import { PlazaPersonCard, PlazaZoneCard } from "./floor/PlazaProximityCard";
import type { PersonCardProps } from "./floor/PlazaProximityCard";
import { plazaText } from "./plaza-copy";
import { EMPTY_PROGRESS } from "./plaza-progress-store";
import type { PlazaProgressApi, PlazaProgressRecord } from "./plaza-progress-store";
import { fakePerson, fakePlazaData, fakePost } from "./plaza-shell.test-fixtures";
import { PlazaStepTrial } from "./steps/PlazaStepTrial";

const { listClassrooms, createClassroom } = vi.hoisted(() => ({
  listClassrooms: vi.fn(),
  createClassroom: vi.fn(),
}));

vi.mock("@/platform/studio-ecosystem-client", () => ({
  studioEcosystemClient: {
    listAcademyClassrooms: listClassrooms,
    createAcademyClassroom: createClassroom,
  },
}));

const ROOM: AcademyClassroomView = {
  classroomId: "class-real",
  institutionName: "만화창작과",
  courseTitle: "창작 실습",
  instructorName: "나작가",
  cohortSize: 12,
  inviteCode: "CLASS-123",
  feeKrw: 0,
  targetWidthPx: 800,
  targetDpi: 300,
  submissions: [],
};

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  listClassrooms.mockReset().mockResolvedValue({ items: [] });
  createClassroom.mockReset().mockResolvedValue(ROOM);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function ClassBoardHarness({ menu = false }: { readonly menu?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {menu ? (
        <PlazaStatusLine liveness="polling" peopleCount={0} postsCount={0} asOfMs={null} onReload={() => undefined} showExampleButton={false} onExampleOn={() => undefined} onOpenClass={() => setOpen(true)} />
      ) : <button type="button" onClick={() => setOpen(true)}>수업 보드 열기</button>}
      <PlazaClassBoardSheet open={open} onClose={() => setOpen(false)} actor={{ userId: "me", displayName: "나작가" }} />
    </>
  );
}

async function openClassBoard() {
  const opener = screen.getByRole("button", { name: "수업 보드 열기" });
  opener.focus();
  await act(async () => {
    fireEvent.click(opener);
  });
  return opener;
}

function fillClassBoard() {
  fireEvent.change(screen.getByLabelText("학원·학과"), { target: { value: ROOM.institutionName } });
  fireEvent.change(screen.getByLabelText("수업 이름"), { target: { value: ROOM.courseTitle } });
  fireEvent.change(screen.getByLabelText("수강 인원"), { target: { value: String(ROOM.cohortSize) } });
}

function personCardProps(): PersonCardProps {
  return {
    variant: "float",
    x: 20,
    y: 30,
    animate: false,
    person: fakePerson(),
    fit: undefined,
    axes: [],
    gate: { ok: true },
    confirmOpen: false,
    primaryId: null,
    onTalk: vi.fn(),
    onAssignIntent: vi.fn(),
    onConfirm: vi.fn(() => Promise.resolve()),
    onCancelConfirm: vi.fn(),
    onClose: vi.fn(),
  };
}

function TrialHarness({ complete, keepOpen }: Pick<PlazaProgressApi, "complete" | "keepOpen">) {
  const [record, setRecord] = useState<PlazaProgressRecord>(EMPTY_PROGRESS);
  const post = fakePost();
  const slot = post.slots[0];
  if (!slot) throw new Error("시안 검사에 필요한 자리 fixture가 없습니다.");
  const progress: PlazaProgressApi = {
    record,
    update: (patch) => setRecord((previous) => ({ ...previous, ...patch })),
    complete,
    keepOpen,
    reopen: vi.fn(),
  };
  return <PlazaStepTrial post={post} slot={slot} assignee={undefined} actor={{ userId: "me", displayName: "나작가" }} primaryId="step-3" progress={progress} />;
}

describe("광장 수업 보드 키보드·배경 조작", () => {
  it.each(["Escape", "배경"] as const)("메뉴에서 연 보드의 %s 닫기가 더 보기 단추로 초점을 돌린다", async (dismiss) => {
    render(<ClassBoardHarness menu />);
    const more = screen.getByRole("button", { name: "더 보기" });
    more.focus();
    fireEvent.click(more);
    const menuItem = screen.getByRole("menuitem", { name: "수업용 합평 보드" });
    menuItem.focus();
    await act(async () => { fireEvent.click(menuItem); });
    expect(screen.queryByRole("menu")).toBeNull();
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "닫기" });
    expect(document.activeElement).toBe(close);
    if (dismiss === "Escape") {
      fireEvent.keyDown(close, { key: "Escape" });
    } else {
      const backdrop = screen.getAllByRole("button", { name: "닫기" }).find((button) => !dialog.contains(button));
      if (!backdrop) throw new Error("수업 보드 배경 닫기 단추가 없습니다.");
      fireEvent.click(backdrop);
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it("Tab 경계를 양방향으로 유지하고 입력의 Escape로 닫은 뒤 연 단추에 초점을 돌려준다", async () => {
    render(<ClassBoardHarness />);
    const opener = await openClassBoard();
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const close = within(dialog).getByRole("button", { name: "닫기" });
    expect(document.activeElement).toBe(close);

    fillClassBoard();
    const submit = within(dialog).getByRole("button", { name: "보드 만들기" });
    submit.focus();
    fireEvent.keyDown(submit, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(submit);

    fireEvent.keyDown(screen.getByLabelText("수업 이름"), { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog")).toBe(dialog);
    fireEvent.keyDown(screen.getByLabelText("수업 이름"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("시트 내부 클릭과 만들기는 시트를 유지하고 배경 단추로 닫으면 초점을 복귀한다", async () => {
    render(<ClassBoardHarness />);
    const opener = await openClassBoard();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("heading"));
    fillClassBoard();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "보드 만들기" }));
    });
    expect(createClassroom).toHaveBeenCalledWith({
      institutionName: ROOM.institutionName,
      courseTitle: ROOM.courseTitle,
      instructorName: ROOM.instructorName,
      cohortSize: ROOM.cohortSize,
    });
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(screen.getByRole("status").textContent).toContain(ROOM.inviteCode);

    const backdrop = screen.getAllByRole("button", { name: "닫기" }).find((button) => !dialog.contains(button));
    if (!backdrop) throw new Error("수업 보드 배경 닫기 단추가 없습니다.");
    expect(backdrop.tabIndex).toBe(-1);
    fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("목록 실패 후 재시도 단추에서도 Tab 경계와 Escape가 작동한다", async () => {
    listClassrooms.mockRejectedValueOnce(new Error("offline"));
    render(<ClassBoardHarness />);
    const opener = await openClassBoard();
    const dialog = screen.getByRole("dialog");
    const retry = within(dialog).getByRole("button", { name: "다시 시도" });
    const close = within(dialog).getByRole("button", { name: "닫기" });
    retry.focus();
    fireEvent.keyDown(retry, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(retry, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe("광장 비모달 카드 조작", () => {
  it("카드는 초점을 가져가지 않고 사람 단추의 Escape를 상위 광장에 전파하지 않는다", () => {
    const props = personCardProps();
    const { rerender } = render(<button type="button">광장 바깥</button>);
    const outside = screen.getByRole("button", { name: "광장 바깥" });
    outside.focus();
    rerender(<><button type="button">광장 바깥</button><PlazaPersonCard {...props} /></>);
    expect(document.activeElement).toBe(outside);
    const card = screen.getByRole("group", { name: props.person.name });
    fireEvent.click(within(card).getByRole("button", { name: "말 걸기" }));
    expect(props.onTalk).toHaveBeenCalledOnce();

    const bubbled = vi.fn();
    document.addEventListener("keydown", bubbled);
    try {
      const cardButtons = within(card).getAllByRole("button");
      for (const button of cardButtons) fireEvent.keyDown(button, { key: "Escape" });
      expect(props.onClose).toHaveBeenCalledTimes(cardButtons.length);
      expect(props.onCancelConfirm).not.toHaveBeenCalled();
      expect(bubbled).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", bubbled);
    }
  });

  it.each(["float", "band"] as const)("%s 사람 카드에서 확인 중 Escape는 확인만 취소하고 확인을 닫으면 자리에 넣기 단추로 초점을 돌린다", (variant) => {
    const props = { ...personCardProps(), variant };
    const { rerender } = render(<PlazaPersonCard {...props} confirmOpen />);
    const cancel = screen.getByRole("button", { name: "취소" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Escape", isComposing: true });
    expect(props.onCancelConfirm).not.toHaveBeenCalled();
    const confirmButtons = screen.getAllByRole("button");
    for (const button of confirmButtons) fireEvent.keyDown(button, { key: "Escape" });
    expect(props.onCancelConfirm).toHaveBeenCalledTimes(confirmButtons.length);
    expect(props.onClose).not.toHaveBeenCalled();

    rerender(<PlazaPersonCard {...props} />);
    const assign = screen.getByRole("button", { name: "자리에 넣기" });
    expect(document.activeElement).toBe(assign);
    fireEvent.click(assign);
    expect(props.onAssignIntent).toHaveBeenCalledOnce();
  });

  it.each(["float", "band"] as const)("%s 사람 카드에서 서버가 준 오류 사유를 보이고 다시 시도 단추로 같은 확인 동작을 재실행한다", async (variant) => {
    const onConfirm = vi.fn().mockRejectedValueOnce({ code: "offline" }).mockResolvedValueOnce(undefined);
    render(<PlazaPersonCard {...personCardProps()} variant={variant} confirmOpen onConfirm={onConfirm} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "넣기" }));
    });
    expect(screen.getByRole("alert").textContent).toContain("오프라인이에요");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it.each([0, 1])("사람 수 %i인 칸 카드의 모든 단추는 Escape로 닫을 수 있다", (peopleCount) => {
    const onClose = vi.fn();
    const onCompose = vi.fn();
    const onPresence = vi.fn();
    const onSeePeople = vi.fn();
    render(<PlazaZoneCard variant="band" x={0} y={0} animate={false} zone="character-art" peopleCount={peopleCount} onClose={onClose} onCompose={onCompose} onPresence={onPresence} onSeePeople={onSeePeople} />);
    const buttons = screen.getAllByRole("button");
    const actionButtons = buttons.filter((button) => button.getAttribute("data-testid") !== "plaza-proximity-card-close");
    for (const button of actionButtons) fireEvent.click(button);
    for (const button of buttons) fireEvent.keyDown(button, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(buttons.length);
    const closeButton = screen.getByTestId("plaza-proximity-card-close");
    fireEvent.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(buttons.length + 1);
    expect(onCompose).toHaveBeenCalledOnce();
    expect(peopleCount === 0 ? onPresence : onSeePeople).toHaveBeenCalledOnce();
  });
});

describe("시안 체크리스트의 연결된 라벨", () => {
  it.each(["ko", "en"] as const)("%s 라벨 전체를 눌러 선택하고 해제하며, 네 항목을 채워야 통과를 남긴다", (lang) => {
    useI18n.setState({ lang });
    const complete = vi.fn();
    const keepOpen = vi.fn();
    render(<TrialHarness complete={complete} keepOpen={keepOpen} />);
    fireEvent.click(screen.getByRole("button", { name: lang === "ko" ? "보류로 남기기" : "Record as on hold" }));
    expect(keepOpen).toHaveBeenCalledWith(3);

    for (const item of THREE_CUT_TRIAL_CHECKLIST) {
      const title = lang === "ko" ? item.labelKo : item.labelEn;
      const detail = lang === "ko" ? item.detailKo : item.detailEn;
      const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: title });
      const descriptionId = checkbox.getAttribute("aria-describedby");
      expect(descriptionId).toBeTruthy();
      expect(document.getElementById(descriptionId ?? "")?.textContent).toBe(detail);
      const label = checkbox.closest("label");
      if (!label) throw new Error("시안 체크박스와 연결된 라벨이 없습니다.");
      expect(label.htmlFor).toBe(checkbox.id);
      fireEvent.click(label);
      expect(checkbox.checked).toBe(true);
    }
    expect(screen.getByTestId("plaza-trial-readiness-verdict").getAttribute("data-verdict")).toBe("pass");
    fireEvent.click(screen.getByRole("button", { name: lang === "ko" ? "통과로 남기기" : "Record as passed" }));
    expect(complete).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    expect(screen.getByTestId("plaza-trial-readiness-verdict").getAttribute("data-verdict")).toBe("hold");
  });
});

describe("광장 바닥 내부 토큰·간판·명소 초점에서도 키보드 보행·구역·감정 표현이 끊기지 않는다", () => {
  it("tabIndex=-1 바닥 요소에서는 WASD·방향키·1~6·Shift+1~6을 전달하고, 카드·미니맵·팁 카드에서는 가로채지 않는다", () => {
    const setKey = vi.spyOn(PlazaFloorEngine.prototype, "setKey");
    const walkToZone = vi.spyOn(PlazaFloorEngine.prototype, "walkToZone");
    const triggerEmote = vi.fn();
    const liveStage = {
      visualMode: "studio",
      themeId: "creator-plaza",
      lightingId: "daylight",
      archetypeId: "line-artist",
      explicitArchetypeId: null,
      headline: "",
      soundEnabled: false,
      fountainBuffSecLeft: 0,
      stageToast: null,
      latestTicker: null,
      fortuneOpen: false,
      fortuneIndex: 0,
      peers: [],
      speechBySpeaker: new Map(),
      emotesBySpeaker: new Map(),
      setVisualMode: vi.fn(),
      setThemeId: vi.fn(),
      setLightingId: vi.fn(),
      setArchetypeId: vi.fn(),
      setHeadline: vi.fn(),
      toggleSound: vi.fn(),
      triggerEmote,
      draftShout: vi.fn(),
      sendQuickBubble: vi.fn(),
      interactLandmark: vi.fn(),
      dismissTicker: vi.fn(),
      redrawFortune: vi.fn(),
      closeFortune: vi.fn(),
      shareFortuneToChat: vi.fn(),
      retryAppearance: vi.fn(),
      broadcastSelfMove: vi.fn(),
    } as PlazaLiveStageState;

    const { container } = render(
      <PlazaFloorStage
        people={[fakePerson()]}
        posts={[fakePost()]}
        self={fakePlazaData().self}
        liveness="live"
        selectedPostId={null}
        selectedSlotId={null}
        matchIds={new Set()}
        primaryId={null}
        fitFor={() => undefined}
        inviteGate={() => ({ ok: false, reason: "no-slot" })}
        onTalk={vi.fn()}
        onAssign={vi.fn(() => Promise.resolve())}
        onSelectPost={vi.fn()}
        onFilterPeopleByZone={vi.fn()}
        onNearbyChange={vi.fn()}
        exampleMode={false}
        startZone={null}
        onComposeInZone={vi.fn()}
        onPresenceInZone={vi.fn()}
        onExampleOn={vi.fn()}
        streamEvents={[]}
        liveStage={liveStage}
        engineOptions={{ raf: () => 1, cancelRaf: () => undefined, now: () => 0, initialSize: { w: 840, h: 520 } }}
      />,
    );

    const sign = container.querySelector<HTMLButtonElement>("[data-plaza-zone-sign='character-art']");
    const personToken = container.querySelector<HTMLButtonElement>("[data-plaza-token='person']");
    const landmark = container.querySelector<HTMLButtonElement>("[data-plaza-landmark='inspiration-fountain']");
    expect(sign?.tabIndex).toBe(-1);
    expect(personToken?.tabIndex).toBe(-1);
    expect(landmark?.tabIndex).toBe(-1);

    // 구역 간판에 초점이 있을 때 WASD/방향키·구역 점프·감정 표현이 모두 동작한다.
    sign?.focus();
    fireEvent.keyDown(sign!, { key: "w", code: "KeyW" });
    expect(setKey).toHaveBeenCalledWith("up", true);
    fireEvent.keyUp(sign!, { key: "w", code: "KeyW" });
    expect(setKey).toHaveBeenCalledWith("up", false);
    fireEvent.keyDown(sign!, { key: "3", code: "Digit3" });
    expect(walkToZone).toHaveBeenCalledWith("coloring-vfx");
    fireEvent.keyDown(sign!, { key: "!", code: "Digit1", shiftKey: true });
    expect(triggerEmote).toHaveBeenCalledWith("sparkle-focus");

    // 사람 토큰을 눌러 근접 카드가 열렸을 때 카드 내부 버튼에서는 이동 키를 가로채지 않는다.
    fireEvent.click(personToken!);
    const card = container.querySelector<HTMLElement>("[data-plaza-card]");
    expect(card).not.toBeNull();
    const cardClose = within(card!).getByTestId("plaza-proximity-card-close");
    setKey.mockClear();
    walkToZone.mockClear();
    triggerEmote.mockClear();
    cardClose.focus();
    fireEvent.keyDown(cardClose, { key: "ArrowRight", code: "ArrowRight" });
    fireEvent.keyDown(cardClose, { key: "2", code: "Digit2" });
    fireEvent.keyDown(cardClose, { key: "@", code: "Digit2", shiftKey: true });
    expect(setKey).not.toHaveBeenCalled();
    expect(walkToZone).not.toHaveBeenCalled();
    expect(triggerEmote).not.toHaveBeenCalled();

    // 카드를 ×로 닫으면 바닥 키보드 조작 버튼으로 초점이 돌아온다.
    const floorKeyboard = screen.getByRole("button", { name: plazaText("ko", "stage.aria") });
    fireEvent.click(cardClose);
    expect(document.activeElement).toBe(floorKeyboard);

    // 명소 버튼에서도 방향키가 동작하고, 미니맵 버튼에서는 가로채지 않는다.
    landmark?.focus();
    fireEvent.keyDown(landmark!, { key: "ArrowLeft", code: "ArrowLeft" });
    expect(setKey).toHaveBeenCalledWith("left", true);
    setKey.mockClear();
    const minimapBtn = screen.getByTestId("plaza-minimap-toggle");
    minimapBtn.focus();
    fireEvent.keyDown(minimapBtn, { key: "ArrowLeft", code: "ArrowLeft" });
    expect(setKey).not.toHaveBeenCalled();

    vi.restoreAllMocks();
  });
});
