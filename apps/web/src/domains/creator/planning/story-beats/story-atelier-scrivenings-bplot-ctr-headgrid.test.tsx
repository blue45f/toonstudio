// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type {
  SceneSnapshotRecord,
  ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditCharacterCraniofacialProportions,
  buildLockedCraniofacialSilhouetteRule,
  exportCharacterCraniofacialHeadGridSvg,
} from "./story-character-craniofacial-headgrid-svg";
import {
  analyzePitchTitleAndCtrPhonetics,
  exportPlatformLaunchCtrCardJson,
  sharpenPitchTitleAndLaunchTags,
} from "./story-pitch-title-ctr-phonetics-optimizer";
import { buildEpisodeSubmissionMasterZip } from "./story-platform-submission-zip";
import {
  analyzeScriveningsScenePacing,
  exportScriveningsSceneRhythmChartSvg,
  rebalanceScriveningsSceneHooksWithSnapshots,
} from "./story-scrivenings-scene-pacing-balancer";
import {
  analyzeSubwayBPlotConvergence,
  convergeOrphanSubplotsAtClimax,
  exportSubwayMermaidTimelineMd,
} from "./story-subway-bplot-convergence-analyzer";
import PlotrDualSubwayTimelineView from "./StoryBeatDualSubwayTimelineView";
import PlotrScriveningsCodexView from "./StoryBeatScriveningsCodexView";
import PlotrScriptHelperDrawer from "./StoryBeatScriptHelperDrawer";
import { StoryCharacterBibleCardItem } from "./StoryCharacterBibleCardItem";

afterEach(() => {
  cleanup();
});

const SAMPLE_SCENES: readonly ScriptSceneCard[] = [
  {
    id: "sc-1",
    episodeId: "ep-1",
    title: "연회장 입구",
    orderIndex: 0,
    body: "서연: 오늘 밤 여기서 끝내자.\n유진: 약속은 지켜.",
    cutNotes: "조용한 복도 롱샷",
  },
  {
    id: "sc-2",
    episodeId: "ep-1",
    title: "정원 테라스",
    orderIndex: 1,
    body: "서연이 난간 위에 편지를 올려놓는다.",
    cutNotes: "달빛 역광",
  },
];

const ORPHAN_SUBWAY_DOC: DualSubwayTimelineDocument = {
  id: "sub-bplot-test",
  title: "북부 성채 연대기",
  tracks: [
    {
      id: "trk-main",
      label: "메인 계약선",
      kind: "plotline",
      toneToken: "oklch(0.62 0.19 255)",
      canvasColorPreset: "5",
    },
    {
      id: "trk-orphan",
      label: "고립 황실 감사선",
      kind: "plotline",
      toneToken: "oklch(0.68 0.17 160)",
      canvasColorPreset: "4",
    },
  ],
  events: [
    {
      id: "ev-1",
      title: "고립 감사 착수",
      chronologicalOrder: 5,
      eraLabel: "본편",
      calendarDateLabel: "1화 구간",
      narrativeEpisodeOrder: 1,
      narrativeSceneIndex: 1,
      participantTrackIds: ["trk-orphan"],
    },
    {
      id: "ev-2",
      title: "공작가 야간 담판",
      chronologicalOrder: 10,
      eraLabel: "본편",
      calendarDateLabel: "2화 구간",
      narrativeEpisodeOrder: 2,
      narrativeSceneIndex: 2,
      participantTrackIds: ["trk-main"],
    },
  ],
  mapPins: [],
};

