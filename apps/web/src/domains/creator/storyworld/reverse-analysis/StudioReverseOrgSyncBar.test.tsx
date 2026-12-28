// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";
import { analyzeReverseWorldview } from "./reverse-style-dna-extractor";
import { StudioReverseOrgSyncBar } from "./StudioReverseOrgSyncBar";

const SAMPLE = `
1화: 옥상 약속
장소: 학교 옥상
서준: "열쇠는 왜 숨긴 거야?"
유나: "선배, 비밀이에요."
[소품: 열쇠]
`.trim();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioReverseOrgSyncBar 부분 실패 복구", () => {
  it("새 세계관 생성 후 캐릭터 단계가 실패하면 목록을 새로 고쳐 만든 세계관을 선택하고 안내 메시지를 붙인다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(SAMPLE, "옥상 약속"), {
      projectTitle: "옥상 약속",
    });

    const listOrgWorldviews = vi
      .fn()
      .mockResolvedValueOnce({ worldviews: [] })
      .mockResolvedValueOnce({
        worldviews: [
          {
            id: "wv-created-partial",
            organizationId: "org-1",
            title: "옥상 약속",
            summary: "",
            revision: 1,
            myPermission: "approve",
            characterCount: 0,
            linkedWorkCount: 0,
            updatedAt: "2026-12-28T00:00:00Z",
          },
        ],
      });

    render(
      <StudioReverseOrgSyncBar
        deps={{
          listOrganizations: vi.fn().mockResolvedValue({
            organizations: [
              {
                id: "org-1",
                name: "스튜디오 북극성",
                kind: "studio",
                description: "",
                ownerUserId: "u-1",
                revision: 1,
                role: "owner",
                createdAt: "2026-12-01T00:00:00Z",
                updatedAt: "2026-12-01T00:00:00Z",
                memberCount: 2,
                pendingInvites: 0,
                linkedWorkspaceCount: 0,
              },
            ],
          }),
          listOrgWorldviews,
          createOrgWorldview: vi.fn().mockResolvedValue({
            organizationId: "org-1",
            worldviewId: "wv-created-partial",
            revision: 1,
          }),
          getOrgWorldview: vi.fn().mockResolvedValue({
            worldview: {
              id: "wv-created-partial",
              organizationId: "org-1",
              title: "옥상 약속",
              summary: "",
              revision: 1,
              createdBy: "u-1",
              createdAt: "2026-12-28T00:00:00Z",
              updatedAt: "2026-12-28T00:00:00Z",
            },
            myPermission: "approve",
            characters: [],
            links: [],
            changes: [],
          }),
          commandOrgWorldview: vi.fn().mockRejectedValue(new Error("일시적인 서버 오류")),
          listSharedLibrary: vi.fn(),
          createSharedLibraryPlacement: vi.fn(),
        }}
        report={report}
      />,
    );

    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "조직 서버에 동기화" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "조직 서버에 동기화" }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain("만든 세계관을 선택해 두었어요. 다시 동기화하면 이어서 갱신해요.");
    });

    const worldviewSelect = screen.getByLabelText("대상 조직 세계관") as HTMLSelectElement;
    expect(worldviewSelect.value).toBe("wv-created-partial");
    expect(listOrgWorldviews).toHaveBeenCalledTimes(2);
  });
});
