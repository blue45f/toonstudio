// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioEpisodeStoryPage } from "../StudioEpisodeStoryPage";
import type { EpisodePlanWithSynopsis } from "../studio-episode-synopsis";
import { StudioPlotlineTimeline } from "../StudioPlotlineTimeline";
import { StudioProjectMoodboard } from "../StudioProjectMoodboard";
import { createInitialStudioProjectPlanning } from "../studio-planning-store";
import { defaultPlotlineTracks } from "../studio-plotline-timeline";
import { clearPlotrMemoryStoreForTest, createPlotrDocumentFromTemplate, loadPlotrDocumentSync, savePlotrDocument } from "./story-beat-device-store";
import * as storyDevice from "./story-beat-device-store";
import * as contiClient from "../../project/studio-project-persistence-client";
import * as authSession from "@/domains/auth/public/session/auth-session-state";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import type { StoryImageTrashListing } from "./story-image-trash";
import { PlotrStoryAtelierWorkbench } from "./StoryBeatStoryAtelierWorkbench";
import type { StoryThreeDBlockingState } from "./story-beat-types";

vi.mock("../../workspace/local-database-runtime", () => {
  const store = new Map<string, string>();
  return {
    resetFailedStudioLocalDatabaseOwnership: async () => false,
    acquireStudioLocalDatabase: async () => ({
      asAsyncKeyValueStore: (ns: string) => ({
        get: async (key: string) => store.get(`${ns}/${key}`) ?? null,
        set: async (key: string, value: string) => {
          store.set(`${ns}/${key}`, value);
        },
      }),
    }),
  };
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearPlotrMemoryStoreForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const archivedListing: StoryImageTrashListing = { entries: [], expiredCount: 0, cleanupPending: false };
async function mountGeneratedOriginal(projectId: string) {
  const seed = createPlotrDocumentFromTemplate(projectId, "rofan");
  const first = seed.cuts[0]; if (!first) throw new Error("시험 원고에 컷이 없습니다");
  const original = { ...seed, cuts: [{ ...first, generatedImage: {
    dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9kAAAAASUVORK5CYII=",
    width: 1, height: 1, model: "original-model", prompt: "교체 전 원본", inputFingerprint: "original-input", createdAtIso: "2026-12-09T00:00:00.000Z",
  } }] };
  await savePlotrDocument(original);
  render(<MemoryRouter><PlotrStoryAtelierWorkbench projectId={projectId} /></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
  return original;
}

describe("기기 콘티 복원 후 서버 비교", () => {
  it("기기 저장소 복원 완료 전에는 서버 문서를 읽지 않는다", async () => {
    const projectId = "conti-hydration-before-server";
    const blank = storyDevice.createEmptyPlotrDocument(projectId);
    const local = { ...blank, title: "기기 원고", scenes: [{ id: "s", episodeId: "ep-1", title: "장면", body: "원본", cutNotes: "", orderIndex: 0 }] };
    let finishLoad: (value: typeof local) => void = () => { throw new Error("기기 로드 미시작"); };
    vi.spyOn(storyDevice, "loadPlotrDocument").mockImplementation(() => new Promise((resolve) => { finishLoad = resolve; }));
    vi.spyOn(authSession, "getAuthUserId").mockReturnValue("fixture-owner");
    const load = vi.fn(async () => ({
      ownerId: "fixture-owner", projectId, revision: 2, document: { ...blank, title: "서버 원고" },
      role: "owner", updatedAt: blank.updatedAtIso,
      permissions: { read: true, writeDocuments: true, comment: true, decideReview: true, manageMembers: true, createShareLink: true },
    }));
    const save = vi.fn();
    vi.spyOn(contiClient, "createStudioProjectPersistenceClient").mockReturnValue({ load, save } as unknown as contiClient.StudioProjectPersistenceClient);
    render(<MemoryRouter><PlotrStoryAtelierWorkbench projectId={projectId} /></MemoryRouter>);
    expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("loading");
    expect(load).not.toHaveBeenCalled();
    await act(async () => { finishLoad(local); });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    await waitFor(() => expect(screen.getByRole("button", { name: "내 버전 보관" })).toBeTruthy());
    expect(save).not.toHaveBeenCalled();
  });
});

describe("실제 워크벤치의 원본 보관 후 교체", () => {
  it("30일 원본 보관 응답을 기다린 뒤에만 장르 샘플을 교체한다", async () => {
    let release: (value: StoryImageTrashListing) => void = () => { throw new Error("대기 응답 누락"); };
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const original = await mountGeneratedOriginal("archive-before-template");
    fireEvent.click(screen.getByTestId("plotr-template-thriller"));
    await waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    expect(loadPlotrDocumentSync(original.projectId).cuts[0]?.generatedImage).toEqual(original.cuts[0]?.generatedImage);
    expect(screen.getByTestId("plotr-template-thriller").closest("fieldset")?.disabled).toBe(true);
    await act(async () => { release(archivedListing); });
    await waitFor(() => expect(loadPlotrDocumentSync(original.projectId).templateId).toBe("thriller"));
    expect(archive.mock.calls[0]?.[0]).toEqual({ ownerId: authSession.getAuthUserId() ?? "local", projectId: original.projectId });
    expect(archive.mock.calls[0]?.[1].cuts[0]?.generatedImage).toEqual(original.cuts[0]?.generatedImage);
  });

  it("원본 보관 quota 실패는 실제 원고와 생성 바이트를 유지하고 교체 성공을 표시하지 않는다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockRejectedValue(new DOMException("원본 보관 quota 실패", "QuotaExceededError"));
    const original = await mountGeneratedOriginal("archive-quota-preserves-original");
    fireEvent.click(screen.getByTestId("plotr-template-thriller"));
    await waitFor(() => expect(screen.getByText("원본 보관 quota 실패")).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("plotr-template-thriller").closest("fieldset")?.disabled).toBe(false));
    expect(loadPlotrDocumentSync(original.projectId).cuts[0]?.generatedImage).toEqual(original.cuts[0]?.generatedImage);
    expect(loadPlotrDocumentSync(original.projectId).templateId).toBe("rofan");
    expect(screen.queryByText("이전 콘티를 보관하고 장르 샘플을 적용했어요.")).toBeNull();
  });

  it("보관 중 계정 권한이 바뀌면 React 재렌더 전에도 이전 계정의 결과를 적용하지 않는다", async () => {
    const actor = vi.spyOn(authSession, "getAuthUserId").mockReturnValue(null);
    let release: (value: StoryImageTrashListing) => void = () => { throw new Error("대기 응답 누락"); };
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const original = await mountGeneratedOriginal("archive-account-change");
    fireEvent.click(screen.getByTestId("plotr-template-thriller"));
    await waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    actor.mockReturnValue("new-account");
    await act(async () => { release(archivedListing); });
    await waitFor(() => expect(screen.getByTestId("plotr-template-thriller").closest("fieldset")?.disabled).toBe(false));
    expect(loadPlotrDocumentSync(original.projectId).cuts[0]?.generatedImage).toEqual(original.cuts[0]?.generatedImage);
    expect(loadPlotrDocumentSync(original.projectId).templateId).toBe("rofan");
  });
});

describe("PlotrStoryAtelierWorkbench — 실마운트 · 초보자 플로우 · #227 3대 엔진 통합", () => {
  const blocking: StoryThreeDBlockingState = {
    actors: [
      { id: "actor-a", labelKo: "세레나", x: 110, z: 74 },
      { id: "actor-b", labelKo: "카시안", x: 250, z: 74 },
    ],
    cameraAzimuthDeg: 32,
    cameraElevationDeg: 6,
    focalLengthMm: 50,
  };
  const shiftedBlocking: StoryThreeDBlockingState = {
    ...blocking,
    actors: [{ ...blocking.actors[0], x: 120 }, blocking.actors[1]],
  };

  it.each([
    { label: "이전 컷에 3D 구도 없음", previous: undefined, angle: 32, status: "180° 축 비교 불가" },
    { label: "배우 배치 변경", previous: shiftedBlocking, angle: 32, status: "180° 축 비교 불가" },
    { label: "현재 카메라가 축 위", previous: blocking, angle: 90, status: "180° 축 비교 불가" },
    { label: "같은 반구", previous: blocking, angle: -32, status: "180° 안전 반구" },
    { label: "반대 반구", previous: blocking, angle: 152, status: "180° 축 교차 주의" },
  ])("3D 콘티의 180° 축 상태를 표시한다 ($label)", async ({ label, previous, angle, status }) => {
    const seed = createPlotrDocumentFromTemplate(`proj-plotr-axis-${label}`, "rofan");
    const [firstCut, secondCut] = seed.cuts;
    if (!firstCut || !secondCut) throw new Error("시험 원고의 두 컷이 필요합니다");
    await savePlotrDocument({
      ...seed,
      cuts: [
        { ...firstCut, blocking3d: previous },
        { ...secondCut, locationName: firstCut.locationName, blocking3d: { ...blocking, cameraAzimuthDeg: angle } },
      ],
    });
    render(<MemoryRouter><PlotrStoryAtelierWorkbench projectId={seed.projectId} /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    const secondCard = screen.getByTestId(`plotr-cut-card-${secondCut.id}`);
    fireEvent.click(within(secondCard).getByRole("button", { name: (name) => name.endsWith(secondCut.cameraShot) }));
    expect(secondCard.getAttribute("data-selected")).toBe("true");
    expect(screen.getByTestId("story-3d-axis-status").textContent).toBe(status);
  });

  it("StudioEpisodeStoryPage에서 지연 마운트되어 1클릭 로판 샘플→컷 조립→말풍선→회차 반영까지 동작한다", async () => {
    const planning = createInitialStudioProjectPlanning("proj-plotr-ep");
    const onSavePlan = vi.fn<(plan: EpisodePlanWithSynopsis) => boolean>(() => true);

    render(
      <MemoryRouter>
        <StudioEpisodeStoryPage
          season={planning.season}
          plans={planning.plans}
          onSavePlan={onSavePlan}
          storyboardHrefForEpisode={() => "/studio/p/proj-plotr-ep/doc-1?workspace=storyboard"}
        />
      </MemoryRouter>,
    );

    // 초기에는 간편하게 접혀 있어 첫 화면 복잡도를 늘리지 않는다.
    expect(screen.queryByTestId("plotr-story-atelier-workbench")).toBeNull();
    fireEvent.click(screen.getByTestId("episode-story-plotr-atelier-toggle"));
    await act(async () => { await vi.dynamicImportSettled(); });

    const atelier = await screen.findByTestId("plotr-story-atelier-workbench");
    expect(atelier.getAttribute("data-mode")).toBe("simple");
    await waitFor(() => expect(within(atelier).getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));

    // 1클릭 로판 샘플 시작
    fireEvent.click(within(atelier).getByTestId("plotr-template-rofan"));
    await waitFor(() => expect(within(atelier).getByTestId("plotr-cut-strip-list").children.length).toBeGreaterThanOrEqual(4));
    await waitFor(() => expect(within(atelier).getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false));

    // 빈 컷 일괄 조립 + 말풍선 올리기 + 대사 직접 수정 후 삭제→재적용 보존
    fireEvent.click(within(atelier).getByTestId("plotr-batch-assemble-btn"));
    fireEvent.click(within(atelier).getByTestId("plotr-batch-bubbles-btn"));
    const firstDialogueInput = within(atelier).getAllByTestId(/^plotr-dialogue-input-/)[0] as HTMLInputElement;
    fireEvent.change(firstDialogueInput, { target: { value: "내가 고친 파혼 선언 대사" } });
    fireEvent.click(within(atelier).getByTestId("plotr-clear-bubbles-btn"));
    fireEvent.click(within(atelier).getByTestId("plotr-batch-bubbles-btn"));
    expect((within(atelier).getAllByTestId(/^plotr-dialogue-input-/)[0] as HTMLInputElement).value).toBe(
      "내가 고친 파혼 선언 대사",
    );

    // 글콘티 TXT 내보내기 & 회차 줄거리에 반영
    fireEvent.click(within(atelier).getByTestId("plotr-export-conti-btn"));
    expect(within(atelier).getByTestId("plotr-text-conti-preview").textContent).toContain("유리시계 공작가의 계약");
    fireEvent.click(within(atelier).getByTestId("plotr-apply-episode-plan-btn"));
    expect(onSavePlan).toHaveBeenCalledTimes(1);
    const savedPlan = onSavePlan.mock.calls[0]?.[0];
    expect(savedPlan).toBeDefined();
    expect(savedPlan?.turningPoints.length).toBeGreaterThanOrEqual(4);
  });

  it("간편 화면에서 장면 지도를 바로 열고 선택한 탭에 초점을 둔다", async () => {
    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="scene-map-direct-entry" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    expect(screen.queryByRole("tab", { name: "장면 지도 · 마인드맵" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "장면 지도 열기" }));
    const tab = screen.getByRole("tab", { name: "장면 지도 · 마인드맵" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab);
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(await screen.findByTestId("mindmap-pan-stage")).toBeTruthy();
  });

  it("재마운트 시 작업본이 복원되고, 전문가 모드에서 연속 대본·스냅샷 Diff·폐기 설정 경고가 실시간 동작한다", async () => {
    const projectId = "proj-plotr-persist";
    const { unmount } = render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId={projectId} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await waitFor(() => {
      expect(screen.getByTestId("plotr-cut-strip-list").children.length).toBeGreaterThanOrEqual(4);
    });
    unmount();

    // 재마운트 후에도 같은 작품의 대본과 컷이 그대로 복원되어야 한다.
    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId={projectId} />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect((screen.getByTestId("plotr-script-textarea") as HTMLTextAreaElement).value).toContain("세레나");
    });
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));

    // 전문가 모드 → 연속 대본 · 스냅샷 · Codex 탐지
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));
    fireEvent.click(screen.getByTestId("plotr-expert-tab-scrivenings"));
    await act(async () => { await vi.dynamicImportSettled(); });
    const scrivenings = await screen.findByTestId("plotr-scrivenings-codex-view");

    // 스냅샷 찍고 폐기된 설정('붉은 저주') 언급 시 즉시 경고 발생 + 단어 Diff 표시
    fireEvent.click(within(scrivenings).getByTestId("capture-scene-snapshot-btn"));
    const textarea = within(scrivenings).getByTestId("scrivenings-composite-textarea") as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: `${textarea.value}\n붉은 저주 문장이 추가되었다.` },
    });
    expect(within(scrivenings).getByTestId("codex-retired-warning").textContent).toContain("폐기된 설정");
    fireEvent.click(within(scrivenings).getByRole("button", { name: "연속 대본 반영하기" }));
    expect(within(scrivenings).getByTestId("scrivenings-word-diff").textContent).toContain("+");
  });

  it("StudioPlotlineTimeline에서 이중 지하철 타임라인·지도(#227)를 실마운트해 연재순↔작중순 전환과 JSON Canvas를 실행한다", async () => {
    const planning = createInitialStudioProjectPlanning("proj-subway-mount");
    const tracks = defaultPlotlineTracks([]);
    render(
      <StudioPlotlineTimeline
        season={planning.season}
        plans={planning.plans}
        tracks={tracks}
        cards={[]}
        locations={[{ id: "loc-1", name: "유리온실" }]}
        onCardsChange={() => {}}
      />,
    );

    fireEvent.click(screen.getByTestId("plotline-switch-dual-subway"));
    await act(async () => { await vi.dynamicImportSettled(); });
    const subway = await screen.findByTestId("plotr-dual-subway-timeline");
    fireEvent.click(within(subway).getByTestId("subway-axis-chronological"));
    expect(
      within(subway).getByTestId("subway-axis-chronological").getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("StudioProjectMoodboard에서 자유 공간 스토리보드(#227)를 실마운트해 카드 추가와 하위 보드를 조작한다", async () => {
    render(<StudioProjectMoodboard projectId="proj-spatial-mount" />);
    await screen.findByText("이 기기에 저장됨");

    fireEvent.click(screen.getByTestId("moodboard-toggle-spatial-view"));
    await act(async () => { await vi.dynamicImportSettled(); });
    const spatial = await screen.findByTestId("plotr-spatial-board-view");
    fireEvent.change(within(spatial).getByLabelText("공간 카드 제목"), {
      target: { value: "엔딩 반전 컷" },
    });
    fireEvent.click(within(spatial).getByRole("button", { name: "카드 놓기" }));
    expect(spatial.textContent).toContain("엔딩 반전 컷");
  });

  it("신규 Plotr 모듈 전부 800줄 이하 · OKLCH · 무스피너 · 무금지패턴 · 모션 폴백 가드레일을 준수한다", () => {
    const tsFiles = [
      "story-beat-types.ts",
      "story-beat-genre-template-presets.ts",
      "story-beat-genre-template-presets-extra.ts",
      "story-beat-genre-templates.ts",
      "story-beat-script-cut-engine.ts",
      "story-beat-consistency-and-batch.ts",
      "story-beat-device-store.ts",
      "StoryBeatConsistencyAssetStrip.tsx",
      "StoryBeatTensionAndStylePanel.tsx",
      "StoryBeatDualSubwayTimelineView.tsx",
      "StoryBeatSpatialBoardView.tsx",
      "StoryBeatScriveningsCodexView.tsx",
      "StoryBeatCutStripAndAssetsPane.tsx",
      "StoryBeatStoryAtelierWorkbench.tsx",
    ];
    for (const name of tsFiles) {
      const src = readFileSync(resolve(__dirname, name), "utf8");
      expect(src.split("\n").length, name).toBeLessThanOrEqual(800);
      expect(src, name).not.toContain("@ts-nocheck");
      expect(src, name).not.toContain("@ts-ignore");
      expect(src, name).not.toContain("eslint-disable");
      expect(src, name).not.toContain("transition-all");
      expect(src, name).not.toContain("animate-spin");
      expect(src, name).not.toContain("bg-white");
      expect(src, name).not.toContain("font-black");
      expect(src, name).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, name).not.toMatch(/\brgb\s*\(/u);
    }
    const css = readFileSync(resolve(__dirname, "story-beat-story-atelier.css"), "utf8");
    expect(css).toContain("color-mix(in oklch");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("prefers-contrast: more");
    expect(css).toContain("forced-colors: active");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(css).not.toMatch(/\brgb\s*\(/u);
  });
});
