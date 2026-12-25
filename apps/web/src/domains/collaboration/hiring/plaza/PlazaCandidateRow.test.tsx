// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaCandidateRow } from "./PlazaCandidateRow";
import type { PlazaCandidateRowProps } from "./PlazaCandidateRow";
import { computeDayOverlap } from "./plaza-people-model";
import { evaluatePlazaFit, visibleAxes } from "./plaza-fit";
import { makePerson, makePost, makeSlot } from "./plaza-people.test-fixture";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";
import type { PlazaPerson } from "./plaza-types";
import { PlazaWriteFailure } from "./plaza-write-errors";

beforeEach(() => {
  resetPlazaStore();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.useRealTimers();
});

const POST = makePost();
const SLOT = makeSlot();
const TARGET = { postId: POST.postId, slotId: SLOT.slotId };

function renderRow(person: PlazaPerson, overrides: Partial<PlazaCandidateRowProps> = {}) {
  const fit = evaluatePlazaFit(POST, SLOT, person);
  const props: PlazaCandidateRowProps = {
    person,
    fit,
    axes: visibleAxes([fit]),
    gate: { ok: true },
    target: TARGET,
    expanded: false,
    primaryId: null,
    onToggle: vi.fn(),
    onTalk: vi.fn(),
    onShowOnFloor: vi.fn(),
    onAssign: vi.fn(() => Promise.resolve()),
    nowMs: 1_000_000,
    ...overrides,
  };
  const view = render(
    <ul>
      <PlazaCandidateRow {...props} />
    </ul>,
  );
  return { ...view, props };
}

describe("PlazaCandidateRow — 미터와 한 마디", () => {
  it("모르는 축(장르)은 미터에서 빠지고, 가장 안 맞는 축 하나를 짧게 쓴다", () => {
    const { container } = renderRow(makePerson());
    const sr = container.querySelector("[data-plaza-fit-meter] .sr-only")?.textContent;
    expect(sr).toBe("직군 맞음, 도구 맞음, 예산 조금 맞음");
    expect(screen.getByText("예산 +2,000원")).toBeTruthy();
    expect(screen.getByText("컷당 20,000원")).toBeTruthy();
    expect(container.textContent).not.toMatch(/undefined|NaN|점/);
  });

  it("기본 스튜디오 보기에서 분야 색 띠·상위 도구 2칩·상태 표지를 보이고, 펼침에서 캐스트 초상을 그린다", () => {
    const person = makePerson({ tools: ["clip-studio-ex", "photoshop", "blender"] });
    const { container } = renderRow(person, { expanded: true });
    expect(container.querySelector("[data-plaza-zone-pigment='character-art']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-availability-badge='now']")).not.toBeNull();
    expect(container.querySelectorAll("[data-plaza-row-tools] > span")).toHaveLength(2);
    expect(container.querySelector("[data-plaza-cast-portrait='line-artist']")).not.toBeNull();
    expect(container.textContent).not.toMatch(/undefined|NaN|점/);
  });

  it("다 맞으면 한 마디가 없고, 금액이 없으면 금액 줄도 없다", () => {
    const { container } = renderRow(makePerson({ cutRateKrw: undefined }));
    expect(container.textContent).not.toContain("예산 +");
    expect(container.textContent).not.toContain("원");
  });
});

describe("PlazaCandidateRow — 펼침", () => {
  it("시간대를 모르면 띠 줄 자체가 없고, 신뢰 기록이 없거나 3회 미만이면 그리지 않는다", () => {
    const { container } = renderRow(makePerson({ trust: { handoffs: 2, onTimePct: 100, cleanPassPct: 100 } }), { expanded: true });
    expect(container.querySelector("[data-testid='plaza-day-band']")).toBeNull();
    expect(container.querySelector("[data-plaza-trust]")).toBeNull();
    expect(container.textContent).not.toMatch(/시간대|정시/);
    expect(screen.getByRole("button", { name: "말 걸기" })).toBeTruthy();
  });

  it("예시 인물의 띠에는 '예시 설정값'이 붙고 신뢰 숫자는 붙지 않는다", () => {
    const person = makePerson({ provenance: "example", utcOffsetHours: 7, trust: { handoffs: 12, onTimePct: 90, cleanPassPct: 80 } });
    const { container } = renderRow(person, { expanded: true, gate: { ok: false, reason: "example" } });
    expect(container.querySelector("[data-testid='plaza-day-band']")).not.toBeNull();
    expect(screen.getByText(/예시 설정값/)).toBeTruthy();
    expect(container.querySelector("[data-plaza-trust]")).toBeNull();
    expect(screen.getByText("예시 인물은 자리에 넣을 수 없어요")).toBeTruthy();
  });

  it("서버 사람 · 확인된 인계 3회 이상이면 신뢰 줄(10회 미만은 회수, 이상은 %)", () => {
    const few = renderRow(makePerson({ trust: { handoffs: 4, onTimePct: 75, cleanPassPct: 50 } }), { expanded: true });
    expect(few.container.querySelector("[data-plaza-trust]")?.textContent).toContain("인계 4회 중 정시 3회");
    few.unmount();
    const many = renderRow(makePerson({ trust: { handoffs: 12, onTimePct: 91.6, cleanPassPct: 83.3 } }), { expanded: true });
    expect(many.container.querySelector("[data-plaza-trust]")?.textContent).toContain("정시 92% · 한 번에 통과 83% · 12회");
  });

  it("겹치는 시간 계산: 서울 10–22시와 UTC+7 10–22시는 10시간(서울 12–22시)", () => {
    const o = computeDayOverlap({ start: 10, end: 22 }, 7);
    expect(o.hours).toBe(10);
    expect(o.range).toEqual({ from: 12, to: 22 });
    expect(computeDayOverlap({ start: 13, end: 15 }, -5).range).toBeNull(); // UTC-5 10–22시 = 서울 0–12시
  });
});