describe("Story Atelier: Scrivenings Pacing, B-Plot Convergence, Launch CTR & Craniofacial Grid", () => {
  it("analyzes Scrivenings scene rhythm and polishes flat endings with automatic backup snapshots", () => {
    const before = analyzeScriveningsScenePacing(SAMPLE_SCENES);
    expect(before.flatEndingSceneIds).toEqual(["sc-1", "sc-2"]);
    expect(before.needsSceneHookPolish).toBe(true);

    const polished = rebalanceScriveningsSceneHooksWithSnapshots(
      SAMPLE_SCENES,
      [],
      "2026-12-21T00:00:00.000Z",
    );
    expect(polished.polishedSceneCount).toBe(2);
    expect(polished.nextSnapshots.length).toBe(2);
    expect(polished.nextScenes[0]?.body).toContain("서연: 오늘 밤 여기서 끝내자.");
    expect(polished.afterReport.flatEndingSceneIds.length).toBe(0);
    expect(polished.afterReport.pacingHarmonyScore).toBeGreaterThan(before.pacingHarmonyScore);

    const svg = exportScriveningsSceneRhythmChartSvg("연속 대본", polished.afterReport);
    expect(svg).toContain('data-generator="toonstudio-scrivenings-rhythm-svg"');
  });

  it("detects disconnected/climax-absent subplots and converges them at climax with quoted Mermaid output", () => {
    const before = analyzeSubwayBPlotConvergence(ORPHAN_SUBWAY_DOC);
    expect(before.disconnectedTrackIds).toEqual(["trk-orphan"]);
    expect(before.climaxAbsentTrackIds).toContain("trk-orphan");
    expect(before.needsClimaxConvergence).toBe(true);

    const solved = convergeOrphanSubplotsAtClimax(ORPHAN_SUBWAY_DOC);
    expect(solved.convergedTrackCount).toBeGreaterThanOrEqual(1);
    expect(solved.afterReport.disconnectedTrackIds.length).toBe(0);
    expect(solved.afterReport.climaxAbsentTrackIds.length).toBe(0);
    expect(solved.afterReport.convergenceScore).toBe(100);

    const md = exportSubwayMermaidTimelineMd(solved.nextDocument);
    expect(md).toContain("flowchart LR");
    expect(md).toContain('S2["2화 · 공작가 야간 담판 (시점 10)"]');
  });

  it("evaluates Hangul Jamo launch title CTR phonetics, sharpens short titles, and locks craniofacial head grid", () => {
    const base = createPlotrDocumentFromTemplate("proj-ctr", "rofan");
    const doc: PlotrDocumentState = {
      ...base,
      title: "꽃",
      helper: {
        ...base.helper,
        logline: "정원에서 차를 마시는 조용한 오후",
        trendTags: [],
      },
    };
    const before = analyzePitchTitleAndCtrPhonetics(doc);
    expect(before.hangulSyllableCount).toBe(1);
    expect(before.mobileCardFit).toBe("too-short");
    expect(before.needsLaunchTitlePolish).toBe(true);

    const sharpened = sharpenPitchTitleAndLaunchTags(doc);
    expect(sharpened.afterReport.mobileCardFit).toBe("optimal");
    expect(sharpened.afterReport.hasContrastIronyHook).toBe(true);
    expect(sharpened.afterReport.ctrReadinessScore).toBeGreaterThan(before.ctrReadinessScore);

    const ctrJson = JSON.parse(exportPlatformLaunchCtrCardJson(sharpened.nextDocument)) as {
      standard: string;
    };
    expect(ctrJson.standard).toBe("ToonStudio-Platform-Launch-CTR-Card");

    const leadProfile = auditCharacterConsistencyAcrossCuts(
      doc.assets,
      doc.cuts,
      doc.codexEntries,
    ).profiles[0]!;
    const beforeHead = auditCharacterCraniofacialProportions({
      ...leadProfile,
      silhouetteRule: "7.5등신 롱코트 실루엣",
    });
    expect(beforeHead.hasExplicitHeadRule).toBe(false);

    const lockedRule = buildLockedCraniofacialSilhouetteRule({
      ...leadProfile,
      silhouetteRule: "7.5등신 롱코트 실루엣",
    });
    const afterHead = auditCharacterCraniofacialProportions({
      ...leadProfile,
      silhouetteRule: lockedRule,
    });
    expect(afterHead.hasExplicitHeadRule).toBe(true);
    expect(afterHead.craniofacialScore).toBe(100);
    expect(exportCharacterCraniofacialHeadGridSvg(leadProfile)).toContain(
      'data-generator="toonstudio-craniofacial-grid-svg"',
    );
  });

  it("mounts all 4 UI surfaces end-to-end and packages all 4 deliverables into master submission ZIP", () => {
    function Harness() {
      const [scenes, setScenes] = useState<readonly ScriptSceneCard[]>(SAMPLE_SCENES);
      const [snaps, setSnaps] = useState<readonly SceneSnapshotRecord[]>([]);
      const [subDoc, setSubDoc] = useState<DualSubwayTimelineDocument>(ORPHAN_SUBWAY_DOC);
      const [doc, setDoc] = useState<PlotrDocumentState>(() => ({
        ...createPlotrDocumentFromTemplate("proj-ui-e2e", "rofan"),
        title: "빛",
      }));
      const baseProfile = auditCharacterConsistencyAcrossCuts(
        doc.assets,
        doc.cuts,
        doc.codexEntries,
      ).profiles[0]!;
      const [rule, setRule] = useState("7.5등신 코트");

      return (
        <div>
          <PlotrScriveningsCodexView
            scenes={scenes}
            snapshots={snaps}
            codexEntries={[]}
            onChange={(patch) => {
              setScenes(patch.scenes);
              setSnaps(patch.snapshots);
            }}
          />
          <PlotrDualSubwayTimelineView document={subDoc} onChange={setSubDoc} />
          <PlotrScriptHelperDrawer
            document={doc}
            onUpdateDocument={(updater) => setDoc((prev) => updater(prev))}
            onGenerateDraft={() => undefined}
            onExtractCharacters={() => undefined}
          />
          <StoryCharacterBibleCardItem
            profile={{ ...baseProfile, silhouetteRule: rule }}
            index={0}
            onSelectPalette={() => undefined}
            onSelectExpression={() => undefined}
            onChangeProp={() => undefined}
            onChangeSilhouette={(_id, next) => setRule(next)}
            onLockTurnaroundSheet={() => null}
          />
        </div>
      );
    }

    render(<Harness />);
    expect(screen.getByTestId("scrivenings-scene-pacing-badge").textContent).toContain("후크 미비 2곳");
    fireEvent.click(screen.getByTestId("scrivenings-polish-scene-hooks-btn"));
    expect(screen.getByTestId("scrivenings-scene-pacing-badge").textContent).toContain("전 장면 전환 후크 확보");

    expect(screen.getByTestId("subway-bplot-convergence-badge").textContent).toContain("고립 서브플롯 1개");
    fireEvent.click(screen.getByTestId("subway-converge-bplots-btn"));
    expect(screen.getByTestId("subway-bplot-convergence-badge").textContent).toContain("수렴도 100점");

    expect(screen.getByTestId("story-launch-ctr-badge").textContent).toContain("음절 부족");
    fireEvent.click(screen.getByTestId("story-sharpen-launch-ctr-btn"));
    expect(screen.getByTestId("story-launch-ctr-badge").textContent).toContain("모바일 2줄 최적");

    const lockBtn = screen.getByRole("button", { name: "안면 비례 잠금" });
    fireEvent.click(lockBtn);
    expect(screen.queryByRole("button", { name: "안면 비례 잠금" })).toBeNull();

    const masterZip = buildEpisodeSubmissionMasterZip(
      createPlotrDocumentFromTemplate("proj-zip", "rofan"),
      { platformId: "naver-690", previewScaleFactor: 0.25 },
    );
    const paths = masterZip.entries.map((e) => e.path);
    expect(paths).toContain("pitch/platform-launch-ctr-card.json");
    expect(paths).toContain("script/scrivenings-valence-arousal-rhythm.svg");
    expect(paths).toContain("world/subway-bplot-convergence-mermaid.md");
    expect(paths).toContain("bible/lead-craniofacial-head-grid.svg");
  });

  it("enforces line-count ceilings (<= 450L leaf / <= 800L container) and zero raw hex or competitor trademarks", () => {
    const dir = resolve(import.meta.dirname ?? ".");
    const leafFiles = [
      "story-scrivenings-scene-pacing-balancer.ts",
      "story-subway-bplot-convergence-analyzer.ts",
      "story-pitch-title-ctr-phonetics-optimizer.ts",
      "story-character-craniofacial-headgrid-svg.ts",
      "StoryBeatScriptHelperDrawer.tsx",
      "StoryCharacterBibleCardItem.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of leafFiles) {
      const src = readFileSync(resolve(dir, file), "utf8");
      expect(src.split("\n").length, `${file} <= 450 lines`).toBeLessThanOrEqual(450);
      expect(src, `${file} no raw hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, `${file} no legacy color fn`).not.toMatch(/\brgb\s*\(/u);
    }
    const selfSrc = readFileSync(resolve(dir, "story-atelier-scrivenings-bplot-ctr-headgrid.test.tsx"), "utf8");
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
    for (const container of [
      "StoryBeatScriveningsCodexView.tsx",
      "StoryBeatDualSubwayTimelineView.tsx",
    ]) {
      const src = readFileSync(resolve(dir, container), "utf8");
      expect(src.split("\n").length, `${container} <= 800 lines`).toBeLessThanOrEqual(800);
    }
  });
});
