// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  StudioProductionHubPage,
  type StudioProductionSurface,
} from "./StudioProductionHubPage";
import { createEmptyProductionWorkspace } from "./studio-production-workspace";
import { StudioServerVersionsCard } from "./StudioServerVersionsCard";
import type {
  loadStudioServerRevisions,
  restoreStudioServerRevision,
  StudioServerRevisionState,
} from "./studio-production-server-revisions";
import { getAuthSession, persistSession } from "@/platform/auth-session-bridge";

const roleWorkspace = vi.hoisted(() => ({
  collaborationMode: "solo" as "solo" | "team",
}));

vi.mock("@/shared/lib/use-creator-role-workspace", () => ({
  useCreatorRoleWorkspace: () => ({
    snapshot: {
      document: {
        collaborationMode: roleWorkspace.collaborationMode,
        workspaceMode: "creator",
      },
    },
  }),
}));

const database = vi.hoisted(() => ({
  kvGet: vi.fn<(_namespace: string, _key: string) => Promise<string | null>>(async () => null),
  kvSet: vi.fn<(_namespace: string, _key: string, _value: string) => Promise<void>>(async () => undefined),
}));
vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

const server = vi.hoisted(() => ({
  loadWorkspace: vi.fn(),
  loadRevisions: vi.fn<typeof loadStudioServerRevisions>(),
  restoreRevision: vi.fn<typeof restoreStudioServerRevision>(),
  saveWorkspace: vi.fn(),
  listReviewLinks: vi.fn(),
  createReviewLink: vi.fn(),
  revokeReviewLink: vi.fn(),
  loadExternalReview: vi.fn(),
  addExternalFeedback: vi.fn(),
}));
vi.mock("./studio-production-server-revisions", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-production-server-revisions")>(),
  loadStudioServerRevisions: server.loadRevisions,
  restoreStudioServerRevision: server.restoreRevision,
}));
vi.mock("./studio-production-server-client", () => {
  class StudioProductionServerConflictError extends Error {
    constructor(readonly currentRevision: number) {
      super("conflict");
    }
  }
  return {
    loadStudioServerProductionWorkspace: server.loadWorkspace,
    saveStudioServerProductionWorkspace: server.saveWorkspace,
    listStudioServerReviewLinks: server.listReviewLinks,
    createStudioServerReviewLink: server.createReviewLink,
    revokeStudioServerReviewLink: server.revokeReviewLink,
    loadStudioExternalReview: server.loadExternalReview,
    addStudioExternalReviewFeedback: server.addExternalFeedback,
    StudioProductionServerConflictError,
  };
});

function historyFor(workId: string, currentRevision: number): StudioServerRevisionState {
  return {
    workId,
    currentRevision,
    revisions: [{ revision: 1, restoredFromRevision: null, createdAt: "2026-09-06T00:00:00Z" }],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  roleWorkspace.collaborationMode = "solo";
  database.kvGet.mockResolvedValue(null);
  database.kvSet.mockResolvedValue(undefined);
  server.loadWorkspace.mockImplementation(async (workId: string) => {
    const document = createEmptyProductionWorkspace(`work:${workId}`);
    return {
      workId,
      revision: document.revision,
      updatedAt: document.updatedAt,
      capabilities: {
        view: true,
        edit: true,
        manageLinks: true,
        manageRoles: true,
        approve: true,
        publish: true,
      },
      document,
    };
  });
  server.listReviewLinks.mockResolvedValue([]);
  server.loadRevisions.mockReset().mockResolvedValue(historyFor("chapter-1", 3));
  server.restoreRevision.mockReset();
});
afterEach(cleanup);

function mount(path: string, surface: StudioProductionSurface = "share") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <StudioProductionHubPage surface={surface} onOpenStudio={vi.fn()} />
    </MemoryRouter>,
  );
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

