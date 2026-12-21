// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState, StoryThreeDBlockingState } from "./story-beat-types";
import { applyColorScriptMoodArc } from "./story-color-script-and-pacing";
import {
  analyzeDialogueSubtextAndConflict,
  exportDialogueConflictSpectrumSvg,
  sharpenDialogueSubtextBlocking,
} from "./story-dialogue-subtext-conflict-analyzer";
import {
  auditLoglineFivePillarPremise,
  compileStructuredBeatScriptSkeleton,
  exportEditorialPitchSynopsisMarkdown,
  planEpisodeEightBeatArchitecture,
} from "./story-logline-beat-architecture-planner";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  auditOklchColorScriptHarmony,
  computeHelmholtzKohlrauschLightness,
  computeThermalWarmCoolIndex,
  exportColorScriptBibleTapestrySvg,
  exportEpisodeColorScriptDtcgTokensJson,
  verifyDtcgColorTokensJson,
} from "./story-oklch-color-script-bible-exporter";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { projectThreeDBlockingViewfinder } from "./story-three-d-perspective-camera";
import {
  exportThreeDStageOpenUsda,
  solveAnalyticShotBlockingPreset,
  verifyOpenUsdaStageDocument,
} from "./story-three-d-scene-usda-exporter";
import { PlotrScriptHelperDrawer } from "./StoryBeatScriptHelperDrawer";
import { PlotrTensionAndStylePanel } from "./StoryBeatTensionAndStylePanel";
import { StoryDialogueNetworkCard } from "./StoryDialogueNetworkCard";
import { StoryThreeDViewfinderSvg } from "./StoryThreeDViewfinderSvg";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 5축 로그라인/8비트 아키텍처 · 화행 서브텍스트 갈등 · 해석적 OTS/OpenUSD 1.0 · OKLCH L_HK 컬러 바이블/W3C DTCG 토큰", () => {
  it("1) 5축 극적 전제 진단기가 누락된 적대 장벽·시한을 보강하고 4·8·16컷 8비트 대본 골격과 기획 시놉시스(.md)를 생성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-premise", "rofan");
    const weakDoc: PlotrDocumentState = {
      ...base,
      helper: {
        ...base.helper,
        length: "medium",
        scope: "series-ep1",
        logline: "평범한 신입이 우연히 편지를 줍는다",
        worldSettingNote: "황궁 유리온실",
        trendTags: ["비밀정체"],
      },
    };

    const beforeAudit = auditLoglineFivePillarPremise(weakDoc);
    expect(beforeAudit.completenessScore).toBeLessThan(70);
    expect(beforeAudit.missingPillarIds).toContain("irreversible-stakes");

    const shortPlan = planEpisodeEightBeatArchitecture({
      ...weakDoc,
      helper: { ...weakDoc.helper, length: "short", scope: "oneshot" },
    });
    const longPlan = planEpisodeEightBeatArchitecture({
      ...weakDoc,
      helper: { ...weakDoc.helper, length: "long", scope: "series-ep1" },
    });
    expect(shortPlan.targetCutCount).toBe(4);
    expect(longPlan.targetCutCount).toBe(16);
    expect(longPlan.endingHookTension).toBeGreaterThan(shortPlan.endingHookTension);

    const compiled = compileStructuredBeatScriptSkeleton(weakDoc);
    expect(compiled.beatPlan.targetCutCount).toBe(8);
    expect(compiled.auditAfter.completenessScore).toBeGreaterThan(beforeAudit.completenessScore);
    expect(compiled.nextDocument.rawScript.match(/\[컷\s+\d+\]/gu)?.length).toBe(8);

    const synopsisMd = exportEditorialPitchSynopsisMarkdown(compiled.nextDocument);
    expect(synopsisMd).toContain("# 작품 기획 시놉시스");
    expect(synopsisMd).toContain("8컷 8비트 서사 척추 & 텐션 설계표");
  });

  it("2) 6분류 화행 엔트로피 & 주도권 줄다리기 엔진이 평면 맞장구를 적발하고 대사 원문 100% 보존 서브텍스트 지문 보강을 수행한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-subtext", "rofan");
    const flatCuts = [0, 1, 2, 3].map((idx) => {
      const src = base.cuts[idx % base.cuts.length]!;
      const isClimax = idx === 3;
      return Object.freeze({
        ...src,
        id: `sub-${idx + 1}`,
        orderIndex: idx,
        sceneTitle: `${idx + 1}컷`,
        cameraSide: "center" as const,
        tensionScore: isClimax ? 84 : 45,
        actionSummary: "방 안에 서서 대화한다.",
        dialogues: Object.freeze([
          {
            id: `sd-a-${idx}`,
            speaker: "이벨린",
            text: isClimax ? "오늘 밤 반드시 진실을 증명할게!" : "네, 알겠어요.",
            kind: "speech" as const,
          },
          {
            id: `sd-b-${idx}`,
            speaker: "카시안",
            text: isClimax ? "감당할 수 있겠나? 대가는 혹독하다!" : "그래요, 날씨가 좋네요.",
            kind: "speech" as const,
          },
        ]),
      });
    });

    const flatDoc: PlotrDocumentState = { ...base, cuts: Object.freeze(flatCuts) };
    const before = analyzeDialogueSubtextAndConflict(flatDoc);
    expect(before.flatAgreementCutNumbers.length).toBeGreaterThanOrEqual(2);
    expect(before.speechActEntropyBits).toBeGreaterThan(0);
    expect(before.speechActEntropyBits).toBeLessThanOrEqual(Math.log2(6) + 0.01);

    const sharpened = sharpenDialogueSubtextBlocking(flatDoc);
    expect(sharpened.sharpenedCutCount).toBeGreaterThanOrEqual(2);
    expect(sharpened.afterReport.flatAgreementCutNumbers.length).toBe(0);
    expect(sharpened.afterReport.meanSubtextFrictionScore).toBeGreaterThan(
      before.meanSubtextFrictionScore,
    );

    // 대사 텍스트·화자·유형 100% 무변형 검증
    sharpened.nextDocument.cuts.forEach((afterCut, cIdx) => {
      const origCut = flatDoc.cuts[cIdx]!;
      expect(afterCut.dialogues).toEqual(origCut.dialogues);
    });

    const svg = exportDialogueConflictSpectrumSvg(
      sharpened.nextDocument.title,
      sharpened.afterReport,
    );
    expect(svg).toContain('data-generator="toonstudio-dialogue-subtext-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("3) 해석적 OTS / 리버스 OTS 솔버가 180도 대화 반구와 화면 좌우 질서를 보존하고 컷어웨이 반영 OpenUSD 1.0(.usda)을 검증한다", () => {
    const initialStage: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "이벨린", x: 126, z: 90 },
        { id: "actor-b", labelKo: "카시안", x: 234, z: 90 },
      ],
      cameraAzimuthDeg: -24,
      cameraElevationDeg: 8,
      focalLengthMm: 50,
      roomPreset: "room-studio",
      hiddenSurfaces: ["south", "ceiling"],
    };

    const otsA = solveAnalyticShotBlockingPreset(initialStage, "ots-a-to-b");
    const otsB = solveAnalyticShotBlockingPreset(otsA.nextState, "ots-b-to-a");
    expect(otsA.hemisphereSign).toBe(otsB.hemisphereSign);

    const projOtsA = projectThreeDBlockingViewfinder(otsA.nextState, 240, 160);
    const projOtsB = projectThreeDBlockingViewfinder(otsB.nextState, 240, 160);
    const aInShot1 = projOtsA.actorsBackToFront.find((m) => m.id === "actor-a")!;
    const bInShot1 = projOtsA.actorsBackToFront.find((m) => m.id === "actor-b")!;
    const aInShot2 = projOtsB.actorsBackToFront.find((m) => m.id === "actor-a")!;
    const bInShot2 = projOtsB.actorsBackToFront.find((m) => m.id === "actor-b")!;

    // OTS A->B: A가 전경(작은 depth), 리버스 OTS B->A: B가 전경 + 두 샷 모두 A/B 좌우 순서 동일(180도 법칙 보존)
    expect(aInShot1.depth).toBeLessThan(bInShot1.depth);
    expect(bInShot2.depth).toBeLessThan(aInShot2.depth);
    expect(Math.sign(bInShot1.headX - aInShot1.headX)).toBe(
      Math.sign(bInShot2.headX - aInShot2.headX),
    );
    expect(Math.abs(bInShot1.headX - aInShot1.headX)).toBeGreaterThan(
      aInShot1.headRadiusPx + bInShot1.headRadiusPx,
    );

    const usda = exportThreeDStageOpenUsda(otsA.nextState, {
      stageName: "RofanBanquetHall",
      lightingMood: "sunset",
    });
    expect(usda).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(usda).not.toMatch(/\brgb\s*\(/u);

    const verified = verifyOpenUsdaStageDocument(usda);
    expect(verified.valid).toBe(true);
    expect(verified.upAxis).toBe("Y");
    expect(verified.metersPerUnit).toBe(1);
    // 바닥 1개 + 컷어웨이(남벽·천장 제외) 북·서·동벽 3개 = 4개 슬래브
    expect(verified.meshSlabCount).toBe(4);
    expect(verified.cameraFocalLengthMm).toBe(54);
  });

  it("4) Helmholtz-Kohlrausch 지각 실효 명도·열감 대비 감사기와 W3C DTCG 컬러 토큰(.tokens.json) 및 마스터 ZIP 수록을 검증한다", () => {
    const achromatic = computeHelmholtzKohlrauschLightness({ l: 0.62, c: 0, hDeg: 35 });
    const chromatic = computeHelmholtzKohlrauschLightness({ l: 0.62, c: 0.22, hDeg: 35 });
    expect(chromatic).toBeGreaterThan(achromatic);

    const warmAmber = computeThermalWarmCoolIndex({ l: 0.65, c: 0.2, hDeg: 42 });
    const coolRain = computeThermalWarmCoolIndex({ l: 0.58, c: 0.18, hDeg: 230 });
    expect(warmAmber).toBeGreaterThan(0.1);
    expect(coolRain).toBeLessThan(-0.1);

    const base = createPlotrDocumentFromTemplate("proj-hk-color", "rofan");
    const monoDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        lightingMood: "sunny",
        tensionScore: idx === base.cuts.length - 1 ? 92 : 42 + idx * 8,
      })),
    };
    const monoHarmony = auditOklchColorScriptHarmony(monoDoc);
    const gradedDoc = applyColorScriptMoodArc(monoDoc);
    const gradedHarmony = auditOklchColorScriptHarmony(gradedDoc);
    expect(gradedHarmony.harmonyScore).toBeGreaterThan(monoHarmony.harmonyScore);

    const bibleSvg = exportColorScriptBibleTapestrySvg(gradedDoc.title, gradedHarmony);
    expect(bibleSvg).toContain('data-generator="toonstudio-color-script-bible-svg"');
    expect(bibleSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const tokensRaw = exportEpisodeColorScriptDtcgTokensJson(gradedDoc);
    const tokenCheck = verifyDtcgColorTokensJson(tokensRaw);
    expect(tokenCheck.valid).toBe(true);
    expect(tokenCheck.allValuesOklch).toBe(true);
    expect(tokenCheck.cutTokenGroupCount).toBe(gradedDoc.cuts.length);

    const masterZip = buildEpisodeSubmissionMasterZip(gradedDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("script/episode-pitch-synopsis.md");
    expect(zipPaths).toContain("script/dialogue-conflict-spectrum.svg");
    expect(zipPaths).toContain("stage3d/blocking-stage.usda");
    expect(zipPaths).toContain("color/episode-color-script.tokens.json");
  });

  it("5) 실마운트 UI E2E에서 5축 비트 골격·시놉시스(.md)·서브텍스트 보강·OTS/OpenUSD(.usda)·컬러 바이블/W3C 토큰 출고와 전 모듈 450줄 위생을 통과한다", () => {
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    const base = createPlotrDocumentFromTemplate("proj-ui-e2e", "rofan");
    let liveDoc: PlotrDocumentState = {
      ...base,
      helper: { ...base.helper, length: "short", logline: "영애가 편지를 본다" },
      cuts: base.cuts.slice(0, 3).map((c, idx) => ({
        ...c,
        orderIndex: idx,
        actionSummary: "복도에 서 있다.",
        dialogues: [{ id: `u-${idx}`, speaker: "이벨린", text: "네, 알겠어요.", kind: "speech" }],
      })),
    };

    // 1) PlotrScriptHelperDrawer: 5축 전제 보강 & 비트 골격 + 기획 시놉시스(.md)
    render(
      <PlotrScriptHelperDrawer
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
        onGenerateDraft={() => undefined}
        onExtractCharacters={() => undefined}
      />,
    );
    expect(screen.getByTestId("story-logline-premise-score-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-compile-beat-skeleton-btn"));
    expect(liveDoc.rawScript.match(/\[컷\s+\d+\]/gu)?.length).toBe(4);
    fireEvent.click(screen.getByTestId("story-export-pitch-synopsis-md-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-pitch-synopsis\.md$/u),
      expect.stringContaining("# 작품 기획 시놉시스"),
      "text/markdown;charset=utf-8",
    );
    cleanup();

    // 2) StoryDialogueNetworkCard: 서브텍스트 지문 보강 & 갈등 파형(.svg)
    render(
      <StoryDialogueNetworkCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-dialogue-subtext-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-sharpen-subtext-blocking-btn"));
    expect(analyzeDialogueSubtextAndConflict(liveDoc).flatAgreementCutNumbers.length).toBe(0);
    fireEvent.click(screen.getByTestId("story-export-subtext-conflict-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-dialogue-conflict-spectrum\.svg$/u),
      expect.stringContaining("toonstudio-dialogue-subtext-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 3) StoryThreeDViewfinderSvg: 해석적 OTS 구도 & OpenUSD(.usda) 출고
    let stage3d: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "이벨린", x: 125, z: 90 },
        { id: "actor-b", labelKo: "카시안", x: 235, z: 90 },
      ],
      cameraAzimuthDeg: -20,
      cameraElevationDeg: 10,
      focalLengthMm: 35,
      roomPreset: "room-studio",
      hiddenSurfaces: ["south"],
    };
    render(
      <StoryThreeDViewfinderSvg
        state={stage3d}
        onChangeState={(updater) => {
          stage3d = updater(stage3d);
        }}
      />,
    );
    fireEvent.click(screen.getByTestId("story-3d-analytic-shot-ots-a-to-b"));
    expect(stage3d.focalLengthMm).toBe(54);
    fireEvent.click(screen.getByTestId("story-3d-export-openusda-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.usda$/u),
      expect.stringContaining("#usda 1.0"),
      "text/plain;charset=utf-8",
    );
    cleanup();

    // 4) PlotrTensionAndStylePanel: 컬러 바이블(.svg) & W3C DTCG 컬러 토큰(.tokens.json)
    render(
      <PlotrTensionAndStylePanel
        document={liveDoc}
        expertMode={true}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-color-script-hk-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-color-bible-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-color-script-bible\.svg$/u),
      expect.stringContaining("toonstudio-color-script-bible-svg"),
      "image/svg+xml;charset=utf-8",
    );
    fireEvent.click(screen.getByTestId("story-export-dtcg-tokens-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-color-script\.tokens\.json$/u),
      expect.stringContaining('"episodeColorScript"'),
      "application/json;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-logline-beat-architecture-planner.ts",
      "story-dialogue-subtext-conflict-analyzer.ts",
      "story-three-d-scene-usda-exporter.ts",
      "story-oklch-color-script-bible-exporter.ts",
      "StoryBeatScriptHelperDrawer.tsx",
      "StoryDialogueNetworkCard.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryBeatTensionAndStylePanel.tsx",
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
      resolve(__dirname, "story-atelier-logline-subtext-usda-colortokens.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
