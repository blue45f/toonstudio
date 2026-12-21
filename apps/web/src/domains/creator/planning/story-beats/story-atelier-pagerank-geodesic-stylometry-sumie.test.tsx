// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import type { ScriptSceneCard } from "../../writer-room/studio-scrivenings-snapshot-codex";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import {
  analyzeDialoguePageRankSociogram,
  exportCharacterSociogramSvg,
} from "./story-dialogue-pagerank-sociogram";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  analyzeScriveningsStylometryAndEchoes,
  diversifyScriveningsProximityEchoes,
} from "./story-scrivenings-stylometry-cliche";
import {
  auditSubwayWorldTravelPhysics,
  exportSubwayWorldAtlasGeoJson,
  relaxSubwayImpossibleTravelDelays,
} from "./story-subway-geodesic-world-atlas";
import {
  bakeCutSumieWetInkWashOnDevice,
  renderSumieWetInkWashRgba,
} from "./story-sumie-wet-ink-wash-filter";
import { PlotrDualSubwayTimelineView } from "./StoryBeatDualSubwayTimelineView";
import { PlotrScriveningsCodexView } from "./StoryBeatScriveningsCodexView";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryDialogueNetworkCard } from "./StoryDialogueNetworkCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 PageRank·Brandes 소시오그램 · 시공간 측지 알리바이/GeoJSON · 계량문체학 상투어 변주 · 한지 수묵 담채(커피링 습윤 번짐)", () => {
  it("1) 마르코프 PageRank와 Brandes 최단경로 매개 중심성이 별 모양 허브 브로커를 정확히 식별하고 원형 소시오그램(.svg)을 생성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-pr", "rofan");
    // 허브 인물 '정보상 레오'가 서로 만나지 않는 세 파벌(이벨린, 카시안, 대공)을 중개하는 별 그래프 구성
    const starCuts = [
      {
        ...base.cuts[0]!,
        id: "c-star-1",
        referencedAssetIds: [],
        dialogues: [
          { id: "d1", speaker: "이벨린", text: "북부 전언은 도착했나요?", kind: "speech" as const },
          { id: "d2", speaker: "정보상 레오", text: "방금 암호문을 해독했습니다.", kind: "speech" as const },
        ],
      },
      {
        ...base.cuts[1]!,
        id: "c-star-2",
        referencedAssetIds: [],
        dialogues: [
          { id: "d3", speaker: "정보상 레오", text: "황실 근위대가 움직입니다.", kind: "speech" as const },
          { id: "d4", speaker: "카시안", text: "예상보다 빠르군.", kind: "speech" as const },
        ],
      },
      {
        ...base.cuts[2]!,
        id: "c-star-3",
        referencedAssetIds: [],
        dialogues: [
          { id: "d5", speaker: "북부 대공", text: "거래 조건을 말하라.", kind: "speech" as const },
          { id: "d6", speaker: "정보상 레오", text: "금고 열쇠 하나면 충분합니다.", kind: "speech" as const },
        ],
      },
    ];

    const starDoc = { ...base, assets: [], cuts: starCuts };
    const report = analyzeDialoguePageRankSociogram(starDoc);

    const totalPr = report.nodes.reduce((acc, n) => acc + n.pageRankPct, 0);
    expect(totalPr).toBeCloseTo(100, 0);
    expect(report.protagonistName).toBe("정보상 레오");
    expect(report.topBrokerName).toBe("정보상 레오");
    // 별 그래프 중심 정점의 정규화 매개 중심성은 1.0, 잎 정점은 0이어야 한다
    expect(report.nodes[0]!.betweennessCentrality).toBeCloseTo(1.0, 2);
    expect(report.nodes[1]!.betweennessCentrality).toBe(0);

    const svg = exportCharacterSociogramSvg(starDoc.title, report);
    expect(svg).toContain('data-generator="toonstudio-pagerank-sociogram"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 세계 지도 시공간 이동 감사기가 대륙 양 끝 순간이동 모순을 포착해 최소 시점 간격으로 이완하고 RFC 7946 GeoJSON을 직렬화한다", () => {
    const timeline: DualSubwayTimelineDocument = {
      id: "tl-geo",
      title: "대륙 횡단 연대기",
      tracks: [
        {
          id: "trk-hero",
          label: "이벨린 원정대",
          kind: "character",
          toneToken: "oklch(0.6 0.18 255)",
          canvasColorPreset: "5",
        },
      ],
      events: [
        {
          id: "ev-north",
          title: "북부 빙하 요새 출발",
          chronologicalOrder: 10,
          eraLabel: "1막",
          calendarDateLabel: "1일차",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 1,
          participantTrackIds: ["trk-hero"],
        },
        {
          id: "ev-south",
          title: "남부 항구 도시 회동",
          chronologicalOrder: 11, // 1단위 시간만에 대각선 600km 순간이동!
          eraLabel: "1막",
          calendarDateLabel: "1일차 밤",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 2,
          participantTrackIds: ["trk-hero"],
        },
      ],
      mapPins: [
        {
          id: "pin-n",
          mapId: "world",
          label: "북부 빙하 요새",
          u: 0.08,
          v: 0.1,
          category: "landmark",
          activeFromOrder: 0,
          activeUntilOrder: null,
          linkedEventIds: ["ev-north"],
        },
        {
          id: "pin-s",
          mapId: "world",
          label: "남부 자유항",
          u: 0.92,
          v: 0.88,
          category: "city",
          activeFromOrder: 0,
          activeUntilOrder: null,
          linkedEventIds: ["ev-south"],
        },
      ],
    };

    const audit = auditSubwayWorldTravelPhysics(timeline, "fantasy-carriage");
    expect(audit.physicsClean).toBe(false);
    expect(audit.violations.length).toBe(1);
    expect(audit.violations[0]!.distanceKm).toBeGreaterThan(500);

    const relaxed = relaxSubwayImpossibleTravelDelays(timeline, "fantasy-carriage");
    expect(relaxed.afterReport.physicsClean).toBe(true);
    expect(relaxed.afterReport.violations.length).toBe(0);
    expect(relaxed.nextDocument.events[1]!.chronologicalOrder).toBeGreaterThanOrEqual(20);

    const geoJsonRaw = exportSubwayWorldAtlasGeoJson(relaxed.nextDocument);
    const parsed = JSON.parse(geoJsonRaw) as {
      type: string;
      features: { geometry: { type: string } }[];
    };
    expect(parsed.type).toBe("FeatureCollection");
    expect(parsed.features.some((f) => f.geometry.type === "Point")).toBe(true);
    expect(parsed.features.some((f) => f.geometry.type === "LineString")).toBe(true);
  });

  it("3) 연속 대본 계량문체학 엔진이 근접 상투어 반복과 인물 말투 겹침을 적발하고 대사 원문 손실 없이 지문 상투어를 자동 보관·변주한다", () => {
    const scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-1",
        episodeId: "ep-1",
        title: "시계탑 대치",
        orderIndex: 0,
        cutNotes: "대치",
        body: [
          "갑자기 차가운 바람이 불어왔다. 이벨린은 갑자기 걸음을 멈추고 말없이 뒤를 돌아보았다.",
          "이벨린: 갑자기 왜 나를 부른 거죠?",
          "카시안: 갑자기 부른 건 그쪽도 마찬가지 아닌가?",
          "카시안은 말없이 서류를 내밀며 갑자기 시선을 거두었다.",
        ].join("\n"),
      },
    ];

    const audit = analyzeScriveningsStylometryAndEchoes(scenes);
    expect(audit.herdansLexicalC).toBeGreaterThan(0.5);
    expect(audit.shannonEntropyBits).toBeGreaterThan(2.5);
    expect(audit.echoFindings.some((f) => f.stem === "갑자기" && f.isStockCliche)).toBe(true);
    expect(audit.actionableClicheSceneCount).toBe(1);

    const diversified = diversifyScriveningsProximityEchoes(scenes, [], "2026-12-21T00:00:00.000Z");
    expect(diversified.replacedCount).toBeGreaterThanOrEqual(3);
    expect(diversified.nextSnapshots.length).toBe(1);
    // 캐릭터 대사 속 '갑자기'는 한 글자도 바뀌지 않고 100% 보존되어야 한다!
    expect(diversified.nextScenes[0]!.body).toContain("이벨린: 갑자기 왜 나를 부른 거죠?");
    expect(diversified.nextScenes[0]!.body).toContain(
      "카시안: 갑자기 부른 건 그쪽도 마찬가지 아닌가?",
    );

    const afterAudit = analyzeScriveningsStylometryAndEchoes(diversified.nextScenes);
    expect(afterAudit.actionableClicheSceneCount).toBe(0);
  });

  it("4) 한지 수묵 담채(커피링 습윤 경계 & 닥섬유 입상화) 커널이 필압 먹선을 보존하며 습윤 테두리 농축과 마스터 ZIP 번들을 검증한다", () => {
    const w = 44;
    const h = 44;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        const dist = Math.hypot(x - 22, y - 22);
        // 중앙 짙은 먹 원판(r <= 12) vs 바깥 한지 여백
        const v = dist <= 12 ? 75 : 244;
        pixels[p] = v;
        pixels[p + 1] = v;
        pixels[p + 2] = v;
        pixels[p + 3] = 255;
      }
    }

    const washed = renderSumieWetInkWashRgba(
      { width: w, height: h, pixels },
      { wetEdgeStrength: 1.1, colorTintRetention: 0 },
    );
    const centerInk = washed.pixels[(22 * w + 22) * 4]!;
    const paperOuter = washed.pixels[(2 * w + 2) * 4]!;
    expect(centerInk).toBeLessThan(paperOuter - 100);

    const doc = createPlotrDocumentFromTemplate("proj-sumie", "regression-hunter");
    const baked = bakeCutSumieWetInkWashOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-sumie-wet-ink-wash");

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("world/world-atlas.geojson");
    expect(zipPaths).toContain("manifest/character-pagerank-sociogram.svg");
  });

  it("5) 실마운트 UI E2E에서 소시오그램(.svg)·GeoJSON 아틀라스/순간이동 이완·상투어 변주·수묵 담채 베이킹이 동작하고 전 모듈 줄 수·위생 가드레일을 통과한다", () => {
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const doc = createPlotrDocumentFromTemplate("proj-r21-ui", "rofan");

    // 1) StoryDialogueNetworkCard: PageRank 배지 & 소시오그램(.svg) 내보내기
    render(<StoryDialogueNetworkCard document={doc} onUpdateDocument={() => undefined} />);
    expect(screen.getByTestId("story-dialogue-pagerank-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-sociogram-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-pagerank-sociogram\.svg$/u),
      expect.stringContaining("toonstudio-pagerank-sociogram"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryCutRevisionDiffBar: 한지 수묵 담채화 베이킹 콜백 실행
    let bakedNotice = "";
    render(
      <StoryCutRevisionDiffBar
        document={doc}
        cut={doc.cuts[0]!}
        onRunRasterEdit={(updater, notice) => {
          const next = updater(doc);
          expect(next.cuts[0]!.generatedImage?.model).toBe("local-sumie-wet-ink-wash");
          bakedNotice = notice;
        }}
      />,
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-sumie-btn-${doc.cuts[0]!.id}`));
    expect(bakedNotice).toContain("수묵 담채화");
    cleanup();

    // 3) PlotrDualSubwayTimelineView: 순간이동 시점 자동 이완 & GeoJSON 아틀라스(.geojson) 출고
    let latestTimeline: DualSubwayTimelineDocument = {
      ...doc.subwayTimeline,
      tracks: [
        { id: "t1", label: "주인공", kind: "character", toneToken: "oklch(0.6 0.18 255)", canvasColorPreset: "5" },
      ],
      events: [
        { id: "e1", title: "북부 성채", chronologicalOrder: 1, eraLabel: "1막", calendarDateLabel: "1화", narrativeEpisodeOrder: 1, narrativeSceneIndex: 1, participantTrackIds: ["t1"] },
        { id: "e2", title: "남부 항구", chronologicalOrder: 1, eraLabel: "1막", calendarDateLabel: "1화", narrativeEpisodeOrder: 1, narrativeSceneIndex: 2, participantTrackIds: ["t1"] },
      ],
      mapPins: [
        { id: "p1", mapId: "w", label: "북부", u: 0.05, v: 0.05, category: "landmark", activeFromOrder: 0, activeUntilOrder: null, linkedEventIds: ["e1"] },
        { id: "p2", mapId: "w", label: "남부", u: 0.95, v: 0.95, category: "city", activeFromOrder: 0, activeUntilOrder: null, linkedEventIds: ["e2"] },
      ],
    };
    render(
      <PlotrDualSubwayTimelineView
        document={latestTimeline}
        onChange={(next) => {
          latestTimeline = next;
        }}
      />,
    );
    fireEvent.click(screen.getByTestId("subway-relax-travel-delays-btn"));
    expect(auditSubwayWorldTravelPhysics(latestTimeline).physicsClean).toBe(true);
    fireEvent.click(screen.getByTestId("subway-export-geojson-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.geojson$/u),
      expect.stringContaining('"FeatureCollection"'),
      "application/geo+json;charset=utf-8",
    );
    cleanup();

    // 4) PlotrScriveningsCodexView: 계량문체학 배지 & 근접 상투어 시각 변주
    let patchedScenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-ui-1",
        episodeId: "ep-1",
        title: "연회장",
        orderIndex: 0,
        cutNotes: "연회장 조우",
        body: "갑자기 문이 열리고 말없이 걸어 들어온 그가 갑자기 멈춰 섰다.",
      },
    ];
    render(
      <PlotrScriveningsCodexView
        scenes={patchedScenes}
        snapshots={[]}
        codexEntries={doc.codexEntries}
        onChange={(patch) => {
          patchedScenes = patch.scenes;
        }}
      />,
    );
    expect(screen.getByTestId("scrivenings-stylometry-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("scrivenings-diversify-echoes-btn"));
    expect(analyzeScriveningsStylometryAndEchoes(patchedScenes).actionableClicheSceneCount).toBe(0);

    const leafFiles450 = [
      "story-dialogue-pagerank-sociogram.ts",
      "story-subway-geodesic-world-atlas.ts",
      "story-scrivenings-stylometry-cliche.ts",
      "story-sumie-wet-ink-wash-filter.ts",
      "StoryDialogueNetworkCard.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of leafFiles450) {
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

    for (const containerView of [
      "StoryBeatDualSubwayTimelineView.tsx",
      "StoryBeatScriveningsCodexView.tsx",
    ]) {
      const src = readFileSync(resolve(__dirname, containerView), "utf8");
      expect(src.split("\n").length, `${containerView} <= 800 lines`).toBeLessThanOrEqual(800);
      expect(src, containerView).not.toMatch(/:\s*any\b/u);
      expect(src, containerView).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    }

    const selfTestSrc = readFileSync(
      resolve(__dirname, "story-atelier-pagerank-geodesic-stylometry-sumie.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
