// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STORYWORLD_DEMO_PROJECT } from "../studio-storyworld-causality";
import {
  REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT,
  clearAllReverseWorldviewReports,
  loadReverseWorldviewReport,
  type ReverseWorldviewReportUpdatedDetail,
} from "./reverse-worldview-report-store";
import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";
import { analyzeReverseWorldview } from "./reverse-style-dna-extractor";
import { StudioReverseOrgSyncBar } from "./StudioReverseOrgSyncBar";
import {
  MAX_REVERSE_UPLOAD_FILES,
  MAX_REVERSE_UPLOAD_FILE_BYTES,
  MAX_REVERSE_UPLOAD_TOTAL_BYTES,
  StudioReverseWorldviewPanel,
} from "./StudioReverseWorldviewPanel";

const aiMock = vi.hoisted(() => ({ enrich: vi.fn() }));
vi.mock("./reverse-worldview-ai-enricher", () => ({
  enrichReverseWorldviewWithAi: aiMock.enrich,
}));

const SAMPLE = `
1화: 옥상 약속
장소: 학교 옥상
컷 1 [클로즈업]
서준: "열쇠는 왜 숨긴 거야?"
유나: "선배, 비밀이니까 아직 기다려 주세요."
[소품: 열쇠]

2화: 드러난 진실
장소: 학교 옥상
컷 1 [와이드샷]
서준: "열쇠의 정체가 여기서 드러났어!"
유나: "네, 이제 말씀드릴게요."
[소품: 열쇠]
`.trim();

