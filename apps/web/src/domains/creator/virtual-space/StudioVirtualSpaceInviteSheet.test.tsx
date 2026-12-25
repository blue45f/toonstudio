// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createEntryCodeRecord } from "./studio-virtual-space-entry-code";
import { StudioVirtualSpaceInviteSheet } from "./StudioVirtualSpaceInviteSheet";

afterEach(cleanup);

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

  it("local-fallback 상태에서는 오프라인 임시 코드 경고를 함께 표시한다", () => {
    render(
      <StudioVirtualSpaceInviteSheet
        inviteLink="https://toonstudio.cloud/vspace#code=ABC234"
        codeRecord={RECORD}
        spaceUrlBase="https://toonstudio.cloud/vspace"
        inviteStatus="local-fallback"
        hostedEligible
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("오프라인");
    expect(screen.getByRole("tablist")).toBeTruthy();
  });
});
