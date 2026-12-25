// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaPeopleTab } from "./PlazaPeopleTab";
import type { PlazaPeopleTabProps } from "./PlazaPeopleTab";
import { evaluatePlazaFit, plazaAssignGate, visibleAxes } from "./plaza-fit";
import { makePerson, makePost, makeSlot } from "./plaza-people.test-fixture";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";

beforeEach(() => {
  resetPlazaStore();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

const POST = makePost();
const SLOT = makeSlot();
const HANA = makePerson();
const MINJI = makePerson({ id: "u-minji", name: "민지", roleCode: "001.005", zone: "coloring-vfx", cutRateKrw: 30_000, updatedAtMs: 2_000_000 });
const LUNA = makePerson({ id: "ex-luna", name: "루나", provenance: "example", utcOffsetHours: 7 });

function setup(overrides: Partial<PlazaPeopleTabProps> = {}) {
  const people = [MINJI, LUNA, HANA];
  const fitFor = (id: string) => {
    const person = people.find((p) => p.id === id);
    return person ? evaluatePlazaFit(POST, SLOT, person) : undefined;
  };
  const props: PlazaPeopleTabProps = {
    people,
    posts: [POST],
    selectedPostId: POST.postId,
    selectedSlotId: SLOT.slotId,
    hiddenStaleCount: 2,
    liveness: "live",
    actor: { userId: "me-1", displayName: "나" },
    primaryId: null,
    fitFor,
    visibleAxes: visibleAxes(people.map((p) => fitFor(p.id)).filter((f) => f !== undefined)),
    inviteGate: (id) => {
      const person = people.find((p) => p.id === id);
      return person ? plazaAssignGate({ post: POST, slot: SLOT, person, actor: { userId: "me-1", displayName: "나" }, online: true }) : { ok: false, reason: "no-slot" };
    },
    onTalk: vi.fn(),
    onAssign: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
  return { ...render(<PlazaPeopleTab {...props} />), props };
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest("li");
  if (!row) throw new Error(`no row for ${name}`);
  return row as HTMLElement;
}

describe("PlazaPeopleTab", () => {
  it("머리: 기준 줄 · 모양 범례, 줄 순서 = 적합 순서(서버 위, 예시 아래), 아래에 위치 문장과 뺀 사람 수", () => {
    const { container } = setup();
    expect(screen.getByText("선화 작가 자리 기준 · 맞는 순서")).toBeTruthy();
    expect(container.querySelector("[data-plaza-legend]")?.querySelectorAll("[data-plaza-glyph]")).toHaveLength(3);
    const order = [...container.querySelectorAll("[data-plaza-person-row]")].map((n) => n.getAttribute("data-plaza-person-row"));
    expect(order).toEqual(["u-hana", "u-minji", "ex-luna"]);
    expect(screen.getByText("다른 사람은 분야 칸에 앉아 있어요. 내 위치는 나에게만 보여요.")).toBeTruthy();
    expect(screen.getByText("30분 넘게 소식이 없는 2명은 뺐어요.")).toBeTruthy();
    expect(container.textContent).not.toMatch(/undefined|NaN|\[object Object\]/);
  });

  it("지도 대안: 줄 이름 단추(aria-expanded)로 그 사람을 고르면 펼침 + 바닥 고리 대상이 된다", () => {
    setup();
    const hana = rowOf("하나");
    // 고르기(펼침) — 이름 단추는 aria-expanded 를 말한다.
    const toggle = within(hana).getByRole("button", { expanded: false });
    fireEvent.click(toggle);
    expect(usePlazaStore.getState().expandedPersonId).toBe("u-hana");
  });

  it("펼친 줄에서 말 걸기 · 바닥에서 보기 · 자리에 넣기 확인 뒤 onAssign", async () => {
    usePlazaStore.setState({ expandedPersonId: "u-hana" });
    const { props } = setup({ primaryId: "assign-confirm" });
    const hana = rowOf("하나");
    expect(within(hana).getByRole("button", { expanded: true })).toBeTruthy();
    fireEvent.click(within(hana).getByRole("button", { name: "말 걸기" }));
    expect(props.onTalk).toHaveBeenCalledWith("u-hana");
    fireEvent.click(within(hana).getByRole("button", { name: "바닥에서 보기" }));
    expect(usePlazaStore.getState().walkRequest).toMatchObject({ kind: "person", id: "u-hana" });
    fireEvent.click(within(hana).getByRole("button", { name: "자리에 넣기" }));
    expect(props.onAssign).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(hana).getByRole("button", { name: "넣기" }));
    });
    expect(props.onAssign).toHaveBeenCalledTimes(1);
    expect(props.onAssign).toHaveBeenCalledWith("u-hana");
    // 예시 인물에게는 넣기 단추가 없고 이유 글만 있다.
    expect(within(rowOf("루나")).queryByRole("button", { name: "자리에 넣기" })).toBeNull();
  });

  it("고른 자리가 없으면 '기준 없음', 미터 없음, 넣기 대신 이유 글", () => {
    const { container } = setup({ selectedPostId: null, selectedSlotId: null, inviteGate: () => ({ ok: false, reason: "no-slot" }) });
    expect(screen.getByText("기준 없음")).toBeTruthy();
    expect(container.querySelector("[data-plaza-fit-meter]")).toBeNull();
    expect(screen.queryByRole("button", { name: "자리에 넣기" })).toBeNull();
    expect(screen.getAllByText("내 모집에서 빈자리를 먼저 고르세요").length).toBeGreaterThan(0);
  });

  it("분야 거르기 칩과 ✕ 로 풀기, 거른 인원 수·빠른 이동 단추, 그 분야가 비면 분야 문장", () => {
    const { container } = setup();
    expect(screen.getByTestId("plaza-people-zone-filters")).toBeTruthy();

    fireEvent.click(screen.getByTestId("plaza-people-filter-coloring-vfx"));
    expect(usePlazaStore.getState().peopleZone).toBe("coloring-vfx");
    const activeZoneBadge = container.querySelector<HTMLElement>("[data-plaza-people-zone='coloring-vfx']");
    expect(activeZoneBadge).not.toBeNull();
    expect(activeZoneBadge?.querySelector("[data-plaza-people-zone-count='1']")?.textContent).toBe("1명");
    const walkBtn = screen.getByTestId("plaza-people-zone-walk");
    expect(walkBtn.className).toContain("min-h-11");
    expect(walkBtn.className).toContain("min-w-11");
    fireEvent.click(walkBtn);
    expect(usePlazaStore.getState().walkRequest).toMatchObject({ kind: "zone", id: "coloring-vfx" });

    fireEvent.click(screen.getByTestId("plaza-people-filter-story-directing"));
    expect(usePlazaStore.getState().peopleZone).toBe("story-directing");
    expect(container.querySelector("[data-plaza-people-zone-count='0']")?.textContent).toBe("0명");
    expect(screen.getByTestId("plaza-people-empty-card")).toBeTruthy();
    expect(screen.getByText("글·콘티에는 지금 사람이 없어요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "분야 거르기 풀기" }));
    expect(usePlazaStore.getState().peopleZone).toBeNull();
  });

  it("사람이 없으면 빈 문구", () => {
    setup({ people: [], hiddenStaleCount: 0 });
    expect(screen.getByText(/지금 광장에 들어와 있는 사람이 없어요/)).toBeTruthy();
  });

  it("영어 모드에는 사용자 콘텐츠 밖 한글이 없다(예시 이름은 데이터 층이 영어로 준다)", () => {
    useI18n.setState({ lang: "en" });
    const people = [makePerson({ name: "Hana" }), makePerson({ id: "ex-l", provenance: "example", name: "Luna", utcOffsetHours: 7 })];
    usePlazaStore.setState({ expandedPersonId: "ex-l", peopleZone: "character-art" });
    const { container } = setup({ people });
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-user-content]").forEach((n) => n.remove());
    expect(/[가-힣]/.test(clone.textContent ?? "")).toBe(false);
  });
});
