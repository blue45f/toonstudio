// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
      expect((screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement).disabled).toBe(false);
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

  it("새 세계관 동기화 성공 후 목록 재조회가 실패해도 생성된 ID를 유지해 재시도 시 중복 생성하지 않는다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(SAMPLE, "옥상 약속"), {
      projectTitle: "옥상 약속",
    });
    const createOrgWorldview = vi.fn().mockResolvedValue({
      organizationId: "org-1",
      worldviewId: "wv-created-ok",
      revision: 1,
    });
    const getOrgWorldview = vi.fn().mockResolvedValue({
      worldview: {
        id: "wv-created-ok",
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
    });
    const commandOrgWorldview = vi.fn().mockResolvedValue({
      organizationId: "org-1",
      worldviewId: "wv-created-ok",
      revision: 2,
    });
    const listOrgWorldviews = vi
      .fn()
      .mockResolvedValueOnce({ worldviews: [] })
      .mockRejectedValueOnce(new Error("일시적 목록 재조회 실패"))
      .mockRejectedValueOnce(new Error("일시적 목록 재조회 실패"));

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
          createOrgWorldview,
          getOrgWorldview,
          commandOrgWorldview,
          listSharedLibrary: vi.fn().mockResolvedValue({
            items: [],
            context: {
              userId: "u-1",
              workId: null,
              workspaceId: null,
              teamRole: null,
              organizationRoles: { "org-1": "owner" },
              organizationLinkedWorkspaces: {},
            },
          }),
          createSharedLibraryPlacement: vi.fn(),
        }}
        report={report}
      />,
    );

    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    await waitFor(() => {
      expect((screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(screen.getByRole("button", { name: "조직 서버에 동기화" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("목록을 새로 불러오지 못했어요");
    });

    const worldviewSelect = screen.getByLabelText("대상 조직 세계관") as HTMLSelectElement;
    expect(worldviewSelect.value).toBe("wv-created-ok");
    expect(createOrgWorldview).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "조직 서버에 동기화" }));
    await waitFor(() => {
      expect(getOrgWorldview).toHaveBeenCalledTimes(2);
    });
    expect(createOrgWorldview).toHaveBeenCalledTimes(1);
    expect(getOrgWorldview).toHaveBeenLastCalledWith("org-1", "wv-created-ok");
  });

  it("부분 실패 복구 중 목록 재조회가 실패해도 생성된 세계관 ID가 select와 재시도에 유지된다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(SAMPLE, "옥상 약속"), {
      projectTitle: "옥상 약속",
    });
    const createOrgWorldview = vi.fn().mockResolvedValue({
      organizationId: "org-1",
      worldviewId: "wv-created-partial",
      revision: 1,
    });
    const getOrgWorldview = vi.fn().mockResolvedValue({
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
    });
    const listOrgWorldviews = vi
      .fn()
      .mockResolvedValueOnce({ worldviews: [] })
      .mockRejectedValueOnce(new Error("목록 재조회 실패"));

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
          createOrgWorldview,
          getOrgWorldview,
          commandOrgWorldview: vi.fn().mockRejectedValue(new Error("일시적인 서버 오류")),
          listSharedLibrary: vi.fn(),
          createSharedLibraryPlacement: vi.fn(),
        }}
        report={report}
      />,
    );

    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    await waitFor(() => {
      expect((screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(screen.getByRole("button", { name: "조직 서버에 동기화" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("만든 세계관을 선택해 두었어요");
    });

    const worldviewSelect = screen.getByLabelText("대상 조직 세계관") as HTMLSelectElement;
    expect(worldviewSelect.value).toBe("wv-created-partial");

    fireEvent.click(screen.getByRole("button", { name: "조직 서버에 동기화" }));
    await waitFor(() => {
      expect(getOrgWorldview).toHaveBeenCalledTimes(2);
    });
    expect(createOrgWorldview).toHaveBeenCalledTimes(1);
    expect(getOrgWorldview).toHaveBeenLastCalledWith("org-1", "wv-created-partial");
  });

  it("조직 전환 중 이전 세계관을 사용하지 않고 진행 중 동기화의 다른 조직 결과를 버린다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(SAMPLE, "옥상 약속"), { projectTitle: "옥상 약속" });
    const organization = (id: string) => ({
      id, name: id, kind: "studio" as const, description: "", ownerUserId: "u-1",
      revision: 1, role: "owner" as const, createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z", memberCount: 2, pendingInvites: 0, linkedWorkspaceCount: 0,
    });
    const entry = (organizationId: string, id: string) => ({
      id, organizationId, title: id, summary: "", revision: 1, createdBy: "u-1",
      createdAt: "2026-12-28T00:00:00Z", myPermission: "approve" as const,
      characterCount: 0, linkedWorkCount: 0, updatedAt: "2026-12-28T00:00:00Z",
    });
    const a = entry("org-a", "wv-a");
    const b = entry("org-b", "wv-b");
    let finishListB!: (value: { worldviews: (typeof b)[] }) => void;
    const pendingListB = new Promise<{ worldviews: (typeof b)[] }>(resolve => { finishListB = resolve; });
    const listOrgWorldviews = vi.fn((id: string) => id === "org-b" ? pendingListB : Promise.resolve({ worldviews: [a] }));
    const detailB = {
      worldview: {
        id: b.id, organizationId: b.organizationId, title: b.title, summary: "", revision: 1,
        createdBy: "u-1", createdAt: b.updatedAt, updatedAt: b.updatedAt,
      },
      myPermission: "approve" as const, characters: [], links: [], changes: [],
    };
    let finishSyncB!: (value: typeof detailB) => void;
    const getOrgWorldview = vi.fn(() => new Promise<typeof detailB>(resolve => { finishSyncB = resolve; }));
    const createOrgWorldview = vi.fn();
    const commandOrgWorldview = vi.fn().mockResolvedValue({ organizationId: "org-b", worldviewId: "wv-b", revision: 2 });
    const deps = {
      listOrganizations: vi.fn().mockResolvedValue({ organizations: [organization("org-a"), organization("org-b")] }),
      listOrgWorldviews, createOrgWorldview, getOrgWorldview, commandOrgWorldview,
      listSharedLibrary: vi.fn(), createSharedLibraryPlacement: vi.fn(),
    };
    const view = render(<StudioReverseOrgSyncBar deps={deps} report={report} />);
    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    const orgSelect = () => screen.getByLabelText("동기화할 조직") as HTMLSelectElement;
    const worldviewSelect = () => screen.getByLabelText("대상 조직 세계관") as HTMLSelectElement;
    const syncButton = () => screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement;
    await waitFor(() => expect(syncButton().disabled).toBe(false));
    fireEvent.change(worldviewSelect(), { target: { value: "wv-a" } });
    expect(worldviewSelect().value).toBe("wv-a");
    const workInput = () => screen.getByLabelText("연결할 작품 ID") as HTMLInputElement;
    fireEvent.change(workInput(), { target: { value: "work-a" } });
    expect(workInput().value).toBe("work-a");

    fireEvent.change(orgSelect(), { target: { value: "org-b" } });
    expect(worldviewSelect().value).toBe("__new__");
    expect(workInput().value).toBe("");
    expect(screen.queryByRole("option", { name: /wv-a/ })).toBeNull();
    expect(worldviewSelect().disabled).toBe(true);
    expect(syncButton().disabled).toBe(true);
    fireEvent.click(syncButton());
    expect(getOrgWorldview).not.toHaveBeenCalled();
    expect(createOrgWorldview).not.toHaveBeenCalled();

    await act(async () => { finishListB({ worldviews: [b] }); });
    await waitFor(() => expect(syncButton().disabled).toBe(false));
    fireEvent.change(worldviewSelect(), { target: { value: "wv-b" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /공용 라이브러리/ }));
    fireEvent.click(syncButton());
    await waitFor(() => expect(getOrgWorldview).toHaveBeenCalledExactlyOnceWith("org-b", "wv-b"));
    expect(orgSelect().disabled).toBe(true);
    expect(worldviewSelect().disabled).toBe(true);

    // 조직 목록이 갱신되어 동기화 중인 조직이 사라질 수 있다. 이전 완료 결과는 새 선택에 쓰지 않는다.
    view.rerender(<StudioReverseOrgSyncBar deps={{
      ...deps, listOrganizations: vi.fn().mockResolvedValue({ organizations: [organization("org-a")] }),
    }} report={report} />);
    await waitFor(() => expect(orgSelect().value).toBe("org-a"));
    expect(worldviewSelect().value).toBe("__new__");
    await act(async () => { finishSyncB(detailB); });
    await waitFor(() => expect(syncButton().disabled).toBe(false));
    expect(worldviewSelect().value).toBe("__new__");
    expect(screen.queryByRole("option", { name: /wv-b/ })).toBeNull();
    expect(screen.queryByTestId("reverse-org-sync-result")).toBeNull();
    expect(getOrgWorldview).toHaveBeenCalledTimes(1);
    expect(createOrgWorldview).not.toHaveBeenCalled();
    expect(commandOrgWorldview).not.toHaveBeenCalledWith(
      "org-b", "wv-b", expect.any(Number), expect.objectContaining({ type: "link-work" }),
    );
  });

  it("조직 전환 후 새 조직의 세계관 목록 조회가 실패하면 동기화를 차단하고 재시도로 복구한다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(SAMPLE, "옥상 약속"), {
      projectTitle: "옥상 약속",
    });
    const organization = (id: string) => ({
      id,
      name: id,
      kind: "studio" as const,
      description: "",
      ownerUserId: "u-1",
      revision: 1,
      role: "owner" as const,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      memberCount: 2,
      pendingInvites: 0,
      linkedWorkspaceCount: 0,
    });
    const getOrgWorldview = vi.fn();
    const createOrgWorldview = vi.fn().mockResolvedValue({
      organizationId: "org-b",
      worldviewId: "wv-b-new",
      revision: 1,
    });
    const commandOrgWorldview = vi.fn().mockRejectedValue(new Error("중단"));
    let orgBFailOnce = true;
    const listOrgWorldviews = vi.fn((id: string) => {
      if (id === "org-a") {
        return Promise.resolve({
          worldviews: [
            {
              id: "wv-a",
              organizationId: "org-a",
              title: "A 조직 세계관",
              summary: "",
              revision: 1,
              createdBy: "u-1",
              createdAt: "2026-12-28T00:00:00Z",
              myPermission: "approve" as const,
              characterCount: 0,
              linkedWorkCount: 0,
              updatedAt: "2026-12-28T00:00:00Z",
            },
          ],
        });
      }
      if (orgBFailOnce) {
        orgBFailOnce = false;
        return Promise.reject(new Error("org-b 목록 조회 실패"));
      }
      return Promise.resolve({ worldviews: [] });
    });

    render(
      <StudioReverseOrgSyncBar
        deps={{
          listOrganizations: vi.fn().mockResolvedValue({
            organizations: [organization("org-a"), organization("org-b")],
          }),
          listOrgWorldviews,
          createOrgWorldview,
          getOrgWorldview,
          commandOrgWorldview,
          listSharedLibrary: vi.fn(),
          createSharedLibraryPlacement: vi.fn(),
        }}
        report={report}
      />,
    );

    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    const orgSelect = () => screen.getByLabelText("동기화할 조직") as HTMLSelectElement;
    const worldviewSelect = () => screen.getByLabelText("대상 조직 세계관") as HTMLSelectElement;
    const syncButton = () => screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement;

    await waitFor(() => expect(syncButton().disabled).toBe(false));
    fireEvent.change(worldviewSelect(), { target: { value: "wv-a" } });
    expect(worldviewSelect().value).toBe("wv-a");

    fireEvent.change(orgSelect(), { target: { value: "org-b" } });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("org-b 목록 조회 실패");
    });
    expect(worldviewSelect().value).toBe("__new__");
    expect(syncButton().disabled).toBe(true);
    fireEvent.click(syncButton());
    expect(createOrgWorldview).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "세계관 목록 다시 불러오기" }));
    await waitFor(() => expect(syncButton().disabled).toBe(false));

    fireEvent.click(syncButton());
    await waitFor(() => {
      expect(createOrgWorldview).toHaveBeenCalledTimes(1);
    });
    expect(getOrgWorldview).not.toHaveBeenCalledWith("org-b", "wv-a");
    expect(getOrgWorldview).toHaveBeenLastCalledWith("org-b", "wv-b-new");
  });

  it("동기화 중 언마운트돼도 오류 없이 정리하고 기존 목록 재조회 실패 사유를 숨기지 않는다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(SAMPLE, "옥상 약속"), {
      projectTitle: "옥상 약속",
    });
    const pendingSync = Promise.withResolvers<{ organizationId: string; worldviewId: string; revision: number }>();
    const org = {
      id: "org-1",
      name: "스튜디오 북극성",
      kind: "studio" as const,
      description: "",
      ownerUserId: "u-1",
      revision: 1,
      role: "owner" as const,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      memberCount: 2,
      pendingInvites: 0,
      linkedWorkspaceCount: 0,
    };

    const view = render(
      <StudioReverseOrgSyncBar
        deps={{
          listOrganizations: vi.fn().mockResolvedValue({ organizations: [org] }),
          listOrgWorldviews: vi.fn()
            .mockResolvedValueOnce({ worldviews: [] })
            .mockRejectedValueOnce(new Error("재조회 HTTP 503")),
          createOrgWorldview: vi.fn().mockImplementation(() => pendingSync.promise),
          getOrgWorldview: vi.fn(),
          commandOrgWorldview: vi.fn(),
          listSharedLibrary: vi.fn(),
          createSharedLibraryPlacement: vi.fn(),
        }}
        report={report}
      />,
    );

    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    const syncButton = () => screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement;
    await waitFor(() => expect(syncButton().disabled).toBe(false));
    fireEvent.click(syncButton());
    view.unmount();
    await act(async () => {
      pendingSync.resolve({ organizationId: "org-1", worldviewId: "wv-unmounted", revision: 1 });
    });

    // 재마운트 후 목록 재조회 실패 사유 노출 확인
    render(
      <StudioReverseOrgSyncBar
        deps={{
          listOrganizations: vi.fn().mockResolvedValue({ organizations: [org] }),
          listOrgWorldviews: vi.fn()
            .mockResolvedValueOnce({ worldviews: [] })
            .mockRejectedValueOnce(new Error("목록 재조회 503 오류")),
          createOrgWorldview: vi.fn().mockResolvedValue({ organizationId: "org-1", worldviewId: "wv-ok", revision: 1 }),
          getOrgWorldview: vi.fn().mockResolvedValue({
            worldview: {
              id: "wv-ok",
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
          commandOrgWorldview: vi.fn().mockResolvedValue({ organizationId: "org-1", worldviewId: "wv-ok", revision: 2 }),
          listSharedLibrary: vi.fn().mockResolvedValue({
            items: [],
            context: {
              userId: "u-1",
              workId: null,
              workspaceId: null,
              teamRole: null,
              organizationRoles: { "org-1": "owner" },
              organizationLinkedWorkspaces: {},
            },
          }),
          createSharedLibraryPlacement: vi.fn(),
        }}
        report={report}
      />,
    );

    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    await waitFor(() => expect((screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "조직 서버에 동기화" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("목록 재조회 503 오류");
    });
  });
});
