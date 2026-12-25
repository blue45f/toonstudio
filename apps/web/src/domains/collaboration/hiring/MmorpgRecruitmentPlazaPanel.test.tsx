// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { PlazaAssistantAvatar, PlazaRecruitmentParty } from "./mmorpg-plaza-matching";
import { MmorpgRecruitmentPlazaPanel } from "./MmorpgRecruitmentPlazaPanel";
import { resetPlazaStore } from "./plaza/plaza-store";

const SAMPLE_PARTY: PlazaRecruitmentParty = {
  partyId: "party-gate-01",
  title: "[긴급] 헌터 액션 주간연재 선화 보조 모집",
  studioName: "스튜디오 크로니클",
  genre: "modern-fantasy",
  zone: "urgent-sub-gate",
  createdAt: "2026-11-19T04:30:00.000Z",
  slots: [
    { slotId: "s-line", roleCode: "001.003", requiredCount: 1, filledAvatarIds: [], budgetPerCutKrw: 18000, urgent: true },
  ],
};

const SAMPLE_AVATAR: PlazaAssistantAvatar = {
  id: "av-1",
  nickname: "서린",
  roleCode: "001.003",
  secondaryRoleCodes: [],
  tier: "pro",
  status: "online-ready",
  preferredGenres: ["modern-fantasy"],
  tools: ["clip-studio-ex", "photoshop"],
  cutRateKrw: 17000,
  weeklyCapacityCuts: 45,
  responseMinutes: 10,
  completedEpisodes: 18,
  urgentSubAvailable: true,
};

beforeEach(() => {
  resetPlazaStore();
  window.history.replaceState({}, "", "/collaborate?view=plaza");
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("MmorpgRecruitmentPlazaPanel", () => {
  it("2D 광장 무대·탭·대화 내 기기 전용 카메라 점검(WebRTC 허위 문구 없음)을 실제 컴포넌트로 통합 렌더링한다", () => {
    render(<MmorpgRecruitmentPlazaPanel initialParties={[SAMPLE_PARTY]} initialAvatars={[SAMPLE_AVATAR]} />);

    const region = screen.getByRole("region", { name: "구인 광장" });
    expect(region.getAttribute("data-plaza-workbench")).toBe("true");
    expect(region.className).toContain("relative");
    expect(region.getAttribute("style") ?? "").toContain("+ 9.5rem");
    expect(screen.getByTestId("plaza-spatial-floor-canvas")).toBeTruthy();

    // 주입한 모집과 인물이 각각 모집·사람 탭에 반영된다.
    expect(screen.getByText("[긴급] 헌터 액션 주간연재 선화 보조 모집")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /사람/u }));
    expect(screen.getByText("서린")).toBeTruthy();

    // 대화 탭의 카메라·마이크 확인은 이 기기 안에서만 동작하며 WebRTC/과금 허위 문구를 쓰지 않는다.
    fireEvent.click(screen.getByRole("tab", { name: /대화/u }));
    fireEvent.click(screen.getByRole("button", { name: "통화 전 카메라·마이크 확인" }));
    const guard = screen.getByTestId("plaza-webrtc-zero-cost-guard");
    expect(guard.textContent).toContain("이 기기 화면에만 보여요");
    expect(guard.textContent).not.toMatch(/WebRTC|STUN/u);
    expect(region.textContent ?? "").not.toMatch(/초대|Invite|undefined|NaN/u);
  });

  it("예시로 둘러보기를 켜면 예시 인원·모집과 배너가 나타나고 예시 끄기로 닫힌다", () => {
    render(<MmorpgRecruitmentPlazaPanel />);

    fireEvent.click(screen.getByRole("button", { name: "예시로 둘러보기" }));
    expect(screen.getByText("예시 화면이에요. 실제 사람이나 모집이 아니에요.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "예시 끄기" }));
    expect(screen.queryByText("예시 화면이에요. 실제 사람이나 모집이 아니에요.")).toBeNull();
  });

  it("더 보기 메뉴에서 수업용 합평 보드 시트를 열고 Escape 키로 닫을 수 있다", async () => {
    render(<MmorpgRecruitmentPlazaPanel />);

    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "수업용 합평 보드" }));

    const sheet = screen.getByTestId("plaza-class-board-sheet");
    const dialog = sheet.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();

    fireEvent.keyDown(within(dialog).getByRole("button", { name: "닫기" }), { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByTestId("plaza-class-board-sheet")).toBeNull();
    });
  });

  it("영어 화면에서 광장 영역·무대·탭·기기 점검 문구가 영어로 표시되고 크롬에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<MmorpgRecruitmentPlazaPanel />);

    const region = screen.getByRole("region", { name: "Recruiting plaza" });
    expect(screen.getByRole("button", { name: "Plaza floor" })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Talk" }));
    fireEvent.click(screen.getByRole("button", { name: "Check camera and mic" }));
    expect(screen.getByTestId("plaza-webrtc-zero-cost-guard").textContent).toContain("Only shown on this device. Nothing is sent.");

    const clone = region.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-user-content]").forEach((node) => node.remove());
    expect(clone.textContent ?? "").not.toMatch(/[가-힣]/u);
    const labels = [...clone.querySelectorAll("[aria-label],[placeholder]")].map(
      (node) => `${node.getAttribute("aria-label") ?? ""}${node.getAttribute("placeholder") ?? ""}`,
    );
    expect(labels.join(" ")).not.toMatch(/[가-힣]/u);
  });
});
