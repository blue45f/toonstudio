// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createEntryCodeRecord } from "./studio-virtual-space-entry-code";
import { StudioVirtualSpaceInviteSheet } from "./StudioVirtualSpaceInviteSheet";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RECORD = createEntryCodeRecord({ code: "ABC234", spaceId: "space-1", spaceName: "콘티룸", now: 1000 })!;

function renderSheet() {
  return render(
    <StudioVirtualSpaceInviteSheet
      inviteLink="https://toonstudio.cloud/vspace#invite=token123"
      codeRecord={RECORD}
      spaceUrlBase="https://toonstudio.cloud/vspace"
    />,
  );
}

describe("StudioVirtualSpaceInviteSheet", () => {
  it("링크 탭에 초대 링크를 표시한다", () => {
    renderSheet();
    expect(screen.getByText("https://toonstudio.cloud/vspace#invite=token123")).toBeTruthy();
  });

  it("코드 탭에 6자리 코드를 표시한다", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("tab", { name: "입장코드" }));
    expect(screen.getByLabelText("입장코드").textContent).toContain("ABC234");
  });

  it("QR 탭에서 QR 이미지를 렌더하고 입장코드가 재발급되면 새 QR로 갱신한다", async () => {
    const { rerender } = renderSheet();
    fireEvent.click(screen.getByRole("tab", { name: "QR" }));
    let firstSrc = "";
    await waitFor(() => {
      const img = screen.getByAltText(/입장 QR 코드/);
      firstSrc = img.getAttribute("src") ?? "";
      expect(firstSrc.startsWith("data:image/png;base64,")).toBe(true);
    });

    const reissued = createEntryCodeRecord({ code: "XYZ789", spaceId: "space-1", spaceName: "콘티룸", now: 2000 })!;
    rerender(
      <StudioVirtualSpaceInviteSheet
        inviteLink="https://toonstudio.cloud/vspace#invite=token999"
        codeRecord={reissued}
        spaceUrlBase="https://toonstudio.cloud/vspace"
      />,
    );
    await waitFor(() => {
      const img = screen.getByAltText(/입장 QR 코드/);
      const nextSrc = img.getAttribute("src") ?? "";
      expect(nextSrc.startsWith("data:image/png;base64,")).toBe(true);
      expect(nextSrc).not.toBe(firstSrc);
    });
  });

  it("개인 스튜디오에서는 가짜 초대 코드 대신 안내와 팀 프로젝트 생성 링크를 보여 준다", () => {
    render(
      <StudioVirtualSpaceInviteSheet
        inviteLink="https://toonstudio.cloud/vspace#code=ABC234"
        codeRecord={RECORD}
        spaceUrlBase="https://toonstudio.cloud/vspace"
        personal
        hostedEligible={false}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("개인 스튜디오는 나만의 로컬 작업 공간이에요");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText("ABC234")).toBeNull();
    const link = screen.getByRole("link", { name: "팀 프로젝트 만들기" });
    expect(link.getAttribute("href")).toBe("/studio/new");
  });

  it("local-fallback 상태에서는 오프라인 임시 코드 경고와 다시 발급 버튼을 함께 표시한다", () => {
    const onReissue = vi.fn();
    render(
      <StudioVirtualSpaceInviteSheet
        inviteLink="https://toonstudio.cloud/vspace#code=ABC234"
        codeRecord={RECORD}
        spaceUrlBase="https://toonstudio.cloud/vspace"
        inviteStatus="local-fallback"
        hostedEligible
        onReissue={onReissue}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("오프라인");
    expect(screen.getByRole("tablist")).toBeTruthy();
    const reissueBtn = screen.getByTestId("space-invite-reissue-btn");
    expect(reissueBtn.className).toContain("min-h-11");
    fireEvent.click(reissueBtn);
    expect(onReissue).toHaveBeenCalledOnce();
  });

  it("embedded 모드에서는 중복 제목과 중첩 카드 테두리를 생략한다", () => {
    render(
      <StudioVirtualSpaceInviteSheet
        embedded
        inviteLink="https://toonstudio.cloud/vspace#invite=token123"
        codeRecord={RECORD}
        spaceUrlBase="https://toonstudio.cloud/vspace"
      />,
    );
    expect(screen.queryByRole("heading", { name: "스페이스 초대" })).toBeNull();
    const sheet = screen.getByTestId("space-invite-sheet");
    expect(sheet.className).not.toContain("border-line");
  });

  it("링크·입장코드 탭 모두 복사 확인 피드백을 보여 주고 탭 전환 시 복사 상태를 초기화한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderSheet();
    const copyLinkBtn = screen.getByRole("button", { name: "링크 복사" });
    expect(copyLinkBtn.className).toContain("min-h-11");
    fireEvent.click(copyLinkBtn);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("복사됐어요"));
    expect(writeText).toHaveBeenCalledWith("https://toonstudio.cloud/vspace#invite=token123");

    // 탭 전환 시 이전 복사 피드백을 비운다.
    fireEvent.click(screen.getByRole("tab", { name: "입장코드" }));
    expect(screen.queryByText("복사됐어요.")).toBeNull();

    // 입장코드 탭에서도 복사 피드백을 표시한다.
    const copyCodeBtn = screen.getByRole("button", { name: "코드 복사" });
    expect(copyCodeBtn.className).toContain("min-h-11");
    fireEvent.click(copyCodeBtn);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("복사됐어요"));
    expect(writeText).toHaveBeenLastCalledWith("ABC234");
  });
});
