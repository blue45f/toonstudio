// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { useToastStore } from "@/shared/lib/toast-store";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CollaborationPostPage } from "./CollaborationPostPage";
import { buildCollaborationPostSpecCsv } from "./collaboration-post-spec-csv";
import { collaborationTemplate } from "./collaboration-draft";

import type { CollaborationDetail, CollaborationPost } from "@toonstudio/contracts/collaboration";

import { collaborationClient } from "@/platform/collaboration-client";
import { copyText } from "@/shared/lib/copy-text";
import { useApp } from "@/shared/lib/store";

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: {
    detail: vi.fn(),
    save: vi.fn(),
    status: vi.fn(),
    remove: vi.fn(),
    moderate: vi.fn(),
  },
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

vi.mock("./hiring/HiringPositionsPage", () => ({
  HiringPublicPositions: () => <div data-testid="mock-public-positions" />,
}));

vi.mock("./hiring/HiringPostPanel", () => ({
  HiringPostPanel: () => <div data-testid="mock-hiring-post-panel" />,
}));

vi.mock("./CollaborationMultiHomingBriefSuite", () => ({
  CollaborationMultiHomingBriefSuite: () => <div data-testid="mock-brief-suite" />,
}));

vi.mock("./collaboration-application-panel", () => ({
  ApplicationPanel: () => <div data-testid="mock-application-panel" />,
  ApplicationsPanel: () => <div data-testid="mock-applications-panel" />,
}));

function samplePost(overrides: Partial<CollaborationPost> = {}): CollaborationPost {
  const base = collaborationTemplate("background");
  return {
    ...base,
    id: "post-77",
    title: "주간 판타지 배경 어시 모집",
    author: { id: "creator-1", name: "은하 작가" },
    status: "open",
    version: 2,
    hidden: false,
    createdAt: "2026-11-20T00:00:00.000Z",
    updatedAt: "2026-11-20T00:00:00.000Z",
    saved: false,
    expired: false,
    ...overrides,
  };
}

describe("CollaborationPostPage spec export and link actions", () => {
  beforeEach(() => {
    useApp.setState({ userId: null, sessionToken: null });
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useApp.setState({ userId: null, sessionToken: null });
  });

  it("builds UTF-8 BOM spec CSV and neutralizes spreadsheet formula prefixes", () => {
    const post = samplePost({
      title: "=SUM(10,20)",
      details: {
        ...samplePost().details,
        compensation: "+회차 정산, 세금계산서 발행",
      },
    });
    const csv = buildCollaborationPostSpecCsv(post);
    expect(csv.startsWith("\uFEFFfield,value\r\n")).toBe(true);
    expect(csv).toContain('title,"\'=SUM(10,20)"');
    expect(csv).toContain('compensation,"\'+회차 정산, 세금계산서 발행"');
  });

  it("copies canonical post URL and exports post spec CSV with 44px controls", async () => {
    const detail: CollaborationDetail = {
      post: samplePost(),
      application: null,
      canManage: false,
      canModerate: false,
    };
    vi.mocked(collaborationClient.detail).mockResolvedValueOnce(detail);

    render(
      <MemoryRouter initialEntries={["/collaborate/post-77"]}>
        <Routes>
          <Route path="/collaborate/:id" element={<CollaborationPostPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "주간 판타지 배경 어시 모집" })).toBeTruthy();

    // 더보기 항목의 44px 높이는 scene.css의 .more-menu__item이 정한다.
    const sceneCss = readFileSync(`${process.cwd()}/apps/web/src/shared/components/scene/scene.css`, "utf8");
    expect(/\.more-menu__item \{[^}]*min-block-size: 2\.75rem/u.test(sceneCss)).toBe(true);
    const openMore = async (name: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
      return screen.findByRole("menuitem", { name });
    };
    const copyItem = await openMore("공고 주소 복사");
    expect(copyItem.className).toContain("more-menu__item");
    fireEvent.click(copyItem);
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(expect.stringContaining("/collaborate/post-77")),
    );
    await waitFor(() => expect(useToastStore.getState().toasts.some((item) => item.message === "공고 주소 복사됨")).toBe(true));

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:collab-post-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const exportItem = await openMore("협업 조건 사양서 CSV");
    expect(exportItem.className).toContain("more-menu__item");
    fireEvent.click(exportItem);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
