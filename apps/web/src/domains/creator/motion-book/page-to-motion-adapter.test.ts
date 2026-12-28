import { describe, expect, it } from "vitest";

import type { PageState } from "../project/page-state";
import type { MotionEpisode } from "../motion-webtoon/motion-webtoon-model";
import {
  adaptPageToMotionBook,
  mapSerialAssetsToParallaxLayers,
  motionEpisodeToPageState,
  type MotionBookSerialAssetInput,
} from "./page-to-motion-adapter";

function makeSamplePage(): PageState {
  return {
    id: "page-1",
    name: "1화 1쪽",
    canvasW: 720,
    canvasH: 1000,
    bg: "#ffffff",
    bgGrad: null,
    elements: [
      { id: "cut-left", type: "frame", x: 20, y: 20, width: 320, height: 300 },
      { id: "cut-right", type: "frame", x: 380, y: 20, width: 320, height: 300 },
      {
        id: "cut-bottom",
        type: "frame",
        x: 20,
        y: 360,
        width: 680,
        height: 580,
        storyBeat: { type: "turn", summary: "옥상에서 마주치는 순간" },
      },
      {
        id: "dlg-1",
        type: "bubble",
        variant: "speech",
        text: "안녕하세요, 오늘 드디어 시작하는 날이에요.",
        x: 40,
        y: 60,
        width: 240,
        height: 60,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      },
      {
        id: "img-bg",
        type: "image",
        src: "data:image/png;base64,YQ==",
        x: 20,
        y: 360,
        width: 680,
        height: 580,
        rotation: 0,
      },
    ],
  };
}

const SAMPLE_SERIAL_ASSETS: readonly MotionBookSerialAssetInput[] = [
  {
    assetId: "bg-1",
    name: "노을 하늘",
    role: "serial-bg",
    contentHash: `sha256:${"a".repeat(64)}`,
    palette: ["#223344", "#556677"],
  },
  {
    assetId: "bg-2",
    name: "옥상 난간",
    role: "serial-bg",
    contentHash: `sha256:${"b".repeat(64)}`,
    palette: ["#334455"],
  },
  {
    assetId: "fg-1",
    name: "주인공 정면",
    role: "serial-fg",
    contentHash: `sha256:${"c".repeat(64)}`,
    palette: ["#ddeeff"],
  },
  {
    assetId: "prop-1",
    name: "빗줄기 소품",
    role: "serial-prop",
    contentHash: `sha256:${"d".repeat(64)}`,
    palette: ["#99aabb"],
  },
];

