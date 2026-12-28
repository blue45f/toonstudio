// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STORYWORLD_DEMO_PROJECT } from "../studio-storyworld-causality";
import { StudioReverseWorldviewPanel } from "./StudioReverseWorldviewPanel";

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
  afterEach(() => {
    cleanup();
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
});