describe("PlazaCandidateRow — 자리에 넣기 확인 줄", () => {
  it("누르면 확인 줄, 초점은 [취소], Esc 는 취소하고 onAssign 은 0번", async () => {
    const { props } = renderRow(makePerson());
    fireEvent.click(screen.getByRole("button", { name: "자리에 넣기" }));
    expect(screen.getByText("되돌릴 수 없어요")).toBeTruthy();
    const cancel = screen.getByRole("button", { name: "취소" });
    await waitFor(() => expect(document.activeElement).toBe(cancel), { timeout: 5000 });
    expect(usePlazaStore.getState().assignConfirmFor).toEqual({ personId: "u-hana", ...TARGET });
    fireEvent.keyDown(cancel, { key: "Escape" });
    expect(screen.queryByText("되돌릴 수 없어요")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "자리에 넣기" })), { timeout: 5000 });
    expect(props.onAssign).not.toHaveBeenCalled();
  });

  it("[넣기]를 눌러야 onAssign 1번. 주 단추일 때만 채움", async () => {
    const { props, container } = renderRow(makePerson(), { primaryId: "assign-confirm" });
    fireEvent.click(screen.getByRole("button", { name: "자리에 넣기" }));
    expect(container.querySelectorAll("[data-plaza-primary='true']")).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "넣기" }));
    });
    expect(props.onAssign).toHaveBeenCalledTimes(1);
    expect(props.onAssign).toHaveBeenCalledWith("u-hana");
    await waitFor(() => expect(usePlazaStore.getState().assignConfirmFor).toBeNull(), { timeout: 5000 });
  });

  it("거절되면 그 자리에 사유를 쓰고 확인 줄을 남긴다", async () => {
    const onAssign = vi.fn(() => Promise.reject(new PlazaWriteFailure("slot-full")));
    renderRow(makePerson(), { onAssign });
    fireEvent.click(screen.getByRole("button", { name: "자리에 넣기" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "넣기" }));
    });
    expect((await screen.findByRole("alert", {}, { timeout: 5000 })).textContent).toContain("이 자리는 이미 찼어요");
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeTruthy();
  });

  it("조건이 안 되면 단추 대신 이유 글(남의 모집·손님·마감 중·자리 참·자리 안 고름)", () => {
    const cases = [
      [{ ok: false, reason: "not-mine" }, "내가 올린 모집에서만 자리에 넣을 수 있어요"],
      [{ ok: false, reason: "guest" }, "로그인하면 내 모집의 자리에 넣을 수 있어요"],
      [{ ok: false, reason: "deadline" }, "지금은 마감 중이에요"],
      [{ ok: false, reason: "full" }, "이 자리는 이미 찼어요"],
      [{ ok: false, reason: "no-slot" }, "내 모집에서 빈자리를 먼저 고르세요"],
    ] as const;
    for (const [gate, text] of cases) {
      const view = renderRow(makePerson(), { gate });
      expect(screen.queryByRole("button", { name: "자리에 넣기" })).toBeNull();
      expect(screen.getByText(text)).toBeTruthy();
      view.unmount();
    }
    renderRow(makePerson(), { target: null });
    expect(screen.getByText("내 모집에서 빈자리를 먼저 고르세요")).toBeTruthy();
  });

  it("영어 모드에는 사용자 콘텐츠 밖 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderRow(makePerson({ utcOffsetHours: 1, provenance: "example", name: "Luna" }), { expanded: true });
    fireEvent.click(screen.getByRole("button", { name: "Mention in chat" }));
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-user-content]").forEach((n) => n.remove());
    expect(/[가-힣]/.test(clone.textContent ?? "")).toBe(false);
  });
});
