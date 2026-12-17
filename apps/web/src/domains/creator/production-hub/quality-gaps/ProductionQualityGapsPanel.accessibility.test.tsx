// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductionQualityGapsPanel } from "./ProductionQualityGapsPanel";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("ProductionQualityGapsPanel 접근성 이름과 오류 연결", () => {
  it("같은 설정으로 가는 이동 링크도 도구마다 이름이 다르고 앵커 대상은 이름 있는 그룹이다", () => {
    render(<ProductionQualityGapsPanel />);

    fireEvent.click(screen.getByRole("button", { name: /소프트 락과 프레즌스/ }));
    const softLockLink = screen.getByRole("link", { name: "소프트 락 설정으로 이동" });
    expect(softLockLink.getAttribute("href")).toBe("#quality-tools-settings");

    fireEvent.click(screen.getByRole("button", { name: /알림 등급과 조용한 시간/ }));
    const notificationLink = screen.getByRole("link", { name: "알림 설정으로 이동" });
    expect(notificationLink.getAttribute("href")).toBe("#quality-tools-settings");
    // 이름이 겹치는 "설정으로 이동" 링크는 남아 있지 않다.
    expect(screen.queryByRole("link", { name: "설정으로 이동" })).toBeNull();

    // 앵커로 포커스가 옮겨가면 어디에 왔는지 이름으로 읽힌다.
    expect(screen.getByRole("group", { name: "댓글 트리아지" }).id).toBe(
      "quality-comment-triage",
    );
    expect(
      screen.getByRole("group", { name: "컷 대체텍스트와 대사 스크립트" }).id,
    ).toBe("quality-cut-alt-text");
    expect(
      screen.getByRole("group", { name: "알림과 편집 표시 설정" }).id,
    ).toBe("quality-tools-settings");
  });

  it("조용한 시간 시작·종료가 같다는 오류는 두 시간 입력의 설명으로 연결된다", () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const start = screen.getByLabelText("조용한 시간 시작") as HTMLInputElement;
    const end = screen.getByLabelText("조용한 시간 종료") as HTMLInputElement;
    expect(start.getAttribute("aria-describedby")).toBeNull();
    expect(end.getAttribute("aria-invalid")).toBeNull();

    fireEvent.change(end, { target: { value: "22:00" } });

    const notice = screen.getByRole("alert");
    expect(notice.textContent).toContain("시작과 종료가 같으면");
    expect(start.getAttribute("aria-describedby")).toBe(notice.id);
    expect(end.getAttribute("aria-describedby")).toBe(notice.id);
    expect(start.getAttribute("aria-invalid")).toBe("true");
    expect(end.getAttribute("aria-invalid")).toBe("true");

    // 다른 시간을 고르면 오류 연결도 함께 사라진다.
    fireEvent.change(end, { target: { value: "07:15" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(start.getAttribute("aria-describedby")).toBeNull();
    expect(end.getAttribute("aria-invalid")).toBeNull();
  });

  it("상태 내보내기가 시작되면 성공 안내로 알린다", () => {
    URL.createObjectURL = vi.fn(() => "blob:quality-tools-state") as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    try {
      render(<ProductionQualityGapsPanel userId="user-a" />);
      fireEvent.click(screen.getByRole("button", { name: "상태 내보내기" }));

      // 댓글 작업 공간의 성공 라이브 리전과 겹치지 않게 문구로 특정한다.
      const notice = screen.getByText("상태 파일을 내려받기 시작했어요.");
      expect(notice.getAttribute("role")).toBe("status");
    } finally {
      Reflect.deleteProperty(URL, "createObjectURL");
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("상태 내보내기를 시작하지 못하면 성공으로 알리지 않는다", () => {
    URL.createObjectURL = vi.fn(() => { throw new Error("blocked"); }) as typeof URL.createObjectURL;
    try {
      render(<ProductionQualityGapsPanel userId="user-a" />);
      fireEvent.click(screen.getByRole("button", { name: "상태 내보내기" }));

      const notice = screen.getByText(/상태 파일을 내려받지 못했어요/);
      expect(notice.getAttribute("role")).toBe("alert");
      expect(screen.queryByText("상태 파일을 내려받기 시작했어요.")).toBeNull();
    } finally {
      Reflect.deleteProperty(URL, "createObjectURL");
    }
  });
});
