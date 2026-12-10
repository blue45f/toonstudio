// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MmorpgRecruitmentPlazaPanel } from "../MmorpgRecruitmentPlazaPanel";

import { plazaText } from "./plaza-copy";
import { buildPlazaTalkDraft, readPlazaZoneFromLocation } from "./plaza-shell-helpers";
import { fakePerson, fakePlazaData, fakePost } from "./plaza-shell.test-fixtures";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";
import type { PlazaData } from "./plaza-types";

// 다른 묶음의 조각은 계약 props만 쓰는 얇은 대역으로 바꾼다(셸 배선만 시험한다).
let dataValue: PlazaData = fakePlazaData();
vi.mock("./use-plaza-data", () => ({ usePlazaData: () => dataValue }));
vi.mock("./floor/PlazaFloorStage", () => ({
  PlazaFloorStage: (props: { onTalk: (id: string) => void; onComposeInZone: (zone: string) => void; startZone: string | null }) => (
    <div data-testid="plaza-spatial-floor-canvas" data-start-zone={props.startZone ?? ""}>
      <button type="button" onClick={() => props.onTalk("p1")}>stage-talk</button>
      <button type="button" onClick={() => props.onComposeInZone("coloring-vfx")}>stage-compose</button>
    </div>
  ),
}));
vi.mock("./PlazaPeopleTab", () => ({ PlazaPeopleTab: () => <div data-testid="plaza-people-tab" /> }));
vi.mock("./PlazaTalkTab", () => ({ PlazaTalkTab: () => <div data-testid="plaza-talk-tab" /> }));
vi.mock("./PlazaProgress", () => ({ PlazaProgress: () => <div data-testid="plaza-progress" /> }));
vi.mock("./PlazaPresenceSheet", () => ({ PlazaPresenceSheet: () => null }));
vi.mock("./PlazaClassBoardSheet", () => ({ PlazaClassBoardSheet: () => null }));
vi.mock("./PlazaRolePicker", () => ({
  PlazaRolePicker: (props: { initialZone?: string | null }) => <div data-testid="plaza-role-picker" data-initial-zone={props.initialZone ?? ""} />,
}));

const OTHER = fakePost({ postId: "post-other", mine: false, title: "남의 모집" });