describe("production scope at the actual React page", () => {
  it.each(["work", "remix"])("loads %s query identity and retains every destination", async (kind) => {
    mount(`/studio/share?scope=${kind}%3Achapter-1`);
    await screen.findByText(kind === "work" ? "팀에 저장됨" : "이 기기에 저장됨");
    if (kind === "work") {
      expect(server.loadWorkspace).toHaveBeenCalledWith("chapter-1");
      expect(database.kvGet).not.toHaveBeenCalled();
    } else {
      expect(database.kvGet).toHaveBeenCalledWith(
        "studio-production-command-center-v1",
        "remix:chapter-1",
      );
      expect(server.loadWorkspace).not.toHaveBeenCalled();
    }
    expect(screen.getByRole("link", { name: "원고 열기" }).getAttribute("href")).toBe(
      `/studio/${kind}/chapter-1/canvas`,
    );
    expect(screen.getByRole("link", { name: "할 일" }).getAttribute("href")).toBe(
      `/studio/projects?scope=${kind}%3Achapter-1`,
    );
    if (kind === "work") {
      expect(screen.getByRole("link", { name: "참여" }).getAttribute("href")).toBe(
        "/studio/join?scope=work%3Achapter-1",
      );
      expect(document.querySelector("[data-collaboration-level]")?.getAttribute("data-collaboration-level")).toBe(
        "lightweight",
      );
    } else {
      expect(screen.queryByRole("link", { name: "참여" })).toBeNull();
      expect(document.querySelector("[data-collaboration-level]")?.getAttribute("data-collaboration-level")).toBe(
        "solo",
      );
    }
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it.each(["scope=work%3Aa&scope=work%3Ab", "scope=work%3A..", "scope=work%3Aa&id=b"])(
    "does not read or overwrite any draft for invalid scope %s",
    async (search) => {
      mount(`/studio/share?${search}`);
      expect(screen.getByRole("alert").textContent).toContain("프로젝트 범위");
      expect(database.kvGet).not.toHaveBeenCalled();
      expect(database.kvSet).not.toHaveBeenCalled();
    },
  );

  it("keys query-only document changes so local edits do not leak across projects", async () => {
    function Harness() {
      const navigate = useNavigate();
      return (
        <>
          <button onClick={() => navigate("/studio/share?scope=remix%3Ab")}>다른 작품</button>
          <StudioProductionHubPage surface="share" onOpenStudio={vi.fn()} />
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={["/studio/share?scope=remix%3Aa"]}>
        <Harness />
      </MemoryRouter>,
    );
    await screen.findByText("이 기기에 저장됨");
    fireEvent.click(screen.getByRole("button", { name: "다른 작품" }));
    await waitFor(() => expect(database.kvGet).toHaveBeenLastCalledWith(
      "studio-production-command-center-v1",
      "remix:b",
    ));
    expect(screen.getByRole("link", { name: "원고 열기" }).getAttribute("href")).toBe(
      "/studio/remix/b/canvas",
    );
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it("shows collaboration chrome for an explicit team preference on a local project", async () => {
    roleWorkspace.collaborationMode = "team";
    mount("/studio/projects?scope=remix%3Ateam-local", "projects");

    await screen.findByText("이 기기에 저장됨");
    expect(document.querySelector("[data-collaboration-level]")?.getAttribute("data-collaboration-level")).toBe(
      "lightweight",
    );
    expect(screen.getByRole("link", { name: "참여" }).getAttribute("href")).toBe(
      "/studio/join?scope=remix%3Ateam-local",
    );
    expect(screen.getByText("참여자")).toBeTruthy();
    expect(document.querySelector("[data-solo-workspace-notice]")).toBeNull();
  });

  it("does not steal typing or IME keyboard events for workspace shortcuts", async () => {
    mount("/studio/share?scope=remix%3Aa");
    await screen.findByText("이 기기에 저장됨");
    const input = screen.getByRole("textbox", { name: "프로젝트 제목" });
    fireEvent.keyDown(input, { key: "1", altKey: true });
    expect(document.querySelector("[data-scope-key]")?.getAttribute("data-scope-key")).toBe("remix:a");
    expect(screen.getByRole("link", { name: "공유" }).getAttribute("aria-current")).toBe("page");
    const event = new KeyboardEvent("keydown", {
      key: "1",
      altKey: true,
      isComposing: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("does not seed fake work or review data into a real work scope", async () => {
    mount("/studio/projects?scope=work%3Achapter-1", "projects");
    await screen.findByText("팀에 저장됨");

    expect(document.querySelector("[data-workspace-mode]")?.getAttribute("data-workspace-mode")).toBe(
      "server-work",
    );
    expect(screen.getByText("등록된 제작 작업이 없어요")).toBeTruthy();
    expect(screen.queryByText("대사와 장면 의도 확정")).toBeNull();
    expect(screen.queryByText("3컷 시선 방향 불일치")).toBeNull();
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it("shows seeded content only for an explicit draft demo", async () => {
    mount("/studio/projects?demo=1", "projects");

    await screen.findByText("샘플 · 저장 안 함");
    expect(document.querySelector("[data-workspace-mode]")?.getAttribute("data-workspace-mode")).toBe(
      "demo",
    );
    expect(screen.getByText("대사와 장면 의도 확정")).toBeTruthy();
    expect(screen.getByRole("link", { name: "검토" }).getAttribute("href")).toBe(
      "/studio/review?demo=1",
    );
    expect(screen.getByRole("link", { name: "공유" }).getAttribute("href")).toBe(
      "/studio/share?demo=1",
    );
    expect(screen.getByRole("link", { name: "참여" }).getAttribute("href")).toBe(
      "/studio/join?demo=1",
    );
    expect(database.kvGet).not.toHaveBeenCalled();
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it("preserves demo mode for Alt-number workspace navigation", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/projects?demo=1"]}>
        <LocationProbe />
        <StudioProductionHubPage surface="projects" onOpenStudio={vi.fn()} />
      </MemoryRouter>,
    );
    await screen.findByText("샘플 · 저장 안 함");

    fireEvent.keyDown(window, { key: "2", altKey: true });
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe(
      "/studio/review?demo=1",
    ));
  });

  it("ignores a demo query for saved work scopes", async () => {
    mount("/studio/projects?scope=work%3Achapter-1&demo=1", "projects");
    await screen.findByText("팀에 저장됨");

    expect(document.querySelector("[data-workspace-mode]")?.getAttribute("data-workspace-mode")).toBe(
      "server-work",
    );
    expect(screen.getByRole("link", { name: "검토" }).getAttribute("href")).toBe(
      "/studio/work/chapter-1/review",
    );
    expect(screen.queryByText("대사와 장면 의도 확정")).toBeNull();
  });

  it("fails closed instead of treating local tokens as share authority", async () => {
    mount("/studio/share?scope=remix%3Achapter-1");
    await screen.findByText("이 기기에 저장됨");

    expect(screen.getByText("이 모드에서는 초대 링크를 만들 수 없어요")).toBeTruthy();
    expect(screen.getByText(/주소를 보내도 다른 사람에게 원고를 볼 권한이 생기지 않아요/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: "검토 메모 열기" }).getAttribute("href")).toBe("/studio/remix/chapter-1/review");
    expect(server.saveWorkspace).not.toHaveBeenCalled();
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it("does not grant membership from an unverified invite parameter", async () => {
    mount("/studio/join?scope=work%3Achapter-1&invite=ts-local-token", "join");
    await screen.findByText("팀에 저장됨");

    expect(screen.getByText("이 링크는 서버에서 검증되지 않았어요")).toBeTruthy();
    expect(screen.getByText(/팀에 추가되지 않았어요/u)).toBeTruthy();
    expect(document.body.textContent).not.toContain("ts-local");
    expect(screen.getByRole("link", { name: "할 일 보기" }).getAttribute("href")).toBe("/studio/projects?scope=work%3Achapter-1");
    expect(server.saveWorkspace).not.toHaveBeenCalled();
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it("keeps corrupt local data untouched and exposes a recovery error", async () => {
    database.kvGet.mockResolvedValueOnce("{corrupt");
    mount("/studio/projects?scope=remix%3Achapter-1", "projects");

    await screen.findByText("손상된 값을 빈 데이터로 덮어쓰지 않았어요.");
    expect(screen.getByRole("alert").textContent).toContain("안전하게 열지 못했어요");
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it.each([
    ["projects", "원고 협업"],
    ["review", "검수와 수정"],
    ["versions", "변경 기록"],
    ["present", "발표"],
    ["share", "공유"],
    ["join", "참여"],
  ] as const)("renders a single accessible h1 heading for the %s surface", async (surface, expectedHeading) => {
    roleWorkspace.collaborationMode = "team";
    mount(`/studio/${surface}?scope=work%3Achapter-1`, surface);
    await screen.findByText("팀에 저장됨");
    if (surface === "versions") {
      await screen.findByText("r3");
      expect(server.loadRevisions).toHaveBeenCalledWith("work:chapter-1", expect.any(AbortSignal));
    }
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(expectedHeading);
  });

  it("keys and abort-guards demo=1 switches so pending local reads never overwrite demo state", async () => {
    let resolveLocal!: (value: string | null) => void;
    database.kvGet.mockImplementationOnce(() => new Promise((done) => { resolveLocal = done; }));
    function Harness() {
      const location = useLocation();
      const navigate = useNavigate();
      return (
        <>
          <button onClick={() => navigate("/studio/projects?demo=1")}>데모로</button>
          <button onClick={() => navigate("/studio/projects")}>로컬로</button>
          <output data-testid="loc">{`${location.pathname}${location.search}`}</output>
          <StudioProductionHubPage surface="projects" onOpenStudio={vi.fn()} />
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={["/studio/projects"]}>
        <Harness />
      </MemoryRouter>,
    );
    await waitFor(() => expect(database.kvGet).toHaveBeenCalledWith("studio-production-command-center-v1", "draft"));
    fireEvent.click(screen.getByRole("button", { name: "데모로" }));
    await screen.findByText("샘플 · 저장 안 함");

    resolveLocal(JSON.stringify({ ...createEmptyProductionWorkspace("draft"), title: "늦게 도착한 로컬 초안" }));
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toBe("/studio/projects?demo=1"));
    expect((screen.getByRole("textbox", { name: "프로젝트 제목" }) as HTMLInputElement).value).toBe("샘플 웹툰 제작 프로젝트");
    expect(screen.getByText("샘플 · 저장 안 함")).toBeTruthy();

    database.kvGet.mockResolvedValueOnce(JSON.stringify({ ...createEmptyProductionWorkspace("draft"), title: "저장된 로컬 초안" }));
    fireEvent.click(screen.getByRole("button", { name: "로컬로" }));
    await screen.findByText("이 기기에 저장됨");
    expect((screen.getByRole("textbox", { name: "프로젝트 제목" }) as HTMLInputElement).value).toBe("저장된 로컬 초안");
  });
});

describe("서버 원고 버전 요청", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("같은 원고를 연속 조회하면 취소를 무시하고 늦게 온 첫 응답도 버린다", async () => {
    const first = Promise.withResolvers<StudioServerRevisionState>();
    server.loadRevisions.mockReturnValueOnce(first.promise);
    render(<StrictMode><StudioServerVersionsCard scopeKey="work:chapter-1" /></StrictMode>);
    await screen.findByText("r3");
    expect(server.loadRevisions.mock.calls[0]?.[1]?.aborted).toBe(true);
    await act(async () => first.resolve(historyFor("chapter-1", 2)));
    expect(screen.getByText("r3")).toBeTruthy();
    expect(screen.queryByText("r2")).toBeNull();
  });

  it("새로고침 중 원고를 바꾸면 이전 이력과 늦은 오류를 표시하지 않는다", async () => {
    const pending = Promise.withResolvers<StudioServerRevisionState>();
    const view = render(<StudioServerVersionsCard scopeKey="work:chapter-1" />);
    await screen.findByText("r3");
    server.loadRevisions.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(historyFor("chapter-2", 7));
    fireEvent.click(screen.getByRole("button", { name: "새로고침" }));
    expect(screen.queryByRole("button", { name: "서버 복원" })).toBeNull();
    view.rerender(<StudioServerVersionsCard scopeKey="work:chapter-2" />);
    await screen.findByText("r7");
    expect(server.loadRevisions.mock.calls[1]?.[1]?.aborted).toBe(true);
    await act(async () => pending.reject(new Error("이전 원고 오류")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("r7")).toBeTruthy();
    view.rerender(<StudioServerVersionsCard scopeKey="draft" />);
    expect(screen.queryByText("r7")).toBeNull();
    expect(server.loadRevisions).toHaveBeenCalledTimes(3);
  });

  it("복원 도중 닫으면 늦은 성공 응답으로 재조회하지 않는다", async () => {
    vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    const restoring = Promise.withResolvers<number>();
    server.restoreRevision.mockReturnValueOnce(restoring.promise);
    const view = render(<StudioServerVersionsCard scopeKey="work:chapter-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "서버 복원" }));
    expect(screen.getByRole("button", { name: "새로고침" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "서버 복원" })).toHaveProperty("disabled", true);
    view.unmount();
    expect(server.restoreRevision.mock.calls[0]?.[2]?.aborted).toBe(true);
    await act(async () => restoring.resolve(4));
    expect(server.loadRevisions).toHaveBeenCalledTimes(1);
  });

  it("복원 후 재조회 중 계정을 바꾸면 이전 계정의 결과가 권한 오류를 덮지 않는다", async () => {
    vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    const original = getAuthSession();
    const pending = Promise.withResolvers<StudioServerRevisionState>();
    server.restoreRevision.mockResolvedValueOnce(4);
    const view = render(<StudioServerVersionsCard scopeKey="work:chapter-1" />);
    try {
      await screen.findByText("r3");
      server.loadRevisions.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error("소유자만 조회할 수 있어요."));
      fireEvent.click(screen.getByRole("button", { name: "서버 복원" }));
      await waitFor(() => expect(server.loadRevisions).toHaveBeenCalledTimes(2));
      act(() => persistSession({ user: { id: "reader" } }));
      await screen.findByText("소유자만 조회할 수 있어요.");
      expect(server.loadRevisions.mock.calls[1]?.[1]?.aborted).toBe(true);
      await act(async () => pending.resolve(historyFor("chapter-1", 4)));
      expect(screen.getByRole("alert").textContent).toContain("소유자만 조회할 수 있어요.");
      expect(screen.queryByRole("button", { name: "서버 복원" })).toBeNull();
    } finally {
      view.unmount();
      persistSession(original);
    }
  });

  it("복원 권한이 거부되면 이전 복원 대상을 지우고 새로 확인한 이력만 표시한다", async () => {
    vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    server.restoreRevision.mockRejectedValueOnce(new Error("복원 권한이 없어요."));
    render(<StudioServerVersionsCard scopeKey="work:chapter-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "서버 복원" }));
    await screen.findByText("복원 권한이 없어요.");
    expect(screen.queryByText("r3")).toBeNull();
    server.loadRevisions.mockResolvedValueOnce(historyFor("chapter-1", 5));
    fireEvent.click(screen.getByRole("button", { name: "다시 확인" }));
    await screen.findByText("r5");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("복원한 버전이 조회에 반영되기 전에는 같은 복원을 다시 요청할 수 없다", async () => {
    vi.spyOn(globalThis, "confirm").mockReturnValue(true);
    server.restoreRevision.mockResolvedValueOnce(4);
    render(<StudioServerVersionsCard scopeKey="work:chapter-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "서버 복원" }));
    await screen.findByText(/복원은 완료됐지만/);
    expect(screen.queryByRole("button", { name: "서버 복원" })).toBeNull();
    server.loadRevisions.mockResolvedValueOnce(historyFor("chapter-1", 4));
    fireEvent.click(screen.getByRole("button", { name: "다시 확인" }));
    await screen.findByText("r4");
    expect(server.restoreRevision).toHaveBeenCalledTimes(1);
  });
});