describe("page-to-motion-adapter", () => {
  it("serial-fg/bg/prop 자산을 지정된 2.5D 깊이 평면으로 매핑한다", () => {
    const mapped = mapSerialAssetsToParallaxLayers(SAMPLE_SERIAL_ASSETS);
    const byPlane = new Map(mapped.layers.map((layer) => [layer.planeId, layer]));

    expect(byPlane.get("bg-sky")?.zDepthOverride).toBe(-2.0);
    expect(byPlane.get("mid-env")?.zDepthOverride).toBe(-0.9);
    expect(byPlane.get("character")?.zDepthOverride).toBe(0.0);
    expect(byPlane.get("foreground-fx")?.zDepthOverride).toBe(0.72);
    expect(mapped.resolvedByPlane["bg-sky"]?.assetId).toBe("bg-1");
    expect(mapped.resolvedByPlane["mid-env"]?.assetId).toBe("bg-2");
    expect(mapped.resolvedByPlane.character?.assetId).toBe("fg-1");
    expect(mapped.resolvedByPlane["foreground-fx"]?.assetId).toBe("prop-1");
  });

  it("LTR·RTL 진행 방향에 따라 컷 순서를 정렬하고 클램프된 가이드 뷰 영역을 만든다", () => {
    const page = makeSamplePage();
    const ltr = adaptPageToMotionBook({ page, progressionDirection: "ltr", serialAssets: SAMPLE_SERIAL_ASSETS });
    const rtl = adaptPageToMotionBook({ page, progressionDirection: "rtl", serialAssets: SAMPLE_SERIAL_ASSETS });

    expect(ltr.regions.map((r) => r.panelId)).toEqual(["cut-left", "cut-right", "cut-bottom"]);
    expect(rtl.regions.map((r) => r.panelId)).toEqual(["cut-right", "cut-left", "cut-bottom"]);
    for (const region of ltr.regions) {
      expect(region.viewportBox.x).toBeGreaterThanOrEqual(0);
      expect(region.viewportBox.y).toBeGreaterThanOrEqual(0);
      expect(region.viewportBox.x + region.viewportBox.width).toBeLessThanOrEqual(720);
      expect(region.viewportBox.y + region.viewportBox.height).toBeLessThanOrEqual(1000);
      expect(region.targetMagnification).toBeGreaterThanOrEqual(1.25);
      expect(region.targetMagnification).toBeLessThanOrEqual(2.2);
    }
  });

  it("한국어 대사 길이에 따라 computeDialoguePacingPlan 기반 홀드 시간을 산출하고 씬을 구성한다", () => {
    const page = makeSamplePage();
    const result = adaptPageToMotionBook({ page, serialAssets: SAMPLE_SERIAL_ASSETS });

    // 대사 있는 첫 컷(16음절+호흡 300ms)은 무대사 컷보다 긴 홀드 시간을 가진다.
    expect(result.cutHoldsMs[0]!).toBeGreaterThan(result.cutHoldsMs[1]!);
    expect(result.scenes).toHaveLength(3);
    expect(result.scenes[0]?.layers.some((layer) => layer.planeId === "speech-balloon")).toBe(true);
    expect(result.motionEpisode.cuts[0]?.dialogues[0]?.text).toContain("안녕하세요");
  });

  it("프레임이 없는 페이지는 전체 쪽 단일 컷으로 폴백한다", () => {
    const page: PageState = {
      id: "blank",
      canvasW: 800,
      canvasH: 1200,
      bg: "#fff",
      bgGrad: null,
      elements: [],
    };
    const result = adaptPageToMotionBook({ page });
    expect(result.regions).toHaveLength(1);
    expect(result.regions[0]?.panelId).toBe("blank-full");
  });

  it("MotionEpisode를 PageState로 투영해 가이드 뷰·패럴랙스 어댑터에 직결한다", () => {
    const episode: MotionEpisode = {
      id: "ep-9",
      titleKo: "테스트 회차",
      titleEn: "Test Episode",
      characters: [{ id: "c1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "c-1",
          imageUrl: "data:image/png;base64,YQ==",
          altKo: "첫 컷",
          altEn: "Cut 1",
          direction: { cameraMove: "zoom-in", durationSeconds: 4, intensity: 0.5 },
          transitionIn: "cut",
          bgm: { sceneMood: "daily", crossfadeSeconds: 1 },
          dialogues: [{ id: "d1", text: "오늘 밤 출발하자.", characterId: "c1", startOffsetSeconds: 0 }],
        },
        {
          id: "c-2",
          imageUrl: "",
          altKo: "둘째 컷",
          altEn: "Cut 2",
          direction: { cameraMove: "static", durationSeconds: 3, intensity: 0.4 },
          transitionIn: "fade",
          bgm: { sceneMood: "tension", crossfadeSeconds: 1 },
          dialogues: [],
        },
      ],
    };
    const page = motionEpisodeToPageState(episode);
    const adapted = adaptPageToMotionBook({ page });
    expect(adapted.regions).toHaveLength(2);
    expect(adapted.cutImageUrls["c-1"]).toBe("data:image/png;base64,YQ==");
    expect(adapted.motionEpisode.cuts[0]?.dialogues[0]?.text).toBe("오늘 밤 출발하자.");
  });
});
