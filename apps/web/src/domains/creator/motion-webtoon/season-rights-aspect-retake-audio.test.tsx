// @vitest-environment jsdom
import {
  appendDirectorShotRetake,
  parseScenarioToNodeGraph,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deviceCompareAndSet, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { defaultScenarioGraph, loadSavedScenarioDraft, saveScenarioDraft } from "./scenario-node-storage";
import { SCENARIO_DRAFT_NAMESPACE } from "./scenario-storage-contract";
import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import { resolveNormalizedBalloonSafeZonePlacement } from "../ai/studio-comfy-balloon-safezone-mask";
import { resetFreshIdeasBridgeEnvelope } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import {
  clearPendingSeasonScenarioBundle, peekPendingSeasonScenarioBundle,
  STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_EVENT, STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_KEY,
} from "../editorial-remix/pacing/season-arc-scenario-bridge";
import { StudioFreshIdeasV2WorkbenchCard } from "../editorial-remix/EditorialRemixWorkbenchCard";

import {
  auditEpisodeDialogueAudioClarity,
  autoFixEpisodeDialogueAudioClarity,
} from "./episode-dialogue-audio-clarity";
import {
  auditSeasonProvenanceConsistency,
  serializeSeasonRightsBomJson,
} from "./episode-provenance-rights-audit";
import {
  auditEpisodeBalloonAspectCollisions,
  resolveSafeSubtitleStyleForCut,
} from "./motion-balloon-aspect-collision";
import {
  exportMotionEpisode,
  MotionCommercialRightsLockError,
} from "./motion-webtoon-export";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionEpisode,
} from "./motion-webtoon-model";
import {
  createNextEpisodeFromTemplate,
  parseMotionSeasonArchive,
  serializeMotionSeasonArchive,
} from "./motion-webtoon-series-manager";
import { MotionWebtoonAspectSafeZoneBar } from "./MotionWebtoonAspectSafeZoneBar";
import { MotionWebtoonEpisodeMasterQaBar } from "./MotionWebtoonEpisodeMasterQaBar";
import { auditScenarioRetakeAndConfounders } from "./scenario-retake-confounder-audit";
import { ScenarioRuntimeYieldTelemetryPanel } from "./ScenarioRuntimeYieldTelemetryPanel";
import { StudioScenarioNodeWorkbench } from "./StudioScenarioNodeWorkbench";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => "author-season-suite",
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("@/shared/ai/user-ai-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/user-ai-store")>()),
  userAiAutomaticExternalConnectionsForCapability: () => [],
}));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
  clearPendingSeasonScenarioBundle();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function stageSeasonBundle() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(JSON.stringify({ projects: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  render(
    <div>
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="지하 보관실 연재 기획"
        sourceSummaryKo="사라진 원본 필름을 추적하며 매 회차 반전이 이어지는 5부작 스릴러"
      />
      <StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} defaultExpanded />
    </div>,
  );

  // Fresh Ideas Mode C로 전환 후 다회차 시나리오+고정 레시피 번들 예약 클릭
  fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
  fireEvent.click(screen.getByTestId("fresh-ideas-stage-season-bundle-btn"));

  await waitFor(() =>
    expect(
      screen.getByTestId("scenario-incoming-season-bundle-banner").textContent,
    ).toContain("toonstudio_sdxl_season_master.safetensors"),
  );

  const importBundle = screen.getByTestId("scenario-import-season-bundle-btn");
  // 기기 원고를 읽는 동안 비파괴 가져오기는 잠긴다. 실제 SQLite 복원 완료 뒤에 실행한다.
  await waitFor(() => expect(importBundle.hasAttribute("disabled")).toBe(false));
  return importBundle;
}

describe("시즌 권리 연속성 · 숏폼 말풍선 가림 리플로우 · 리테이크 교란 분리 · 다회차 번들 · 대사 오디오 명료도 검증", () => {
  it("01 · 시즌 아카이브 복원 시 provenance·balloonSafeZone을 무손실 보존하고 다회차 체크포인트 이탈 및 상업 내보내기 잠금·프리뷰 예외 경계를 검증한다", async () => {
    const ep1: MotionEpisode = {
      id: "ep-1",
      titleKo: "기록보관실 1화",
      titleEn: "Archive Ep.1",
      characters: [
        { id: "c1", nameKo: "주은", nameEn: "Jueun", presetId: "narrator" },
      ],
      cuts: [
        {
          id: "cut-1",
          imageUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
          altKo: "1컷",
          altEn: "Cut 1",
          direction: defaultCutDirection(),
          transitionIn: "cut",
          bgm: { ...defaultCutBgmCue(), duckingDb: -10 },
          dialogues: [
            {
              id: "d1",
              text: "원본 필름이 여기 남아 있어.",
              characterId: "c1",
              startOffsetSeconds: 0.2,
            },
          ],
          provenance: {
            templateId: "controlnet-ipadapter-hybrid",
            seed: 515151,
            checkpointName: "toon_season_v1.safetensors",
            controlNetName: "cn_lineart.safetensors",
            commercialRightsVerified: true,
          },
          balloonSafeZone:
            resolveNormalizedBalloonSafeZonePlacement("top-right-lead"),
        },
      ],
    };

    // 시즌 아카이브 직렬화 -> 복원 후 provenance와 balloonSafeZone이 100% 보존됨
    const nextTemplate = createNextEpisodeFromTemplate(ep1);
    expect(nextTemplate.baselineProvenance?.checkpointName).toBe(
      "toon_season_v1.safetensors",
    );

    const ep2Drifted: MotionEpisode = {
      ...nextTemplate,
      id: "ep-2",
      cuts: [
        {
          ...ep1.cuts[0]!,
          id: "ep2-cut-1",
          provenance: {
            templateId: "sdxl-base",
            seed: 909090,
            checkpointName: "unverified_mix_v9.safetensors",
            commercialRightsVerified: false,
          },
        },
      ],
    };

    const archiveJson = serializeMotionSeasonArchive({
      episodes: [ep1, ep2Drifted],
      activeEpisodeId: "ep-1",
      aspectRatio: "9:16",
      scrollRig: "zdepth-5layer-parallax",
      syncPacing: "scroll-velocity-1to1",
    });
    const restored = parseMotionSeasonArchive(archiveJson);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;

    expect(restored.archive.episodes[0]?.cuts[0]?.provenance?.seed).toBe(515151);
    expect(
      restored.archive.episodes[0]?.cuts[0]?.balloonSafeZone?.layout,
    ).toBe("top-right-lead");
    expect(
      restored.archive.episodes[1]?.baselineProvenance?.checkpointName,
    ).toBe("toon_season_v1.safetensors");

    const seasonAudit = auditSeasonProvenanceConsistency(
      restored.archive.episodes,
    );
    expect(seasonAudit.readyForSeasonCommercialDelivery).toBe(false);
    expect(seasonAudit.issues.map((i) => i.code)).toContain(
      "cross-episode-checkpoint-drift",
    );
    expect(seasonAudit.issues.map((i) => i.code)).toContain(
      "cross-episode-character-unlock",
    );
    expect(serializeSeasonRightsBomJson(restored.archive.episodes, seasonAudit)).toContain(
      "toonstudio.season-provenance-rights-bom/1",
    );

    // 내보내기 상업 권리 잠금 차단 vs allowUnverifiedPreviewExport 반증 경계 허용 검증
    await expect(
      exportMotionEpisode(ep2Drifted, {
        format: "gif",
        fps: 1,
        width: 16,
        height: 16,
        enforceCommercialRightsLock: true,
      }),
    ).rejects.toBeInstanceOf(MotionCommercialRightsLockError);

    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 16;
        naturalHeight = 16;
        onload?: () => void;
        set src(_url: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName === "canvas") {
        return {
          width: 16,
          height: 16,
          getContext: () => ({
            fillRect: vi.fn(),
            save: vi.fn(),
            restore: vi.fn(),
            translate: vi.fn(),
            rotate: vi.fn(),
            scale: vi.fn(),
            drawImage: vi.fn(),
            fillText: vi.fn(),
            getImageData: (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4).fill(200),
            }),
          }),
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    const previewOut = await exportMotionEpisode(ep2Drifted, {
      format: "gif",
      fps: 1,
      width: 16,
      height: 16,
      enforceCommercialRightsLock: true,
      allowUnverifiedPreviewExport: true,
      includeRightsBomJson: true,
    });
    expect(previewOut.blob.type).toBe("image/gif");
    expect(previewOut.rightsBomFileName).toContain("-rights-bom.json");
    expect(await previewOut.rightsBomJsonBlob!.text()).toContain(
      "baseline-checkpoint-mismatch",
    );
  });

  it("02 · 세로 말풍선 안전영역과 9:16 우측 버튼·하단 캡션 레일 가림(IoB) 충돌을 탐지해 원클릭 리플로우·되돌리기 및 자막 위치 회피를 수행한다", () => {
    const initialEpisode: MotionEpisode = {
      id: "ep-aspect",
      titleKo: "숏폼 충돌 회차",
      titleEn: "Aspect Collision",
      characters: [{ id: "c1", nameKo: "도윤", nameEn: "Doyun", presetId: "narrator" }],
      cuts: [
        {
          id: "c-lead",
          imageUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
          altKo: "1컷",
          altEn: "Cut 1",
          direction: defaultCutDirection(),
          transitionIn: "cut",
          bgm: defaultCutBgmCue(),
          dialogues: [{ id: "d1", text: "우측 상단 대사", characterId: "c1", startOffsetSeconds: 0 }],
          balloonSafeZone: resolveNormalizedBalloonSafeZonePlacement("top-right-lead"),
        },
        {
          id: "c-dual",
          imageUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
          altKo: "2컷",
          altEn: "Cut 2",
          direction: defaultCutDirection(),
          transitionIn: "cut",
          bgm: defaultCutBgmCue(),
          dialogues: [{ id: "d2", text: "하단 응답 대사", characterId: "c1", startOffsetSeconds: 0 }],
          balloonSafeZone: resolveNormalizedBalloonSafeZonePlacement("dual-diagonal"),
        },
      ],
    };

    const before = auditEpisodeBalloonAspectCollisions(initialEpisode, "9:16");
    expect(before.readyForShortFormAspect).toBe(false);
    expect(before.collidingCuts.length).toBe(2);

    // dual-diagonal 하단 말풍선 점유 시 하단 번인 자막을 상단 안전선으로 자동 전환
    const safeCaptionStyle = resolveSafeSubtitleStyleForCut(
      initialEpisode.cuts[1],
      { position: "bottom", size: "medium" },
      "9:16",
    );
    expect(safeCaptionStyle.position).toBe("top");

    function Harness() {
      const [ep, setEp] = useState(initialEpisode);
      return (
        <MotionWebtoonAspectSafeZoneBar
          aspectRatio="9:16"
          onAspectRatioChange={vi.fn()}
          showSafeZone
          onShowSafeZoneChange={vi.fn()}
          episode={ep}
          onEpisodeChange={setEp}
        />
      );
    }

    render(<Harness />);
    expect(
      screen.getByTestId("mw-aspect-balloon-collision-badge").textContent,
    ).toContain("말풍선 가림 위험 2컷");

    fireEvent.click(screen.getByTestId("mw-aspect-reflow-balloon-btn"));
    expect(
      screen.getByTestId("mw-aspect-balloon-collision-badge").textContent,
    ).toContain("말풍선 가림 0컷");

    fireEvent.click(screen.getByTestId("mw-aspect-reflow-undo-btn"));
    expect(
      screen.getByTestId("mw-aspect-balloon-collision-badge").textContent,
    ).toContain("말풍선 가림 위험 2컷");
  });

  it("03 · 디렉터 리테이크 수율과 WanVideo 6초 초과·흔들림 모션 교란 변수를 프롬프트 결함에서 분리 진단한다", () => {
    let graph = parseScenarioToNodeGraph({
      title: "리테이크 교란 진단",
      genre: "modern-thriller",
      rawScenarioText: [
        "S#1. 옥상 추격 - 밤",
        "강한 비바람 속에 달린다.",
        "주은: 멈춰, 그 문은 함정이야.",
      ].join("\n"),
    });
    const shotId = graph.scenes[0]!.shots[0]!.id;
    graph = appendDirectorShotRetake(graph, shotId);
    graph = {
      ...graph,
      scenes: graph.scenes.map((sc) => ({
        ...sc,
        shots: sc.shots.map((sh) => ({
          ...sh,
          activeRetakeIndex: 1,
          retakes: sh.retakes.map((tk) => ({
            ...tk,
            durationSec: 8.4,
            cameraMotion: "shake",
          })),
        })),
      })),
    };

    const report = auditScenarioRetakeAndConfounders({
      graph,
      events: [],
      activeTemplateId: "sdxl-base",
      hasFaceAnchor: false,
    });
    expect(report.extraRetakeCount).toBe(1);
    expect(report.overlongShotSceneNumbers).toEqual([1]);
    expect(report.highMotionShakeSceneNumbers).toEqual([1]);
    expect(report.unanchoredDialogueSceneNumbers).toEqual([1]);
    expect(report.headlinePrescriptionKo).toContain("샷 길이(6초 이하)");

    render(
      <ScenarioRuntimeYieldTelemetryPanel
        actorId="author-season-suite"
        graph={graph}
        comfyTemplateId="sdxl-base"
        comfyGuideImageName=""
        comfyFaceRefImageName=""
        hasStagedGuide={false}
        hasStagedFace={false}
        renderedCutCount={0}
      />,
    );
    expect(
      screen.getByTestId("retake-confounder-row-wanvideo-i2v").textContent,
    ).toContain("6초 초과 샷");
    expect(
      screen.getByTestId("retake-confounder-row-sdxl-base").textContent,
    ).toContain("인물 대사 씬(#1) 혼입 감지");
  });

  it("04 · Fresh Ideas 다회차 시즌 아크 번들을 시나리오 작업대로 비파괴 이관하고 회차 전환 및 원클릭 되돌리기를 수행한다", async () => {
    const original = { ...defaultScenarioGraph(), title: "시즌 반영 전 서버 원고" };
    expect(await saveScenarioDraft("author-season-suite", {
      version: 1, graph: original, revision: 7, dirty: false,
    })).toBe(true);
    const importBundle = await stageSeasonBundle();
    fireEvent.click(importBundle);
    await waitFor(() =>
      expect(screen.getByTestId("scenario-active-season-bundle-bar")).toBeTruthy(),
    );

    // 3화로 전환 후 상태 반영 확인
    fireEvent.change(screen.getByTestId("scenario-season-bundle-ep-select"), {
      target: { value: "3" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("scenario-workbench-status").textContent).toContain(
        "시즌 번들 3화",
      ),
    );
    expect(screen.getByTestId<HTMLSelectElement>("scenario-season-bundle-ep-select").value).toBe("3");

    // 원클릭 되돌리기로 번들 반영 이전 원고 복원
    fireEvent.click(screen.getByTestId("scenario-season-bundle-undo-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("scenario-workbench-status").textContent).toContain(
        "시즌 아크 번들 반영 이전 원고와 레시피 상태로 되돌렸어요.",
      ),
    );
    expect(screen.queryByTestId("scenario-active-season-bundle-bar")).toBeNull();
    const restored = await loadSavedScenarioDraft("author-season-suite");
    expect(restored.draft).toMatchObject({ graph: original, revision: 7, dirty: false });
    expect(restored.warning).toBeNull();
  });

  it("기기 저장 실패 시 수신 번들·현재 회차·이전 원고를 유지하고 같은 동작을 다시 시도한다", async () => {
    const accept = await stageSeasonBundle();
    const waiting = peekPendingSeasonScenarioBundle();
    let blockWrite = true;
    deviceCompareAndSet.mockImplementation(async (namespace, key, expected, next) => {
      if (namespace === SCENARIO_DRAFT_NAMESPACE && blockWrite) return false;
      return scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
    });
    const failed = () => screen.findByText(/회차의 기기 저장을 확인하지 못했어요/u);
    fireEvent.click(accept);
    await failed();
    expect(peekPendingSeasonScenarioBundle()?.bundleId).toBe(waiting?.bundleId);
    expect(screen.queryByTestId("scenario-active-season-bundle-bar")).toBeNull();
    blockWrite = false;
    fireEvent.click(accept);
    const selector = await screen.findByTestId<HTMLSelectElement>("scenario-season-bundle-ep-select");
    expect(peekPendingSeasonScenarioBundle()).toBeNull();
    blockWrite = true;
    fireEvent.change(selector, { target: { value: "3" } });
    await failed();
    expect(selector.value).toBe("1");
    blockWrite = false;
    fireEvent.change(selector, { target: { value: "3" } });
    await waitFor(() => expect(selector.value).toBe("3"));
    blockWrite = true;
    fireEvent.click(screen.getByTestId("scenario-season-bundle-undo-btn"));
    await failed();
    expect(selector.value).toBe("3");
    const third = await loadSavedScenarioDraft("author-season-suite");
    expect(third.draft.graph.projectId).toBe(waiting?.episodes[2]?.graph.projectId);
    blockWrite = false;
    fireEvent.click(screen.getByTestId("scenario-season-bundle-undo-btn"));
    await waitFor(() => expect(screen.queryByTestId("scenario-active-season-bundle-bar")).toBeNull());
    expect(screen.getByTestId("scenario-workbench-status").textContent).toContain("되돌렸어요");
  });

  it("기기 쓰기 중 같은 식별자로 다시 전달된 번들을 이전 요청이 지우지 않는다", async () => {
    const accept = await stageSeasonBundle();
    const waiting = peekPendingSeasonScenarioBundle();
    if (!waiting) throw new Error("수신 번들이 필요해요.");
    const incoming = { ...waiting, averagePullScore: waiting.averagePullScore + 1 };
    deviceCompareAndSet.mockImplementationOnce(async (namespace, key, expected, next) => {
      sessionStorage.setItem(STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_KEY, JSON.stringify(incoming));
      window.dispatchEvent(new CustomEvent(STUDIO_PENDING_SEASON_SCENARIO_BUNDLE_EVENT, { detail: incoming }));
      return scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next);
    });
    fireEvent.click(accept);
    await screen.findByTestId("scenario-active-season-bundle-bar");
    expect(screen.getByTestId("scenario-incoming-season-bundle-banner").textContent).toContain(`견인력 ${incoming.averagePullScore}/100`);
    expect(peekPendingSeasonScenarioBundle()?.averagePullScore).toBe(incoming.averagePullScore);
  });

  it("05 · 단일 호흡 대사 구간의 BGM 덕킹 누락(0dB)과 효과음 시작점 충돌(<0.35초)을 탐지해 원클릭 보정 및 되돌리기를 수행한다", () => {
    const initial: MotionEpisode = {
      id: "ep-audio",
      titleKo: "오디오 명료도 회차",
      titleEn: "Audio Clarity",
      characters: [{ id: "c1", nameKo: "주은", nameEn: "Jueun", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-audio-1",
          imageUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
          altKo: "1컷",
          altEn: "Cut 1",
          direction: { ...defaultCutDirection(), durationSeconds: 5 },
          transitionIn: "cut",
          bgm: { sceneMood: "tension", crossfadeSeconds: 1.5, duckingDb: 0 },
          dialogues: [
            {
              id: "dlg-1",
              text: "지금 바로 문을 닫아야 해.",
              characterId: "c1",
              startOffsetSeconds: 0.2,
            },
          ],
          sfxCues: [{ kind: "impact", atSeconds: 0.28 }],
        },
      ],
    };

    const before = auditEpisodeDialogueAudioClarity(initial);
    expect(before.readyForAudioBounce).toBe(false);
    expect(before.issues.map((i) => i.code)).toEqual([
      "weak-dialogue-ducking",
      "sfx-dialogue-onset-collision",
    ]);

    const fixed = autoFixEpisodeDialogueAudioClarity(initial);
    expect(fixed.duckedCutCount).toBe(1);
    expect(fixed.staggeredSfxCount).toBe(1);
    expect(fixed.episode.cuts[0]?.bgm.duckingDb).toBe(-10);
    expect(
      Math.abs((fixed.episode.cuts[0]?.sfxCues?.[0]?.atSeconds ?? 0) - 0.2),
    ).toBeGreaterThanOrEqual(0.35);
    expect(auditEpisodeDialogueAudioClarity(fixed.episode).readyForAudioBounce).toBe(
      true,
    );

    function QaHarness() {
      const [ep, setEp] = useState(initial);
      return (
        <MotionWebtoonEpisodeMasterQaBar
          episode={ep}
          selectedCutId={ep.cuts[0]!.id}
          onSelectCut={vi.fn()}
          onEpisodeChange={setEp}
        />
      );
    }

    render(<QaHarness />);
    expect(screen.getByTestId("mw-audio-clarity-issues").textContent).toContain(
      "대사 시작점 효과음 중첩",
    );
    fireEvent.click(screen.getByTestId("mw-audio-clarity-autofix-btn"));
    expect(screen.queryByTestId("mw-audio-clarity-issues")).toBeNull();
    expect(screen.getByTestId("mw-audio-clarity-badge").textContent).toContain(
      "100점",
    );

    fireEvent.click(screen.getByTestId("mw-episode-batch-undo-btn"));
    expect(screen.getByTestId("mw-audio-clarity-issues")).toBeTruthy();
  });
});
