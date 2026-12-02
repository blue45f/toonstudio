// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationCanvasConnectionPanel } from "./EducationCanvasConnectionPanel";

const {
  fetchEducationCanvasConnection,
  connectEducationCanvas,
  disableEducationCanvasConnection,
  koOnly,
} = vi.hoisted(() => ({
  fetchEducationCanvasConnection: vi.fn(),
  connectEducationCanvas: vi.fn(),
  disableEducationCanvasConnection: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("@/platform/education-client", () => ({
  fetchEducationCanvasConnection,
  connectEducationCanvas,
  disableEducationCanvasConnection,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  // 실제 useBilingual처럼 호출마다 같은 함수를 돌려줘야 한다.
  useBilingual: () => koOnly,
}));

const CONNECTION = {
  id: "connection-1",
  institutionId: "institution-1",
  canvasBaseUrl: "https://school.instructure.com",
  status: "active",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("EducationCanvasConnectionPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("연결이 없을 때 Canvas 주소·토큰으로 연결을 등록할 수 있다", async () => {
    fetchEducationCanvasConnection.mockResolvedValue({ connection: null });
    connectEducationCanvas.mockResolvedValue({ connection: CONNECTION });
    render(
      <EducationCanvasConnectionPanel institutionId="institution-1" />,
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Canvas 주소")).not.toBeNull(),
    );
    expect(screen.getByRole("button", { name: "Canvas 연결 등록" })).not.toBeNull();

    fireEvent.change(screen.getByLabelText("Canvas 주소"), {
      target: { value: "https://school.instructure.com" },
    });
    fireEvent.change(screen.getByLabelText("Canvas API 토큰"), {
      target: { value: "canvas-token" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas 연결 등록" }),
    );

    await waitFor(() =>
      expect(connectEducationCanvas).toHaveBeenCalledWith("institution-1", {
        canvasBaseUrl: "https://school.instructure.com",
        apiToken: "canvas-token",
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("Canvas 연결을 등록했어요.")).not.toBeNull(),
    );
    expect(
      (screen.getByLabelText("Canvas API 토큰") as HTMLInputElement).value,
    ).toBe("");
    expect(screen.getByText(/school\.instructure\.com/)).not.toBeNull();
  });

  it("연결된 상태에서는 해제 버튼이 보이고, 해제하면 상태가 바뀐다", async () => {
    fetchEducationCanvasConnection.mockResolvedValue({
      connection: CONNECTION,
    });
    disableEducationCanvasConnection.mockResolvedValue({
      connection: { ...CONNECTION, status: "disabled" },
    });
    render(
      <EducationCanvasConnectionPanel institutionId="institution-1" />,
    );

    await waitFor(() =>
      expect(screen.getByText(/연결됨/)).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "연결 해제" }));

    await waitFor(() =>
      expect(disableEducationCanvasConnection).toHaveBeenCalledWith(
        "institution-1",
      ),
    );
    await waitFor(() =>
      expect(screen.getByText("Canvas 연결을 해제했어요.")).not.toBeNull(),
    );
  });
});
