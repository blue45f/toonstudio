// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SketchCutCandidate } from "../studio-sketch-storyboard";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState, StoryThreeDBlockingState } from "./story-beat-types";
import {
  analyzeCharacterIdiolectAndTriads,
  differentiateCloneVoicesWithStageCues,
  exportCastIdiolectAndTriadTsv,
} from "./story-character-idiolect-triad-balance";
import {
  analyzeContiReadingOrderDag,
  canonicalizeContiReadingOrderAndGutters,
  exportContiReadingOrderDagJson,
} from "./story-conti-reading-order-dag-solver";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  choreographAlternatingKenBurnsTimeline,
  compileKenBurnsWaapiKeyframes,
} from "./story-movie-kenburns-roaming-camera";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  analyzeThreeDPhotometricRig,
  balanceThreeDActorSeparationAndFraming,
  exportThreeDPhotometricRigJson,
} from "./story-three-d-photometric-ies-rig";
import { StoryContiBoundaryPreview } from "./StoryContiBoundaryPreview";
import { StoryDialogueNetworkCard } from "./StoryDialogueNetworkCard";
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { StoryThreeDViewfinderSvg } from "./StoryThreeDViewfinderSvg";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 8차원 어투 지문/Heider 삼각 갈등 · Ken Burns WAAPI · 3D 역제곱 3점 조명 · 콘티 시선 순서 DAG", () => {
  it("1) 8차원 어투 지문 & Heider 부호 삼각 균형 분석기가 천편일률 유사 화법을 적발하고 대사 원문 보존 조건으로 연기 지문을 차별화한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-idiolect", "rofan");
    const doc: PlotrDocumentState = {
      ...base,
      cuts: [
        {
          ...base.cuts[0]!,
          id: "id-1",
          orderIndex: 0,
          actionSummary: "회의실에 앉아 있다.",
          dialogues: [
            { id: "d1", speaker: "이벨린", text: "오늘 약속은 반드시 지켜야 해요.", kind: "speech" },
            { id: "d2", speaker: "카시안", text: "내일 계약은 꼭 확인해야 해요.", kind: "speech" },
          ],
        },
        {
          ...base.cuts[1]!,
          id: "id-2",
          orderIndex: 1,
          actionSummary: "문가에 제3자가 선다.",
          dialogues: [
            { id: "d3", speaker: "세드릭", text: "거짓말은 절대 용서 못 해!", kind: "speech" },
            { id: "d4", speaker: "이벨린", text: "우리는 끝까지 함께 지켜요.", kind: "speech" },
          ],
        },
      ],
    };

    const before = analyzeCharacterIdiolectAndTriads(doc);
    expect(before.voiceClonePairs.length).toBeGreaterThanOrEqual(1);
    expect(before.triads.length).toBe(1);

    const diffed = differentiateCloneVoicesWithStageCues(doc);
    expect(diffed.enrichedCutCount).toBeGreaterThanOrEqual(1);
    expect(diffed.nextDocument.cuts[0]!.actionSummary).toContain("화법 대비 연기:");
    expect(diffed.nextDocument.cuts[0]!.dialogues[0]!.text).toBe("오늘 약속은 반드시 지켜야 해요.");

    const tsv = exportCastIdiolectAndTriadTsv(before);
    expect(tsv).toContain("IDIOLECT\t이벨린");
    expect(tsv).toContain("HEIDER_TRIAD");
  });

  it("2) Ken Burns 로밍 카메라 시퀀서가 연속 동일 모션을 교차 안무로 해소하고 무여백 오버스캔 W3C WAAPI 키프레임을 검증한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-waapi", "rofan");
    const baseTimeline = buildMovieTimelineFromDocument(doc, 4);
    const monoTimeline = {
      ...baseTimeline,
      clips: baseTimeline.clips.map((c) => ({ ...c, cameraMotion: "zoom-in" as const })),
    };

    const before = compileKenBurnsWaapiKeyframes(doc.title, monoTimeline, doc);
    expect(before.monotonousRunCount).toBe(monoTimeline.clips.length - 1);
    expect(before.allOverscanSafe).toBe(true);

    const choreo = choreographAlternatingKenBurnsTimeline(doc.title, monoTimeline, doc);
    expect(choreo.changedClipCount).toBeGreaterThanOrEqual(1);
    expect(choreo.afterReport.monotonousRunCount).toBe(0);
    expect(choreo.afterReport.allOverscanSafe).toBe(true);

    const parsed = JSON.parse(choreo.afterReport.waapiJson) as { standard: string; clips: unknown[] };
    expect(parsed.standard).toBe("W3C-WAAPI-Keyframes");
    expect(parsed.clips.length).toBe(monoTimeline.clips.length);
  });

  it("3) 3D 역제곱 3점 조명 조도비 솔버가 배우 캡슐 충돌을 180도 축 보존 상태로 분리하고 물리 리그(.rig.json) 및 마스터 ZIP을 검증한다", () => {
    const collidedState: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "주인공", x: 170, z: 80 },
        { id: "actor-b", labelKo: "상대역", x: 185, z: 82 },
      ],
      cameraAzimuthDeg: -24,
      cameraElevationDeg: 10,
      focalLengthMm: 50,
      roomPreset: "room-studio",
    };

    const before = analyzeThreeDPhotometricRig(collidedState, "neon-night");
    expect(before.hasActorCapsuleCollision).toBe(true);
    expect(before.keyToFillRatio).toBeGreaterThan(4);

    const balanced = balanceThreeDActorSeparationAndFraming(collidedState, "neon-night");
    expect(balanced.afterReport.hasActorCapsuleCollision).toBe(false);
    expect(balanced.afterReport.interActorDistanceUnits).toBeGreaterThanOrEqual(75);
    expect(balanced.nextState.actors[0].x).toBeLessThan(balanced.nextState.actors[1].x);

    const rigJson = JSON.parse(exportThreeDPhotometricRigJson(balanced.nextState, "neon-night")) as {
      standard: string;
      luminaires: unknown[];
    };
    expect(rigJson.standard).toBe("ToonStudio-Photometric-3Point-Rig");
    expect(rigJson.luminaires.length).toBe(3);

    const doc = createPlotrDocumentFromTemplate("proj-r30-zip", "rofan");
    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("script/cast-idiolect-triad-matrix.tsv");
    expect(zipPaths).toContain("web-motion/episode-kenburns-waapi.json");
    expect(zipPaths).toContain("stage3d/photometric-3point-rig.json");
  });

  it("4) 손그림 콘티 시선 순서 DAG 검증기가 T-교차 시선 혼선을 검출하고 게슈탈트 행간 여백과 위상 순서를 정규화한다", () => {
    const tJunctionCuts: readonly SketchCutCandidate[] = [
      { id: "p1", order: 0, rect: { x: 0.04, y: 0.05, width: 0.42, height: 0.36 }, inkRatio: 0.15, source: "auto" },
      { id: "p3-out-of-order", order: 1, rect: { x: 0.04, y: 0.43, width: 0.42, height: 0.36 }, inkRatio: 0.15, source: "auto" },
      { id: "p2-t-fork", order: 2, rect: { x: 0.5, y: 0.28, width: 0.44, height: 0.36 }, inkRatio: 0.15, source: "auto" },
    ];

    const before = analyzeContiReadingOrderDag(tJunctionCuts);
    expect(before.ambiguousForks.length).toBeGreaterThanOrEqual(1);

    const canon = canonicalizeContiReadingOrderAndGutters(tJunctionCuts);
    expect(canon.afterReport.ambiguousForks.length).toBe(0);
    expect(canon.afterReport.currentOrderMatchesCanonical).toBe(true);
    expect(canon.afterReport.gestaltGroupingSatisfied).toBe(true);
    expect(canon.afterReport.clarityScore).toBe(100);

    const dagJson = JSON.parse(exportContiReadingOrderDagJson("1쪽", canon.nextCuts)) as {
      standard: string;
      clarityScore: number;
    };
    expect(dagJson.standard).toBe("ToonStudio-Conti-Reading-Order-DAG");
    expect(dagJson.clarityScore).toBe(100);
  });

  it("5) 실마운트 UI E2E에서 화법 차별화(.tsv)·교차 팬줌 WAAPI(.json)·3D 배우 분리/조명 리그(.json)·콘티 시선 DAG(.json)와 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);

    const base = createPlotrDocumentFromTemplate("proj-r30-ui", "rofan");
    let liveDoc: PlotrDocumentState = {
      ...base,
      cuts: [
        {
          ...base.cuts[0]!,
          id: "u30-1",
          orderIndex: 0,
          actionSummary: "서재 책상 앞에 마주 앉는다.",
          dialogues: [
            { id: "ud1", speaker: "이벨린", text: "이번 서약은 반드시 지켜야 해요.", kind: "speech" },
            { id: "ud2", speaker: "카시안", text: "오늘 계획은 꼭 완수해야 해요.", kind: "speech" },
          ],
        },
        {
          ...base.cuts[1]!,
          id: "u30-2",
          orderIndex: 1,
          actionSummary: "창밖을 바라본다.",
          dialogues: [{ id: "ud3", speaker: "세드릭", text: "배신자는 절대 용서 못 해!", kind: "speech" }],
        },
      ],
    };

    // 1) StoryDialogueNetworkCard
    render(
      <StoryDialogueNetworkCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-dialogue-idiolect-triad-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-differentiate-clone-voices-btn"));
    expect(liveDoc.cuts[0]!.actionSummary).toContain("화법 대비 연기:");
    fireEvent.click(screen.getByTestId("story-export-idiolect-triad-tsv-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-idiolect-triads\.tsv$/u),
      expect.stringContaining("IDIOLECT"),
      "text/tab-separated-values;charset=utf-8",
    );
    cleanup();

    // 2) StoryMovieBpmSyncBar
    let liveTimeline = {
      ...buildMovieTimelineFromDocument(liveDoc, 4),
    };
    liveTimeline = {
      ...liveTimeline,
      clips: liveTimeline.clips.map((c) => ({ ...c, cameraMotion: "zoom-in" as const })),
    };
    render(
      <StoryMovieBpmSyncBar
        document={liveDoc}
        timeline={liveTimeline}
        safeBaseName="r30-ep"
        onApplyTimeline={(next) => {
          liveTimeline = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-movie-kenburns-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-movie-choreograph-kenburns-btn"));
    expect(compileKenBurnsWaapiKeyframes(liveDoc.title, liveTimeline, liveDoc).monotonousRunCount).toBe(0);
    fireEvent.click(screen.getByTestId("story-movie-export-waapi-json-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "r30-ep-kenburns-waapi.keyframes.json",
      expect.stringContaining("W3C-WAAPI-Keyframes"),
      "application/json;charset=utf-8",
    );
    cleanup();

    // 3) StoryThreeDViewfinderSvg
    let stage3d: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "이벨린", x: 175, z: 80 },
        { id: "actor-b", labelKo: "카시안", x: 185, z: 80 },
      ],
      cameraAzimuthDeg: -20,
      cameraElevationDeg: 10,
      focalLengthMm: 50,
      roomPreset: "room-studio",
    };
    render(
      <StoryThreeDViewfinderSvg
        state={stage3d}
        lightingMood="sunset"
        onChangeState={(updater) => {
          stage3d = updater(stage3d);
        }}
      />,
    );
    expect(screen.getByTestId("story-3d-photometric-ratio-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-3d-balance-actor-separation-btn"));
    expect(analyzeThreeDPhotometricRig(stage3d, "sunset").hasActorCapsuleCollision).toBe(false);
    fireEvent.click(screen.getByTestId("story-3d-export-photometric-rig-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "photometric-3point-rig-50mm.rig.json",
      expect.stringContaining("ToonStudio-Photometric-3Point-Rig"),
      "application/json;charset=utf-8",
    );
    cleanup();

    // 4) StoryContiBoundaryPreview
    let pageCuts: readonly SketchCutCandidate[] = [
      { id: "c1", order: 0, rect: { x: 0.05, y: 0.05, width: 0.4, height: 0.36 }, inkRatio: 0.14, source: "auto" },
      { id: "c2", order: 1, rect: { x: 0.05, y: 0.43, width: 0.4, height: 0.36 }, inkRatio: 0.14, source: "auto" },
      { id: "c3", order: 2, rect: { x: 0.5, y: 0.28, width: 0.42, height: 0.36 }, inkRatio: 0.14, source: "auto" },
    ];
    const pageDraft: HandDrawnContiPageDraft = {
      pageId: "conti-p1",
      fileName: "conti-page-1.png",
      pageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      width: 600,
      height: 850,
      grid: { width: 4, height: 4, data: new Uint8Array(16).fill(255) },
      sensitivity: 50,
      cuts: pageCuts,
    };
    render(
      <StoryContiBoundaryPreview
        page={pageDraft}
        selectedCutId={null}
        manuallyEdited={false}
        disabled={false}
        onRedetect={() => {}}
        onSelectCut={() => {}}
        onNudgeBoundary={() => {}}
        onRegularizeCuts={(next) => {
          pageCuts = next;
        }}
      />,
    );
    expect(screen.getByTestId("conti-reading-dag-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("conti-canonicalize-reading-dag-btn"));
    expect(analyzeContiReadingOrderDag(pageCuts).ambiguousForks.length).toBe(0);
    fireEvent.click(screen.getByTestId("conti-export-reading-dag-json-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "conti-p1-reading-order.reading-dag.json",
      expect.stringContaining("ToonStudio-Conti-Reading-Order-DAG"),
      "application/json;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-character-idiolect-triad-balance.ts",
      "story-movie-kenburns-roaming-camera.ts",
      "story-three-d-photometric-ies-rig.ts",
      "story-conti-reading-order-dag-solver.ts",
      "StoryDialogueNetworkCard.tsx",
      "StoryMovieBpmSyncBar.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryContiBoundaryPreview.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of auditedFiles450) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      expect(src.split("\n").length, `${file} <= 450 lines`).toBeLessThanOrEqual(450);
      expect(src, file).not.toContain("@ts-nocheck");
      expect(src, file).not.toContain("@ts-ignore");
      expect(src, file).not.toContain("eslint-disable");
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("animate-spin");
      expect(src, file).not.toContain("bg-white");
      expect(src, file).not.toContain("font-black");
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toMatch(/:\s*any\b/u);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, file).not.toMatch(/\brgb\s*\(/u);
    }

    const selfTestSrc = readFileSync(
      resolve(__dirname, "story-atelier-idiolect-kenburns-photometry-readingdag.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