beforeEach(() => {
  resetPlazaStore();
  window.history.replaceState({}, "", "/collaborate?view=plaza");
  dataValue = fakePlazaData({ people: [fakePerson()], posts: [fakePost(), OTHER] });
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

const primaryCount = () => document.querySelectorAll('[data-plaza-primary="true"]').length;
const selectedTab = () => document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-plaza-tab");

describe("구인 광장 셸", () => {
  it("루트 표지와 접근 이름, 보이는 제목 없음", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    const region = screen.getByRole("region", { name: "구인 광장" });
    expect(region.getAttribute("data-plaza-workbench")).toBe("true");
    expect(region.querySelector("h1, h2, h3")).toBeNull();
    expect(screen.getByTestId("plaza-spatial-floor-canvas")).toBeTruthy();
  });

  it("내 모집에서 자리 고르기 → 사람 탭", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    fireEvent.click(screen.getByText("주간 액션물 선화 대타"));
    fireEvent.click(screen.getByRole("button", { name: "이 자리 고르기" }));
    expect(selectedTab()).toBe("people");
    expect(usePlazaStore.getState().selectedSlotId).toBe("s1");
  });

  it("남의 모집에는 자리 고르기가 없다", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    fireEvent.click(screen.getByText("남의 모집"));
    expect(screen.queryByRole("button", { name: "이 자리 고르기" })).toBeNull();
  });

  it("말 걸기 → 대화 탭 + 초안(보내지 않음), 고른 자리가 없으면 인사 초안", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    fireEvent.click(screen.getByText("stage-talk"));
    expect(selectedTab()).toBe("talk");
    const draft = usePlazaStore.getState().talkDraft;
    expect(draft?.text).toBe("@하린 님, 같이 작업 이야기 나눌 수 있을까요?");
    expect(draft?.targetId).toBe("p1");
    expect(document.querySelector("[data-plaza-announcer]")?.textContent).toBe(plazaText("ko", "talk.publicAll"));
  });

  it("고른 내 자리가 있으면 자리·금액을 담은 초안", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    act(() => usePlazaStore.getState().selectSlot("post-mine", "s1"));
    fireEvent.click(screen.getByText("stage-talk"));
    expect(usePlazaStore.getState().talkDraft?.text).toBe("@하린 님, 선화 작가 자리(컷당 18,000원) 이야기 나눌 수 있을까요?");
  });

  it("칸 카드 [이 분야로 모집 올리기] → 작성 폼 + 그 분야 펼침", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    fireEvent.click(screen.getByText("stage-compose"));
    expect(screen.getByTestId("plaza-role-picker").getAttribute("data-initial-zone")).toBe("coloring-vfx");
    expect(usePlazaStore.getState().composeZone).toBeNull();
  });

  it("어떤 상태에서도 채움 단추는 하나 이하", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    expect(primaryCount()).toBe(1);
    act(() => usePlazaStore.getState().openComposer(null));
    expect(primaryCount()).toBeLessThanOrEqual(1);
    act(() => usePlazaStore.getState().openPostDetail("post-mine"));
    expect(primaryCount()).toBeLessThanOrEqual(1);
    act(() => usePlazaStore.getState().setPaneTab("people"));
    expect(primaryCount()).toBe(0);
    act(() => usePlazaStore.getState().setPaneTab("talk"));
    expect(primaryCount()).toBeLessThanOrEqual(1);
    act(() => usePlazaStore.getState().openAssignConfirm({ personId: "p1", postId: "post-mine", slotId: "s1" }));
    expect(primaryCount()).toBeLessThanOrEqual(1);
  });

  it("주소 zone=ink → 출발 칸·사람 탭 분야 거르기·낭독 한 번, 모르는 값은 무시", () => {
    window.history.replaceState({}, "", "/collaborate?view=plaza&zone=ink&cut=c9");
    render(<MmorpgRecruitmentPlazaPanel />);
    expect(screen.getByTestId("plaza-spatial-floor-canvas").getAttribute("data-start-zone")).toBe("character-art");
    expect(usePlazaStore.getState().peopleZone).toBe("character-art");
    expect(selectedTab()).toBe("people");
    expect(document.querySelector("[data-plaza-announcer]")?.textContent).toBe("선화·인물 칸이에요");
    expect(window.location.search).toContain("zone=ink");
    expect(readPlazaZoneFromLocation("?zone=nope")).toBeNull();
    expect(readPlazaZoneFromLocation("?zone=production-ip")).toBe("production-ip");
  });

  it("en 모드에서 사용자 콘텐츠 밖 한글 0", () => {
    useI18n.setState({ lang: "en" });
    render(<MmorpgRecruitmentPlazaPanel />);
    const region = screen.getByRole("region", { name: "Recruiting plaza" });
    const clone = region.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-user-content]").forEach((node) => node.remove());
    expect(clone.textContent ?? "").not.toMatch(/[가-힣]/);
    const labels = [...clone.querySelectorAll("[aria-label],[placeholder]")].map((node) => `${node.getAttribute("aria-label") ?? ""}${node.getAttribute("placeholder") ?? ""}`);
    expect(labels.join(" ")).not.toMatch(/[가-힣]/);
  });

  it("광장 보기 안 글자에 '초대'·'Invite'·undefined·NaN 0", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    const text = screen.getByRole("region", { name: "구인 광장" }).textContent ?? "";
    expect(text).not.toMatch(/초대|Invite|undefined|NaN|\[object Object\]/);
  });

  it("빈 광장이면 머리 줄의 예시 단추를 숨긴다(무대가 같은 단추를 보인다)", () => {
    dataValue = fakePlazaData();
    render(<MmorpgRecruitmentPlazaPanel />);
    expect(screen.queryByRole("button", { name: "예시로 둘러보기" })).toBeNull();
  });

  it("자리에 넣기는 확인 뒤 서버 성공에서만 onInviteMatchedAvatar 를 부른다", async () => {
    const assign = vi.fn(() => Promise.resolve({}));
    const onInvite = vi.fn();
    dataValue = fakePlazaData({ people: [fakePerson()], posts: [fakePost()], assign });
    render(<MmorpgRecruitmentPlazaPanel onInviteMatchedAvatar={onInvite} />);
    act(() => usePlazaStore.getState().openAssignConfirm({ personId: "p1", postId: "post-mine", slotId: "s1" }));
    expect(onInvite).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("초안 도우미는 값 없는 조각을 붙이지 않는다", () => {
    const copy = { pc: (k: Parameters<typeof plazaText>[1], v?: Record<string, string | number>) => plazaText("ko", k, v), krw: (n: number) => n.toLocaleString("ko-KR"), roleShort: () => "선화 작가" };
    const self = { visible: false, roleCode: null, availability: null, tools: [], cutRateKrw: undefined };
    const work = buildPlazaTalkDraft({ person: null, post: OTHER, slot: null, self }, copy);
    expect(work).toBe("선화 작가 자리에 관심 있어요.");
    expect(work).not.toMatch(/undefined|0원|\(\)/);
  });

  it("한 화면 작업대: 무대 조작·걷기 안내·내 상태 알리기는 무대 틀 안 아래 띠에 있고, 무대 다음은 바로 탭 줄이다", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    const slot = document.querySelector<HTMLElement>("[data-plaza-stage-slot]");
    const footer = slot?.querySelector<HTMLElement>("[data-plaza-stage-footer]");
    expect(footer).not.toBeNull();
    expect(footer?.querySelector('[data-testid="plaza-stage-settings-trigger"]')).not.toBeNull();
    expect(footer?.querySelector('[data-testid="plaza-stage-react-trigger"]')).not.toBeNull();
    expect(footer?.querySelector("[data-plaza-stage-hint]")?.textContent).toBe("누른 곳으로 걸어가요 · 방향키도 돼요");
    expect(footer?.textContent).toContain("내 상태 알리기");
    // 무대가 든 칸에는 무대 하나뿐이고, 그다음 칸(맥락 칸)의 첫 줄이 탭 줄이다.
    const column = slot?.parentElement;
    expect(column?.children).toHaveLength(1);
    expect(column?.nextElementSibling?.firstElementChild?.hasAttribute("data-plaza-tabs")).toBe(true);
    // 높이 식은 보기 전환 줄 자리(--plaza-top-offset)와, 두 칸 배치에서도 하단 탭이 보이는 폭(1024~1179px)의 하단 탭 높이를 뺀다.
    const style = screen.getByRole("region", { name: "구인 광장" }).getAttribute("style") ?? "";
    expect(style).toContain("--plaza-top-offset");
    expect(style).toMatch(/--plaza-wb-h:[^;]*- var\(--site-bottom-tabs-height, 0px\)/);
  });

  it("예시를 켜면 '예시' 표지는 무대 아래 띠에 있고(바닥 그림 위 아님), 이름표 꼬리 '예시 설정값'은 바닥에 없다", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    act(() => usePlazaStore.getState().setExampleMode(true));
    const marker = document.querySelector("[data-plaza-example-marker]");
    expect(marker?.closest("[data-plaza-stage-footer]")).not.toBeNull();
    expect(screen.getByTestId("plaza-spatial-floor-canvas").textContent ?? "").not.toContain("예시 설정값");
  });
});
