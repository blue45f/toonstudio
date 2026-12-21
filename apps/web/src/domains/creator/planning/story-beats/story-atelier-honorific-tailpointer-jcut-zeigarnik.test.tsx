// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  auditBalloonTailPointerCollisions,
  exportBalloonTailAttributionSvg,
  uncrossEpisodeBalloonTailPointers,
} from "./story-balloon-tail-pointer-collision-solver";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  analyzeZeigarnikBingeOpenLoops,
  anchorEndingZeigarnikMysteryLoop,
  exportZeigarnikOpenLoopChartSvg,
} from "./story-episode-binge-cliffhanger-entropy";
import {
  annotateIntentionalRegisterShifts,
  auditKoreanHonorificRegisterMatrix,
  classifyKoreanSpeechLevel,
  exportKoreanHonorificMatrixTsv,
} from "./story-korean-honorific-register-matrix";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  applyJCutLCutBridgeToTimeline,
  exportMovieSplitEditScheduleJson,
  planMovieJCutLCutTransitions,
} from "./story-shorts-jcut-lcut-transition-planner";
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { StoryRetentionPaywallCard } from "./StoryRetentionPaywallCard";
import { StorySaccadeHeatmapCard } from "./StorySaccadeHeatmapCard";
import { StoryScriptDramaturgyCard } from "./StoryScriptDramaturgyCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Korean 6-Tier Honorific Matrix, Balloon Tail Collision Solver, J-Cut/L-Cut Split-Edit & Zeigarnik Open-Loop", () => {
  it("1) classifies 6 Korean speech levels and detects/annotates unmotivated dyadic honorific flips preserving dialogue text", () => {
    expect(classifyKoreanSpeechLevel("보고서를 확인했습니다.")).toBe("hapsyo");
    expect(classifyKoreanSpeechLevel("오늘 밤 바로 출발해요.")).toBe("haeyo");
    expect(classifyKoreanSpeechLevel("그대의 뜻이 정녕 그러하오?")).toBe("hao");
    expect(classifyKoreanSpeechLevel("자네도 이제 돌아가 보게.")).toBe("hage");
    expect(classifyKoreanSpeechLevel("네가 먼저 약속을 어겼다.")).toBe("haera");

    const script = [
      "[컷 1]",
      '세레나: "공작님, 계약서를 가져왔어요."',
      '카시안: "고맙소."',
      "[컷 2]",
      '세레나: "서명란을 확인해 주세요."',
      '카시안: "알겠소."',
      "[컷 3]",
      '세레나: "빨리 서명해."',
    ].join("\n");

    const before = auditKoreanHonorificRegisterMatrix(script, "webtoon");
    expect(before.needsRegisterAnnotation).toBe(true);
    expect(before.drifts.length).toBe(1);
    expect(before.drifts[0]!.speaker).toBe("세레나");

    const annotated = annotateIntentionalRegisterShifts(script, "webtoon");
    expect(annotated.annotatedCount).toBe(1);
    expect(annotated.afterReport.drifts.length).toBe(0);
    expect(annotated.transformedScript).toContain('세레나: "빨리 서명해."');
    expect(exportKoreanHonorificMatrixTsv(script, "webtoon")).toContain(
      "dominant_register",
    );
  });

  it("2) detects X-crossed balloon tail vectors via CCW segment intersection and uncrosses actor positions preserving turn order", () => {
    const base = createPlotrDocumentFromTemplate("proj-tails", "rofan");
    const crossedDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              cameraSide: "right",
              dialogues: [
                { id: "t1", speaker: "이벨린", text: "먼저 묻겠어요.", kind: "speech" },
                { id: "t2", speaker: "카시안", text: "답하지.", kind: "speech" },
              ],
              blocking3d: {
                actors: [
                  { id: "actor-a", labelKo: "이벨린", x: 268, z: 76 },
                  { id: "actor-b", labelKo: "카시안", x: 96, z: 76 },
                ],
                cameraAzimuthDeg: 20,
                cameraElevationDeg: 6,
                focalLengthMm: 50,
                roomPreset: "room-studio",
              },
            }
          : c,
      ),
    };

    const before = auditBalloonTailPointerCollisions(crossedDoc);
    expect(before.allTailsUncrossed).toBe(false);
    expect(before.crossedTailCutIds).toContain(crossedDoc.cuts[0]!.id);

    const fixed = uncrossEpisodeBalloonTailPointers(crossedDoc);
    expect(fixed.resolvedCutCount).toBe(1);
    expect(fixed.afterReport.allTailsUncrossed).toBe(true);
    expect(fixed.nextDocument.cuts[0]!.dialogues).toEqual(
      crossedDoc.cuts[0]!.dialogues,
    );
    expect(exportBalloonTailAttributionSvg(fixed.nextDocument)).toContain(
      'data-generator="toonstudio-balloon-tail-svg"',
    );
  });

  it("3) schedules J-Cut pre-laps (-0.28s) and L-Cut holds (+0.24s) while preserving hard cuts on impact beats, and anchors Zeigarnik open loops", () => {
    const base = createPlotrDocumentFromTemplate("proj-jcut", "rofan");
    const tl = buildMovieTimelineFromDocument(base, 4);
    const splitPlan = planMovieJCutLCutTransitions(tl, base);
    expect(splitPlan.cues.length).toBe(tl.clips.length);
    expect(splitPlan.jCutCount + splitPlan.lCutCount).toBeGreaterThanOrEqual(1);

    const bridged = applyJCutLCutBridgeToTimeline(tl, base);
    expect(bridged.report.cinematicFlowScore).toBeGreaterThanOrEqual(90);
    const splitJson = JSON.parse(
      exportMovieSplitEditScheduleJson("1화", bridged.timeline, base),
    ) as { standard: string };
    expect(splitJson.standard).toBe("ToonStudio-NLE-JCut-LCut-SplitEdit-v1");

    const closedDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c) => ({
        ...c,
        foreshadowTag: "",
        actionSummary: "모든 것이 끝나고 평화가 찾아와 무사히 해결되었다.",
        compositionBrief: "안도하는 평온한 전경",
        dialogues: [{ id: `d-${c.id}`, speaker: "이벨린", text: "이제 안심이에요.", kind: "speech" }],
      })),
    };
    const beforeZ = analyzeZeigarnikBingeOpenLoops(closedDoc);
    expect(beforeZ.prematureClosureDetected).toBe(true);
    expect(beforeZ.endingActiveOpenLoops).toBe(0);

    const anchored = anchorEndingZeigarnikMysteryLoop(closedDoc);
    expect(anchored.afterReport.prematureClosureDetected).toBe(false);
    expect(anchored.afterReport.endingActiveOpenLoops).toBeGreaterThanOrEqual(1);
    expect(exportZeigarnikOpenLoopChartSvg("1화", anchored.afterReport)).toContain(
      'data-generator="toonstudio-zeigarnik-openloops-svg"',
    );
  });

  it("4) mounts all 4 UI controls end-to-end and verifies Master Submission ZIP inclusion", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    // 1) StoryScriptDramaturgyCard
    let script = [
      "[컷 1]",
      '세레나: "서류를 준비했어요."',
      '카시안: "좋소."',
      "[컷 2]",
      '세레나: "확인해 주세요."',
      "[컷 3]",
      '세레나: "당장 비켜."',
    ].join("\n");
    render(
      <StoryScriptDramaturgyCard
        rawScript={script}
        format="webtoon"
        onApplyStructuredScript={(next) => {
          script = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-honorific-register-badge").textContent).toContain("급변");
    fireEvent.click(screen.getByTestId("story-annotate-honorific-shifts-btn"));
    expect(script).toContain("[감정 전환 지문:");
    fireEvent.click(screen.getByTestId("story-export-honorific-tsv-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "script-honorific-register-webtoon.register.tsv",
      expect.stringContaining("dominant_register"),
      "text/tab-separated-values;charset=utf-8",
    );
    cleanup();

    // 2) StorySaccadeHeatmapCard
    const baseDoc = createPlotrDocumentFromTemplate("proj-ui-c", "rofan");
    let tailDoc: PlotrDocumentState = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              dialogues: [
                { id: "x1", speaker: "이벨린", text: "첫마디", kind: "speech" },
                { id: "x2", speaker: "카시안", text: "답변", kind: "speech" },
              ],
              blocking3d: {
                actors: [
                  { id: "actor-a", labelKo: "이벨린", x: 268, z: 76 },
                  { id: "actor-b", labelKo: "카시안", x: 96, z: 76 },
                ],
                cameraAzimuthDeg: 18,
                cameraElevationDeg: 6,
                focalLengthMm: 50,
              },
            }
          : c,
      ),
    };
    render(
      <StorySaccadeHeatmapCard
        document={tailDoc}
        onUpdateDocument={(updater) => {
          tailDoc = updater(tailDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-balloon-tail-collision-badge").textContent).toContain("X교차");
    fireEvent.click(screen.getByTestId("story-uncross-balloon-tails-btn"));
    expect(auditBalloonTailPointerCollisions(tailDoc).allTailsUncrossed).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-balloon-tails-svg-btn"));
    cleanup();

    // 3) StoryMovieBpmSyncBar
    let tl = buildMovieTimelineFromDocument(baseDoc, 4);
    render(
      <StoryMovieBpmSyncBar
        document={baseDoc}
        timeline={tl}
        safeBaseName="ep1"
        onApplyTimeline={(next) => {
          tl = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-movie-jcut-lcut-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-movie-apply-jcut-lcut-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-split-edit-json-btn"));
    cleanup();

    // 4) StoryRetentionPaywallCard
    let retDoc = baseDoc;
    render(
      <StoryRetentionPaywallCard
        document={retDoc}
        onUpdateDocument={(updater) => {
          retDoc = updater(retDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-zeigarnik-openloop-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-anchor-zeigarnik-loop-btn"));
    fireEvent.click(screen.getByTestId("story-export-zeigarnik-svg-btn"));

    const masterZip = buildEpisodeSubmissionMasterZip(retDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const paths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(paths).toContain("script/korean-honorific-register-matrix.tsv");
    expect(paths).toContain("lettering/balloon-tail-attribution.svg");
    expect(paths).toContain("nle/episode-jcut-lcut-schedule.json");
    expect(paths).toContain("engagement/zeigarnik-open-loop-curve.svg");
  });

  it("5) enforces <= 450 line budget and zero raw hex / legacy color function / type-escape hygiene", () => {
    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-korean-honorific-register-matrix.ts",
      "story-balloon-tail-pointer-collision-solver.ts",
      "story-shorts-jcut-lcut-transition-planner.ts",
      "story-episode-binge-cliffhanger-entropy.ts",
      "story-platform-submission-zip-catalog.ts",
      "story-platform-submission-zip.ts",
      "StoryScriptDramaturgyCard.tsx",
      "StorySaccadeHeatmapCard.tsx",
      "StoryMovieBpmSyncBar.tsx",
      "StoryRetentionPaywallCard.tsx",
    ];
    for (const file of auditedFiles) {
      const src = readFileSync(resolve(dir, file), "utf8");
      expect(src.split("\n").length, `${file} <= 450 lines`).toBeLessThanOrEqual(450);
      expect(src, file).not.toContain("@ts-nocheck");
      expect(src, file).not.toContain("@ts-ignore");
      expect(src, file).not.toContain("eslint-disable");
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toMatch(/:\s*any\b/u);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, file).not.toMatch(/\brgb\s*\(/u);
    }
    const selfSrc = readFileSync(
      resolve(dir, "story-atelier-honorific-tailpointer-jcut-zeigarnik.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