describe("StudioReverseWorldviewPanel", () => {
  it("타임라인에서 단서와 회수 후보의 회차와 컷을 함께 확인하고 원고는 유지한다", () => {
    const onApplyProject = vi.fn();
    render(<StudioReverseWorldviewPanel onApplyProject={onApplyProject} project={STORYWORLD_DEMO_PROJECT} />);
    const text = "8화\n1컷\n소리: 편지의 주인은 누구지?\n10화\n1컷\n2컷 채린: 편지의 비밀이 드러났다.";
    const input = screen.getByLabelText("역분석할 연재 회차 원고");
    fireEvent.change(input, { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "역분석 실행 (₩0 온디바이스)" }));
    fireEvent.click(screen.getByRole("tab", { name: "타임라인·복선" }));
    const evidence = screen.getByRole("list", { name: "편지 근거" });
    expect(evidence.textContent).toContain("8화 1컷 · 단서");
    expect(evidence.textContent).toContain("10화 2컷 · 회수 후보");
    expect(evidence.textContent).toContain("편지의 주인은 누구지?");
    expect(evidence.textContent).toContain("편지의 비밀이 드러났다.");
    expect(screen.getByLabelText<HTMLTextAreaElement>("역분석할 연재 회차 원고").value).toBe(text);
    expect(aiMock.enrich).not.toHaveBeenCalled();
    expect(onApplyProject).not.toHaveBeenCalled();
  });

  afterEach(() => {
    cleanup();
    clearAllReverseWorldviewReports();
    aiMock.enrich.mockReset();
    vi.restoreAllMocks();
  });

  it("텍스트 역분석 후 4개 탭, SVG 관계망, 병합 콜백, AI 선택 보강이 정상 동작한다", async () => {
    const onApplyProject = vi.fn();
    render(
      <StudioReverseWorldviewPanel
        onApplyProject={onApplyProject}
        project={STORYWORLD_DEMO_PROJECT}
      />,
    );

    const textarea = screen.getByLabelText("역분석할 연재 회차 원고");
    fireEvent.change(textarea, { target: { value: SAMPLE } });
    fireEvent.click(screen.getByRole("button", { name: "역분석 실행 (₩0 온디바이스)" }));

    expect(screen.getByRole("img", { name: "인물 동시 출현 관계망 그래프" })).toBeTruthy();
    expect(screen.getAllByText("실측").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("tab", { name: "타임라인·복선" }));
    expect(screen.getByText(/복선·미회수 떡밥 후보/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "말투 지문" }));
    expect(screen.getByText(/반말/)).toBeTruthy();
    expect(screen.getByText(/존댓말/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "연출 DNA·로케이션" }));
    expect(screen.getByText("다음 화 콘티 프롬프트 지침")).toBeTruthy();
    expect(screen.getAllByText(/학교 옥상/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "스토리월드에 병합" }));
    expect(onApplyProject).toHaveBeenCalledTimes(1);

    aiMock.enrich.mockResolvedValue({
      ok: true,
      enrichment: {
        providerLabel: "ToonStudio 자동 AI",
        model: "mock-model",
        redactedCount: 0,
        candidates: [
          {
            id: "ai-candidate-1",
            category: "branch-seed",
            title: "옥상 협상 분기",
            summary: "열쇠 공개 여부를 다음 화 갈림길로 삼아 보세요.",
            basedOnEpisodes: [2],
            basis: "inferred",
            source: "ai-candidate",
          },
        ],
        disclaimer: "AI 추정 후보예요.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "AI 심층 해석(선택)" }));
    await waitFor(() => expect(screen.getByText("옥상 협상 분기")).toBeTruthy());
  });

  it("이전 AI 결과가 새 분석 결과와 새 요청의 작업 상태를 덮지 못한다", async () => {
    let finishOld!: (value: unknown) => void;
    let finishNew!: (value: unknown) => void;
    aiMock.enrich.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    aiMock.enrich.mockImplementationOnce(() => new Promise((resolve) => { finishNew = resolve; }));
    const outcome = (title: string) => ({
      ok: true,
      enrichment: {
        providerLabel: "합성 AI", model: "mock", redactedCount: 0, disclaimer: "추정",
        candidates: [{ id: title, category: "branch-seed", title, summary: "합성 후보", basedOnEpisodes: [1], basis: "inferred", source: "ai-candidate" }],
      },
    });
    render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);
    const textarea = screen.getByLabelText("역분석할 연재 회차 원고");
    const analyze = () => fireEvent.click(screen.getByRole("button", { name: "역분석 실행 (₩0 온디바이스)" }));
    fireEvent.change(textarea, { target: { value: SAMPLE } });
    analyze();
    fireEvent.click(screen.getByRole("button", { name: "AI 심층 해석(선택)" }));
    const oldSignal = aiMock.enrich.mock.calls[0]?.[1]?.signal as AbortSignal;
    expect(oldSignal.aborted).toBe(false);

    fireEvent.change(textarea, { target: { value: '1화: 새 이야기\n민지: "새 출발이야!"' } });
    analyze();
    expect(oldSignal.aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "AI 심층 해석(선택)" }));
    const newSignal = aiMock.enrich.mock.calls[1]?.[1]?.signal as AbortSignal;
    await act(async () => { finishOld(outcome("이전 후보")); });
    expect(screen.queryByText("이전 후보")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("요청하는 중");
    expect((screen.getByRole("button", { name: "AI 해석 중…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(newSignal.aborted).toBe(false);
    await act(async () => { finishNew(outcome("새 후보")); });
    expect(screen.getByText("새 후보")).toBeTruthy();
    expect(screen.queryByText("이전 후보")).toBeNull();
  });

  it.each(["clear", "switch"] as const)("%s 후 이전 AI 결과를 표시하지 않는다", async (mode) => {
    let finish!: (value: unknown) => void;
    aiMock.enrich.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const { rerender } = render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);
    const textarea = screen.getByLabelText("역분석할 연재 회차 원고");
    fireEvent.change(textarea, { target: { value: SAMPLE } });
    fireEvent.click(screen.getByRole("button", { name: "역분석 실행 (₩0 온디바이스)" }));
    fireEvent.click(screen.getByRole("button", { name: "AI 심층 해석(선택)" }));
    const signal = aiMock.enrich.mock.calls[0]?.[1]?.signal as AbortSignal;
    if (mode === "clear") fireEvent.change(textarea, { target: { value: "" } });
    else rerender(<StudioReverseWorldviewPanel project={{ ...STORYWORLD_DEMO_PROJECT, id: "other-synthetic-project" }} />);
    expect(signal.aborted).toBe(true);
    const status = screen.getByRole("status").textContent;
    await act(async () => { finish({ ok: false, error: "이전 요청 오류" }); });
    expect(screen.getByRole("status").textContent).toBe(status);
    expect(screen.queryByRole("button", { name: "AI 심층 해석(선택)" })).toBeNull();
  });

  it("파일을 읽는 동안 수동으로 적은 원고와 기존 분석 상태를 덮어쓰지 않는다", async () => {
    render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);
    const textarea = screen.getByLabelText("역분석할 연재 회차 원고") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: SAMPLE } });
    fireEvent.click(screen.getByRole("button", { name: "역분석 실행 (₩0 온디바이스)" }));
    let finishFile!: (text: string) => void;
    const file = new File([""], "synthetic.txt", { type: "text/plain" });
    Object.defineProperty(file, "text", { value: () => new Promise<string>((resolve) => { finishFile = resolve; }) });
    fireEvent.change(screen.getByLabelText("역분석 파일 고르기"), { target: { files: [file] } });
    const edited = '1화: 직접 쓴 원고\n민지: "이 내용은 남겨 주세요."';
    fireEvent.change(textarea, { target: { value: edited } });
    const status = screen.getByRole("status").textContent;
    await act(async () => { finishFile('1화: 늦게 도착한 파일\n유나: "이전 파일"'); });
    expect(textarea.value).toBe(edited);
    expect(screen.getByRole("status").textContent).toBe(status);
    expect(screen.getByRole("img", { name: "인물 동시 출현 관계망 그래프" })).toBeTruthy();
  });

  it("현재 스토리월드를 네트워크 없이 바로 역분석할 수 있다", () => {
    render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);
    fireEvent.click(screen.getByRole("button", { name: "현재 스토리월드 역분석" }));
    expect(screen.getByRole("img", { name: "인물 동시 출현 관계망 그래프" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("현재 스토리월드");
  });

  it("다중 JSON·TXT 파일 업로드 시 각 JSON을 개별 파싱해 병합하고 보고서를 자동 저장·전파한다", async () => {
    const events: ReverseWorldviewReportUpdatedDetail[] = [];
    const onUpdate = (event: Event) => {
      events.push((event as CustomEvent<ReverseWorldviewReportUpdatedDetail>).detail);
    };
    window.addEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, onUpdate);

    render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);

    const ep1Json = JSON.stringify([
      {
        episodeNumber: 1,
        title: "옥상 만남",
        rawText: '장소: 학교 옥상\n서준: "열쇠는 왜 숨긴 거야?"\n유나: "선배, 비밀이에요."\n[소품: 열쇠]',
      },
    ]);
    const ep2Json = JSON.stringify({
      episodes: [
        {
          episodeNumber: 2,
          title: "항구 추격",
          text: '장소: 항구 창고\n서준: "열쇠가 여기 있었군."\n유나: "선배, 조심하세요!"\n[소품: 열쇠]',
        },
      ],
    });
    const ep3Txt = '3화: 새벽\n서준: "이제 끝내자."';

    const makeTextFile = (name: string, content: string, type: string) => {
      const file = new File([content], name, { type });
      Object.defineProperty(file, "text", { value: async () => content });
      return file;
    };

    fireEvent.change(screen.getByLabelText("역분석 파일 고르기"), {
      target: {
        files: [
          makeTextFile("ep1.json", ep1Json, "application/json"),
          makeTextFile("ep2.json", ep2Json, "application/json"),
          makeTextFile("ep3.txt", ep3Txt, "text/plain"),
        ],
      },
    });

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("3화");
    });

    window.removeEventListener(REVERSE_WORLDVIEW_REPORT_UPDATED_EVENT, onUpdate);

    const textarea = screen.getByLabelText("역분석할 연재 회차 원고") as HTMLTextAreaElement;
    expect(textarea.value).not.toContain("## ep1");
    expect(textarea.value).not.toContain('"episodeNumber"');
    expect(textarea.value).toContain("1화: 옥상 만남");
    expect(textarea.value).toContain("2화: 항구 추격");
    expect(textarea.value).toContain("3화: 새벽");

    const stored = loadReverseWorldviewReport(STORYWORLD_DEMO_PROJECT.id);
    expect(stored?.episodeCount).toBe(3);
    expect(loadReverseWorldviewReport()?.episodeCount).toBe(3);
    expect(events.some((detail) => detail.scopeKey === STORYWORLD_DEMO_PROJECT.id && detail.report?.episodeCount === 3)).toBe(true);

    // 실시간 설정 가드 탭 인터랙션 확인
    fireEvent.click(screen.getByRole("tab", { name: "실시간 설정 가드" }));
    const guardInput = screen.getByLabelText("실시간 설정 가드 초고 입력");
    fireEvent.change(guardInput, {
      target: { value: '서진: "지금 보고하겠습니다."\n서준: "지금 즉시 보고하겠습니다."' },
    });
    expect(screen.getByTestId("reverse-guardrail-issue-list")).toBeTruthy();
    expect(screen.getByText(/인물 이름 오타 의심/)).toBeTruthy();
    expect(screen.getByText(/말투 어조 이탈/)).toBeTruthy();

    // 심각도 필터 칩 동작 확인
    fireEvent.click(screen.getByRole("button", { name: /^오류 \(/ }));
    expect(screen.getByText(/인물 이름 오타 의심/)).toBeTruthy();
    expect(screen.queryByText(/말투 어조 이탈/)).toBeNull();
  });

  it("조직 서버 동기화 바는 게스트 401 안내와 편집 권한 조직 동기화 결과를 명확히 보여준다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(SAMPLE, "옥상 약속"), {
      projectTitle: "옥상 약속",
    });

    // 1) 게스트 401 폴백 안내
    const guestError = Object.assign(new Error("Unauthorized"), { response: { status: 401 } });
    const { unmount } = render(
      <StudioReverseOrgSyncBar
        deps={{
          listOrganizations: vi.fn().mockRejectedValue(guestError),
        }}
        report={report}
      />,
    );
    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("로그인한 조직 계정");
    });
    unmount();

    // 2) 관리자 권한 조직 동기화 성공
    const worldviewList = Promise.withResolvers<{ worldviews: [] }>();
    const commandOrgWorldview = vi
      .fn()
      .mockResolvedValueOnce({ organizationId: "org-1", worldviewId: "wv-1", revision: 2 })
      .mockResolvedValueOnce({ organizationId: "org-1", worldviewId: "wv-1", revision: 3 });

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
                memberCount: 3,
                pendingInvites: 0,
                linkedWorkspaceCount: 1,
              },
            ],
          }),
          listOrgWorldviews: vi.fn()
            .mockImplementationOnce(() => worldviewList.promise)
            .mockResolvedValue({ worldviews: [] }),
          createOrgWorldview: vi.fn().mockResolvedValue({
            organizationId: "org-1",
            worldviewId: "wv-1",
            revision: 1,
          }),
          getOrgWorldview: vi.fn().mockResolvedValue({
            worldview: {
              id: "wv-1",
              organizationId: "org-1",
              title: "옥상 약속",
              summary: "",
              revision: 1,
              createdBy: "u-1",
              createdAt: "2026-12-01T00:00:00Z",
              updatedAt: "2026-12-01T00:00:00Z",
            },
            myPermission: "approve",
            characters: [],
            links: [],
            changes: [],
          }),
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
          createSharedLibraryPlacement: vi.fn().mockResolvedValue({
            id: "lib-1",
            kind: "template",
            title: "[로케이션] 학교 옥상",
            placement: {
              scope: "organization",
              ownerUserId: "u-1",
              organizationId: "org-1",
              workId: null,
              workspaceId: null,
            },
            revision: 1,
            updatedAt: "2026-12-28T00:00:00Z",
          }),
        }}
        report={report}
      />,
    );

    fireEvent.click(screen.getByText("조직 서버 세계관 · 공용 라이브러리 동기화"));
    const syncButton = () => screen.getByRole("button", { name: "조직 서버에 동기화" }) as HTMLButtonElement;
    await waitFor(() => expect(syncButton().disabled).toBe(true));
    fireEvent.click(syncButton());
    expect(commandOrgWorldview).not.toHaveBeenCalled();
    expect(screen.queryByTestId("reverse-org-sync-result")).toBeNull();

    await act(async () => { worldviewList.resolve({ worldviews: [] }); });
    await waitFor(() => expect(syncButton().disabled).toBe(false));
    fireEvent.click(syncButton());
    await waitFor(() => {
      expect(screen.getByTestId("reverse-org-sync-result").textContent).toContain("리비전 3");
    });
  });

  it("파일 개수·개별 용량·총합 용량 상한을 초과하면 파일을 읽지 않고 경고한다", async () => {
    render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);
    const fileInput = screen.getByLabelText("역분석 파일 고르기");

    const tooMany = Array.from({ length: MAX_REVERSE_UPLOAD_FILES + 1 }, (_, i) => {
      const f = new File(["1화\n서준: \"안녕\""], `ep${i}.txt`, { type: "text/plain" });
      Object.defineProperty(f, "text", { value: vi.fn().mockResolvedValue("x") });
      return f;
    });
    fireEvent.change(fileInput, { target: { files: tooMany } });
    expect(screen.getByTestId("reverse-upload-warnings").textContent).toContain(`${MAX_REVERSE_UPLOAD_FILES}개`);
    expect((tooMany[0] as unknown as { text: ReturnType<typeof vi.fn> }).text).not.toHaveBeenCalled();

    const oversized = new File(["x"], "huge.txt", { type: "text/plain" });
    Object.defineProperty(oversized, "size", { value: MAX_REVERSE_UPLOAD_FILE_BYTES + 1 });
    const readSpy = vi.fn().mockResolvedValue("x");
    Object.defineProperty(oversized, "text", { value: readSpy });
    fireEvent.change(fileInput, { target: { files: [oversized] } });
    expect(screen.getByTestId("reverse-upload-warnings").textContent).toContain("huge.txt");
    expect(readSpy).not.toHaveBeenCalled();

    const totalFiles = Array.from({ length: 5 }, (_, i) => {
      const f = new File(["x"], `part${i}.txt`, { type: "text/plain" });
      Object.defineProperty(f, "size", { value: Math.ceil(MAX_REVERSE_UPLOAD_TOTAL_BYTES / 4) });
      Object.defineProperty(f, "text", { value: vi.fn().mockResolvedValue("x") });
      return f;
    });
    fireEvent.change(fileInput, { target: { files: totalFiles } });
    expect(screen.getByTestId("reverse-upload-warnings").textContent).toContain("총합");
  });

  it("거부된 파일 업로드가 진행 중인 이전 파일 읽기를 무효화한다", async () => {
    render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);
    const fileInput = screen.getByLabelText("역분석 파일 고르기");
    const textarea = screen.getByLabelText("역분석할 연재 회차 원고") as HTMLTextAreaElement;

    const pendingResolve = Promise.withResolvers<string>();
    const pendingFile = new File([""], "slow.txt", { type: "text/plain" });
    Object.defineProperty(pendingFile, "text", { value: () => pendingResolve.promise });
    fireEvent.change(fileInput, { target: { files: [pendingFile] } });

    const oversized = new File(["x"], "huge.txt", { type: "text/plain" });
    Object.defineProperty(oversized, "size", { value: MAX_REVERSE_UPLOAD_FILE_BYTES + 1 });
    Object.defineProperty(oversized, "text", { value: vi.fn().mockResolvedValue("x") });
    fireEvent.change(fileInput, { target: { files: [oversized] } });

    const warningText = screen.getByTestId("reverse-upload-warnings").textContent;
    const statusText = screen.getByRole("status").textContent;
    expect(warningText).toContain("huge.txt");

    await act(async () => {
      pendingResolve.resolve('1화: 늦게 도착한 파일\n서준: "덮어쓰면 안 돼요."');
    });

    expect(screen.getByTestId("reverse-upload-warnings").textContent).toBe(warningText);
    expect(screen.getByRole("status").textContent).toBe(statusText);
    expect(textarea.value).toBe("");
    expect(screen.queryByRole("img", { name: "인물 동시 출현 관계망 그래프" })).toBeNull();

    const pendingReject = Promise.withResolvers<string>();
    const failingFile = new File([""], "slow-fail.txt", { type: "text/plain" });
    Object.defineProperty(failingFile, "text", { value: () => pendingReject.promise });
    fireEvent.change(fileInput, { target: { files: [failingFile] } });

    const tooMany = Array.from({ length: MAX_REVERSE_UPLOAD_FILES + 1 }, (_, i) => {
      const f = new File(["x"], `ep${i}.txt`, { type: "text/plain" });
      Object.defineProperty(f, "text", { value: vi.fn().mockResolvedValue("x") });
      return f;
    });
    fireEvent.change(fileInput, { target: { files: tooMany } });

    const countWarningText = screen.getByTestId("reverse-upload-warnings").textContent;
    const countStatusText = screen.getByRole("status").textContent;
    expect(countWarningText).toContain(`${MAX_REVERSE_UPLOAD_FILES}개`);

    await act(async () => {
      pendingReject.reject(new Error("read failed"));
    });

    expect(screen.getByTestId("reverse-upload-warnings").textContent).toBe(countWarningText);
    expect(screen.getByRole("status").textContent).toBe(countStatusText);
    expect(textarea.value).toBe("");
  });

  it("깨진 .json 업로드 시 일반 원고로 분석하지 않고 경고하며, 저장소 쓰기 실패를 알린다", async () => {
    render(<StudioReverseWorldviewPanel project={STORYWORLD_DEMO_PROJECT} />);
    const brokenFile = new File(["{ broken json"], "broken.json", { type: "application/json" });
    Object.defineProperty(brokenFile, "text", { value: async () => "{ broken json" });
    fireEvent.change(screen.getByLabelText("역분석 파일 고르기"), { target: { files: [brokenFile] } });
    await waitFor(() => {
      expect(screen.getByTestId("reverse-upload-warnings").textContent).toContain("broken.json");
    });
    expect(screen.queryByRole("img", { name: "인물 동시 출현 관계망 그래프" })).toBeNull();

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    fireEvent.change(screen.getByLabelText("역분석할 연재 회차 원고"), { target: { value: SAMPLE } });
    fireEvent.click(screen.getByRole("button", { name: "역분석 실행 (₩0 온디바이스)" }));
    expect(screen.getByRole("status").textContent).toContain("브라우저 저장소");
  });
});
