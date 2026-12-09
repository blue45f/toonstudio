// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as authSession from "@/domains/auth/public/session/auth-session-state";

import type { FreshIdeasThreeCutStoryboardPacket } from "./fresh-ideas-storyboard-seed-packet";

import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";
import * as streaming from "./fresh-ideas-streaming-cloud-bridge";
import { expandLensToChannelDraft } from "./fresh-ideas-channels-localization";
import * as canvasHandoff from "../lettering/studio-pending-script-seed";
import * as motionHandoff from "./fresh-ideas-timeline-audio-bridge";
import * as channelHandoff from "./fresh-ideas-channel-motion-bridge";
import * as scenarioHandoff from "./fresh-ideas-scenario-node-bridge";
import * as guideHandoff from "../ai/studio-comfy-lineart-guide-bridge";
import { freshIdeasIdeaBank } from "./fresh-ideas-idea-bank-repository";

const { database } = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    database: {
      kvGet: vi.fn(async (namespace: string, key: string) => store.get(`${namespace}/${key}`) ?? null),
      kvSet: vi.fn(async (namespace: string, key: string, raw: string) => {
        store.set(`${namespace}/${key}`, raw);
      }),
      reset: () => {
        store.clear();
      },
    },
  };
});
vi.mock("../studio-local-database-runtime", () => ({ acquireStudioLocalDatabase: async () => database }));
beforeEach(() => {
  window.localStorage.clear();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("StudioFreshIdeasV2WorkbenchCard (@unslop 9-pass UI v2.2)", () => {
  it("renders 100/100 badge, supports cold-start/multi-source drawer, contrarian modes, 9 extended lenses, streaming, OSMU, and Idea Bank status switching", async () => {
    const onStatusChange = vi.fn();
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="로판 연회 × 던전 귀환 3D 룩데브"
        sourceSummaryKo="주간 70컷 중 45%를 3D 배경으로 처리하며 선굵기 락인으로 검수 반려율을 줄인다."
        sourceMetricsSummaryKo="주당 19.9시간 절감 · 대비율 2.45:1"
        onStatusChange={onStatusChange}
      />,
    );

    const badge = screen.getByTestId("fresh-ideas-v2-capability-badge");
    expect(badge.textContent).toContain("100/100 규격");
    expect(badge.textContent).toContain("Unslop 100점");

    const root = screen.getByTestId("studio-fresh-ideas-v2-workbench");
    expect(root.textContent).not.toMatch(/[🔥📖📊✅🎯💡✨]/u);

    // Open multi-source & pre-lens deconstruction drawer, test Cold-Start & trigger router
    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    expect(screen.getByTestId("fresh-ideas-deconstruction-summary")).toBeTruthy();
    fireEvent.change(screen.getByTestId("fresh-ideas-trigger-input"), {
      target: { value: "이 문서 TL;DR 요약만 해줘" },
    });
    expect(screen.getByTestId("fresh-ideas-trigger-route-readout").textContent).toContain(
      "일반 요약 라우팅",
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-cold-start-workspace-doc"));
    fireEvent.click(screen.getByTestId("fresh-ideas-blindspot-legal-ip-risk"));

    // Contrarian 3-mode switcher on Lens 01
    fireEvent.click(screen.getByTestId("fresh-ideas-contrarian-conditional-nuance"));
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).toContain("경계선");

    // Toggle Cross-Labs unified remix
    fireEvent.click(screen.getByTestId("fresh-ideas-toggle-cross-labs"));
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).toContain(
      "3대 랩스 통합 리믹스",
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-toggle-cross-labs"));

    // Select an extended lens (07 failure-autopsy) and append/swap
    fireEvent.change(screen.getByTestId("fresh-ideas-extended-lens-select"), {
      target: { value: "failure-autopsy" },
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-toggle-extended-lens"));
    expect(screen.getByTestId("fresh-ideas-v2-lens-07")).toBeTruthy();

    // Switch to Mode B, test speech register lock, dual preview 3-line cut, 60s Shorts, and streaming
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.change(screen.getByTestId("fresh-ideas-register-select"), {
      target: { value: "haera" },
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-channel-default-dual-preview"));
    expect(screen.getByTestId("fresh-ideas-dual-three-line-cut")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-channel-shorts-reels-60s"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("fresh-ideas-stream-output").textContent).toContain("100%");
    });

    // Switch to Mode C, test OSMU tabs, save 5 rows to Idea Bank, update status, and export CSV
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-osmu-newsletter"));
    fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("5건"));

    const statusSelects = screen.getAllByLabelText(/진행 상태/u);
    expect(statusSelects.length).toBeGreaterThanOrEqual(1);
    fireEvent.change(statusSelects[0]!, { target: { value: "Published" } });
    await waitFor(() => expect((statusSelects[0] as HTMLSelectElement).value).toBe("Published"));

    fireEvent.click(screen.getByTestId("fresh-ideas-export-csv-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("fresh-ideas-export-notice").textContent).toContain("CSV");
    });
    expect(onStatusChange).toHaveBeenCalled();
  });

  it("shows [측정 필요] without fabricating mock scores when crossLabsEnvelope is omitted, and uses real telemetry when injected", async () => {
    const onExportStorySeed = vi.fn();
    const { rerender } = render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="침수 도서관 1화 기획"
        sourceSummaryKo="서연이 침수 도서관 문턱에서 편지를 줍고 등불지기 길드의 규칙과 충돌한다."
        onExportStorySeed={onExportStorySeed}
      />,
    );

    // Without crossLabsEnvelope: toggling cross-labs shows [측정 필요] and no fake scores
    fireEvent.click(screen.getByTestId("fresh-ideas-toggle-cross-labs"));
    expect(screen.getByTestId("fresh-ideas-cross-labs-status-badge").textContent).toContain(
      "[측정 필요]",
    );
    expect(screen.getByTestId("fresh-ideas-cross-labs-measurement-needed").textContent).toContain(
      "임의 점수를 생성하지 않았어요",
    );
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).not.toContain("94.2");
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).not.toContain("97.3");
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).not.toContain("96.9");
    expect(screen.getByTestId("fresh-ideas-v2-capability-badge").textContent).toContain(
      "Unslop 100점",
    );

    // With real crossLabsEnvelope injected: synthesizes from measured telemetry
    rerender(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="침수 도서관 1화 기획"
        sourceSummaryKo="서연이 침수 도서관 문턱에서 편지를 줍고 등불지기 길드의 규칙과 충돌한다."
        crossLabsEnvelope={{
          schemaVersion: 2,
          episodeTitleKo: "침수 도서관 실측 통합",
          bg3d: {
            overallScore100: 88.0,
            weeklyHoursSaved: 12.0,
            contrastRatio: 2.1,
            lineThicknessPx: 1.2,
          },
          brushLab: {
            overallScore100: 91.0,
            taperSharpness100: 90.0,
            averageStrokePx: 3.8,
            presetNameKo: "정밀 잉크펜",
          },
          characterLab: {
            overallScore100: 89.0,
            turnaroundScore100: 88.5,
            faceSdfScore100: 92.0,
            outlineWidthMm: 2.8,
          },
        }}
        onExportStorySeed={onExportStorySeed}
      />,
    );

    expect(screen.queryByTestId("fresh-ideas-cross-labs-measurement-needed")).toBeNull();
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).toContain("89.3점");

    // Mode C: export story cut seed button invokes callback and updates notice
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    const exportBtn = screen.getByTestId("fresh-ideas-export-story-seed-btn");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(onExportStorySeed).toHaveBeenCalledTimes(1);
    });
    const exported = onExportStorySeed.mock.calls[0]?.[0];
    expect(exported.cutSeed.cuts.length).toBeGreaterThanOrEqual(4);
    expect(exported.livingSpecSeed.goalKo.length).toBeGreaterThan(5);
    expect(screen.getByTestId("fresh-ideas-export-notice").textContent).toContain(
      "스토리 컷 시드",
    );
  });

  it("저장 실패를 완료로 표시하거나 저장 건수를 늘리지 않는다", async () => {
    database.kvSet.mockRejectedValueOnce(new Error("디스크 쓰기 거부"));
    const onStatusChange = vi.fn();
    render(<StudioFreshIdeasV2WorkbenchCard sourceTitle="작업 소재" sourceSummaryKo="새 초안" onStatusChange={onStatusChange} />);
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
    expect(await screen.findByText(/아이디어 뱅크에 저장하지 못했어요/u)).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("0건");
    expect(onStatusChange.mock.calls.flat()).not.toContainEqual(expect.stringContaining("뱅크 저장 완료"));
  });

  it("마운트 즉시 아이디어 뱅크 건수를 동기화하고, Unslop 1클릭 자동 정제·방향키 탐색·대표 제목 선택 복사·40/60 결합 복사를 수행한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await database.kvSet(
      "studio-fresh-ideas-bank-v12",
      "records-v1",
      JSON.stringify({
        legacyImported: false,
        records: [
          {
            id: "seed-existing-1",
            savedAtIso: "2026-12-05T00:00:00Z",
            dateIso: "2026-12-05",
            lensId: "01-contrarian-take",
            sourceTitleAndUrl: "침수 도서관 (https://example.com/source_(2))",
            headlineKo: "선굵기 락인으로 반려율을 절반으로 낮춘 기준선",
            targetPersonaAndChannel: "창작자 · linkedin-kr",
            effortTagKo: "30분",
            draftStatus: "Published",
          },
          {
            id: "seed-existing-2",
            savedAtIso: "2026-12-05T00:01:00Z",
            dateIso: "2026-12-05",
            lensId: "02-personal-story-hook",
            sourceTitleAndUrl: "침수 도서관",
            headlineKo: "마감 직전 12컷 재출력 마찰을 멈춘 현장 규칙",
            targetPersonaAndChannel: "창작자 · linkedin-kr",
            effortTagKo: "45분",
            draftStatus: "Seed",
          },
        ],
      }),
    );

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="침수 도서관 2화 연출"
        sourceSummaryKo="주간 70컷 중 3D 배경 45% 구간의 선굵기 기준선을 잠가 검수 반려율을 줄인다."
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("2건");
    });

    const lens01 = screen.getByTestId("fresh-ideas-v2-lens-01");
    lens01.focus();
    fireEvent.keyDown(lens01, { key: "ArrowRight" });
    const lens02 = screen.getByTestId("fresh-ideas-v2-lens-02");
    expect(document.activeElement).toBe(lens02);
    expect(lens02.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.change(screen.getByTestId("fresh-ideas-source-content-input"), {
      target: { value: "혁신적인 게임 체인저 방식입니다! 수치는 [TBD] 상태입니다!" },
    });
    expect(screen.getByTestId("fresh-ideas-audit-violations")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-auto-unslop-btn"));
    expect(screen.queryByTestId("fresh-ideas-audit-violations")).toBeNull();

    const modeATab = screen.getByTestId("fresh-ideas-mode-mode-a-5-lens");
    modeATab.focus();
    fireEvent.keyDown(modeATab, { key: "ArrowRight" });
    expect(screen.getByTestId("fresh-ideas-mode-b-panel")).toBeTruthy();

    const directHeadlineBtn = screen.getByTestId("fresh-ideas-headline-variant-directThesisKo");
    directHeadlineBtn.focus();
    fireEvent.keyDown(directHeadlineBtn, { key: "ArrowRight" });
    const questionHeadlineBtn = screen.getByTestId("fresh-ideas-headline-variant-tensionQuestionKo");
    expect(document.activeElement).toBe(questionHeadlineBtn);
    expect(questionHeadlineBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-mode-b-btn"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("왜")));

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-fusion-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-osmu-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-docs-btn"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("## 40/60 하이브리드 결합")));
    fireEvent.click(screen.getByTestId("fresh-ideas-bank-recall-source-seed-existing-1"));
    expect(screen.getByTestId("fresh-ideas-mode-mode-a-5-lens").getAttribute("aria-selected")).toBe("true");
    expect((screen.getByTestId("fresh-ideas-source-title-input") as HTMLInputElement).value).toBe("침수 도서관");
    expect((screen.getByTestId("fresh-ideas-source-url-input") as HTMLInputElement).value).toBe("https://example.com/source_(2)");
    expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("2건");
    fireEvent.click(screen.getByRole("button", { name: "이전 출처로 돌아가기" }));
    expect((screen.getByTestId("fresh-ideas-source-url-input") as HTMLInputElement).value).not.toBe("https://example.com/source_(2)");
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-bank-delete-seed-existing-2"));
    await waitFor(() => {
      expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("1건");
    });
  });

  it("supports Mode C 40/60 hybrid promotion to Mode B & 4-cut storyboard, live de-identification, and team banned phrases", async () => {
    const onCreateStoryboardSeedPacket = vi.fn<(packet: FreshIdeasThreeCutStoryboardPacket) => void>();
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="알파고객사 3D 배경 계약 노트"
        sourceSummaryKo="알파고객사와 12,000,000원 규모 시범 프로젝트에서 manager@example.test 담당자가 선굵기 기준선을 합의했다."
        onCreateStoryboardSeedPacket={onCreateStoryboardSeedPacket}
      />,
    );

    // Switch to 4-cut mode in Mode A
    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    expect(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn").textContent).toContain(
      "4컷 콘티 초안 패킷 생성",
    );

    // Mode C -> promote 40/60 hybrid (01 + 03) directly to Storyboard Seed Packet (4 cuts)
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-promote-hybrid-storyboard-btn"));

    await waitFor(() => expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(1));
    const hybridPacket = onCreateStoryboardSeedPacket.mock.calls[0]?.[0];
    if (!hybridPacket) throw new Error("결합 콘티 패킷이 생성되지 않았어요.");
    expect(hybridPacket.isHybrid4060).toBe(true);
    expect(hybridPacket.cutCountOption).toBe(4);
    expect(hybridPacket.cuts).toHaveLength(4);
    expect(hybridPacket.lensIndexTag).toBe("01+03");
    expect(hybridPacket.allCutsMobileLegible).toBe(true);
    expect(screen.getByTestId("fresh-ideas-v3-storyboard-cut-4")).toBeTruthy();

    // Mode C -> promote 40/60 hybrid to Mode B channel draft, test De-identification & Team Banned Phrases
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-promote-hybrid-mode-b-btn"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel").textContent).toContain("알파고객사");

    fireEvent.click(screen.getByTestId("fresh-ideas-privacy-mask-toggle"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel").textContent).toContain("국내 중견 파트너사");
    expect(screen.getByTestId("fresh-ideas-mode-b-panel").textContent).not.toContain("알파고객사");

    fireEvent.change(screen.getByTestId("fresh-ideas-banned-phrase-input"), {
      target: { value: "기준선" },
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-add-banned-phrase-btn"));
    expect(screen.getByTestId("fresh-ideas-audit-violations").textContent).toContain("기준선");
    expect(screen.getByTestId("fresh-ideas-v2-capability-badge").textContent).not.toContain(
      "Unslop 100점",
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-remove-banned-기준선"));
    expect(screen.queryByTestId("fresh-ideas-audit-violations")).toBeNull();
  });
});

function actionGate() {
  let resolve: () => void = () => { throw new Error("작업 대기 fixture가 준비되지 않았어요."); };
  const promise = new Promise<void>((accept) => { resolve = accept; });
  return { promise, resolve };
}

describe("Fresh Ideas 원고 읽기 권위와 실제 action 경계", () => {
  it.each([new Error("공급자 503 응답"), { message: "다른 realm의 네트워크 실패" }])("유효한 요청의 실패 %s를 화면에 표시하고 기존 응답 보존·명시 재시도를 허용한다", async (cause) => {
    let requestCount = 0; const status = vi.fn();
    const stream = vi.spyOn(streaming, "streamFreshIdeasRemixDraft").mockImplementation(async function* (request): ReturnType<typeof streaming.streamFreshIdeasRemixDraft> {
      requestCount += 1;
      if (requestCount === 2) throw cause;
      const finalText = requestCount === 1 ? "확인된 기존 응답" : "명시 재시도 성공 응답";
      yield { stage: "complete", deltaText: finalText, accumulatedText: finalText, progressPct: 100, source: "cloud-sse" };
      return { completed: true, cancelled: false, source: "cloud-sse", finalText, chunkCount: 1, draft: expandLensToChannelDraft(request.lens, request.channelId) };
    });
    render(<StudioFreshIdeasV2WorkbenchCard targetWorkId="authority-visible-error" sourceTitle="현재 원고" sourceSummaryKo="기존 응답을 보존한다." onStatusChange={status} />);
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-stream-output").textContent).toContain("확인된 기존 응답"));
    await waitFor(() => expect(screen.getByTestId<HTMLButtonElement>("fresh-ideas-stream-btn").disabled).toBe(false));
    status.mockClear(); fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    expect((await screen.findByRole("alert")).textContent).toContain(cause.message);
    expect(screen.getByTestId("fresh-ideas-stream-output").textContent).toContain("확인된 기존 응답");
    expect(status.mock.calls.flat().some((value) => String(value).includes("스트리밍 초안 완료"))).toBe(false);
    fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-stream-output").textContent).toContain("명시 재시도 성공 응답"));
    expect(screen.queryByRole("alert")).toBeNull(); expect(stream).toHaveBeenCalledTimes(3);
  });

  it("React 렌더 전 계정이 바뀌면 활성 상태의 실제 유료 스트림 handler도 시작하지 않는다", async () => {
    let ownerId: string | null = null;
    vi.spyOn(authSession, "getAuthUserId").mockImplementation(() => ownerId);
    const stream = vi.spyOn(streaming, "streamFreshIdeasRemixDraft"); const status = vi.fn();
    render(<StudioFreshIdeasV2WorkbenchCard targetWorkId="authority-account" sourceTitle="현재 원고" sourceSummaryKo="기존에 선택한 원고" onStatusChange={status} />);
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    const button = screen.getByTestId<HTMLButtonElement>("fresh-ideas-stream-btn"); expect(button.disabled).toBe(false);
    status.mockClear(); ownerId = "another-owner";
    fireEvent.click(button);
    await act(async () => { await Promise.resolve(); });
    expect(stream).not.toHaveBeenCalled(); expect(status).not.toHaveBeenCalled();
  });

  it("DOM은 활성 상태여도 현재 원고 권위가 없으면 생성·저장·하위 인계 handler가 실행되지 않고 기존 패킷을 유지한다", async () => {
    let ready = true;
    const source = () => ready ? () => ready : null;
    const exported = vi.fn(); const created = vi.fn();
    const stream = vi.spyOn(streaming, "streamFreshIdeasRemixDraft");
    const append = vi.spyOn(freshIdeasIdeaBank, "append");
    const writeSpies = [vi.spyOn(canvasHandoff, "stagePendingStudioScriptSeed"), vi.spyOn(motionHandoff, "stagePendingMotionTimelineSeed"),
      vi.spyOn(channelHandoff, "stagePendingMotionChannelSeed"), vi.spyOn(scenarioHandoff, "stagePendingScenarioGraphFromStoryboard"), vi.spyOn(guideHandoff, "stageStudioComfyLineartGuide")];
    render(<StudioFreshIdeasV2WorkbenchCard targetWorkId="authority-project" sourceTitle="기존 원본" sourceSummaryKo="도서관의 단서를 발견한다." captureSourceAuthority={source} onExportStorySeed={exported} onCreateStoryboardSeedPacket={created} />);
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    await waitFor(() => expect(created).toHaveBeenCalledOnce());
    const original = JSON.stringify(created.mock.calls[0]?.[0]);
    // disabled/inert를 사용하지 않는다. 최신 권위 ref만 바꾼 뒤 실제 handler를 직접 호출한다.
    ready = false;
    expect(screen.getByTestId<HTMLButtonElement>("fresh-ideas-v3-generate-storyboard-btn").disabled).toBe(false);
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    for (const id of ["fresh-ideas-stage-canvas-seed-btn", "fresh-ideas-stage-motion-timeline-btn", "fresh-ideas-stage-scenario-node-btn"]) fireEvent.click(screen.getByTestId(id));
    fireEvent.click(screen.getByTestId("fresh-ideas-send-safezone-guide-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-b-stage-motion-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
      fireEvent.click(screen.getByTestId("fresh-ideas-export-story-seed-btn"));
      await Promise.resolve();
    });
    expect(stream).not.toHaveBeenCalled(); expect(append).not.toHaveBeenCalled(); expect(exported).not.toHaveBeenCalled();
    for (const write of writeSpies) expect(write).not.toHaveBeenCalled();
    expect(created).toHaveBeenCalledOnce(); expect(JSON.stringify(created.mock.calls[0]?.[0])).toBe(original);
  });

  it.each(["원고 실패·재시도", "동일 계정 재로그인"])("시작 후 %s로 세대가 바뀌면 ready가 돌아와도 늦은 생성 응답·완료 문구를 반영하지 않는다", async (boundary) => {
    let generation = 1; let ready = true; const delayed = actionGate(); let signal: AbortSignal | undefined;
    let revision = 30;
    vi.spyOn(authSession, "getAuthSessionRevision").mockImplementation(() => revision);
    const source = () => { if (!ready) return null; const expected = generation; return () => ready && generation === expected; };
    const status = vi.fn();
    const stream = vi.spyOn(streaming, "streamFreshIdeasRemixDraft").mockImplementation(async function* (request): ReturnType<typeof streaming.streamFreshIdeasRemixDraft> {
      signal = request.signal;
      yield { stage: "body", deltaText: "보존할 응답", accumulatedText: "이미 확인한 보존할 응답", progressPct: 30, source: "cloud-sse" };
      await delayed.promise;
      yield { stage: "complete", deltaText: "늦은 응답", accumulatedText: "재시도 이전의 늦은 응답", progressPct: 100, source: "cloud-sse" };
      return { completed: true, cancelled: false, source: "cloud-sse", finalText: "재시도 이전의 늦은 응답", chunkCount: 2, draft: expandLensToChannelDraft(request.lens, request.channelId) };
    });
    render(<StudioFreshIdeasV2WorkbenchCard targetWorkId="authority-retry" sourceTitle="보존할 원고" sourceSummaryKo="현재 원고의 초안" captureSourceAuthority={source} onStatusChange={status} />);
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-stream-output").textContent).toContain("이미 확인한 보존할 응답"));
    if (boundary === "원고 실패·재시도") { ready = false; generation += 1; ready = true; }
    else revision += 1;
    await act(async () => { delayed.resolve(); await delayed.promise; });
    expect(stream).toHaveBeenCalledOnce(); expect(signal?.aborted).toBe(true);
    expect(screen.getByTestId("fresh-ideas-stream-output").textContent).toContain("이미 확인한 보존할 응답");
    expect(screen.getByTestId("fresh-ideas-stream-output").textContent).not.toContain("재시도 이전의 늦은 응답");
    expect(status.mock.calls.flat().some((value) => String(value).includes("스트리밍 초안 완료"))).toBe(false);
  });
});
