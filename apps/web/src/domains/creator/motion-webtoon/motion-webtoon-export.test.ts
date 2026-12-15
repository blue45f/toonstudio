import { afterEach, describe, expect, it, vi } from "vitest";

import { muxMp4 } from "../timeline/webcodecs-mp4";
import { muxWebm } from "../studio-webcodecs-webm";
import { synthesizeMotionEpisodeAudio } from "./motion-webtoon-audio-bounce";
import {
  coverFitSize,
  drawMotionFrame,
  exportMotionEpisode,
  motionExportFileName,
  motionExportMimeType,
  planMotionExportFrames,
  resolveMotionExportPlan,
  type MotionExportCapabilities,
} from "./motion-webtoon-export";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionCut,
  type MotionEpisode,
} from "./motion-webtoon-model";

const BOTH: MotionExportCapabilities = { avc: true, vp: true };
const NONE: MotionExportCapabilities = { avc: false, vp: false };

describe("resolveMotionExportPlan — 포맷 선택", () => {
  it("GIF 요청은 역량과 무관하게 항상 GIF다", () => {
    for (const caps of [BOTH, NONE]) {
      const plan = resolveMotionExportPlan("gif", caps);
      expect(plan.format).toBe("gif");
      expect(plan.pipeline).toBe("gif");
      expect(plan.fellBack).toBe(false);
    }
  });

  it("MP4 요청: avc가 있으면 MP4, 없으면 WebM, 그것도 없으면 GIF로 폴백한다", () => {
    expect(resolveMotionExportPlan("mp4", BOTH)).toMatchObject({ format: "mp4", pipeline: "webcodecs-avc", fellBack: false });
    expect(resolveMotionExportPlan("mp4", { avc: false, vp: true })).toMatchObject({ format: "webm", pipeline: "webcodecs-vp", fellBack: true });
    expect(resolveMotionExportPlan("mp4", NONE)).toMatchObject({ format: "gif", pipeline: "gif", fellBack: true });
  });

  it("WebM 요청: vp가 있으면 WebM, 없으면 MP4, 그것도 없으면 GIF로 폴백한다", () => {
    expect(resolveMotionExportPlan("webm", BOTH)).toMatchObject({ format: "webm", pipeline: "webcodecs-vp", fellBack: false });
    expect(resolveMotionExportPlan("webm", { avc: true, vp: false })).toMatchObject({ format: "mp4", pipeline: "webcodecs-avc", fellBack: true });
    expect(resolveMotionExportPlan("webm", NONE)).toMatchObject({ format: "gif", pipeline: "gif", fellBack: true });
  });

  it("모든 계획에는 한/영 사유가 있다", () => {
    for (const caps of [BOTH, NONE, { avc: true, vp: false }, { avc: false, vp: true }]) {
      for (const format of ["gif", "mp4", "webm"] as const) {
        const plan = resolveMotionExportPlan(format, caps);
        expect(plan.reasonKo.length).toBeGreaterThan(0);
        expect(plan.reasonEn.length).toBeGreaterThan(0);
        expect(plan.requested).toBe(format);
      }
    }
  });
});

describe("파일명·MIME", () => {
  it("motionExportFileName은 기본 3:4에서는 `<제목>-motion.<확장자>`, 9:16·1:1에서는 화면비 슬러그를 포함한다", () => {
    expect(motionExportFileName("나의 회차", "mp4")).toBe("나의 회차-motion.mp4");
    expect(motionExportFileName("나의 회차", "mp4", "3:4")).toBe("나의 회차-motion.mp4");
    expect(motionExportFileName("나의 회차", "mp4", "9:16")).toBe("나의 회차-9x16-motion.mp4");
    expect(motionExportFileName("나의 회차", "webm", "1:1")).toBe("나의 회차-1x1-motion.webm");
    expect(motionExportFileName("", "gif")).toBe("toonstudio-motion.gif");
    expect(motionExportMimeType("webm")).toBe("video/webm");
    expect(motionExportMimeType("mp4")).toBe("video/mp4");
    expect(motionExportMimeType("gif")).toBe("image/gif");
  });
});

function cut(id: string, durationSeconds: number): MotionCut {
  return {
    id,
    imageUrl: `https://example.test/${id}.png`,
    altKo: id,
    altEn: id,
    direction: { ...defaultCutDirection(), durationSeconds },
    transitionIn: "cut",
    bgm: defaultCutBgmCue(),
    dialogues: [],
  };
}

function episode(cuts: MotionCut[]): MotionEpisode {
  return { id: "ep-1", titleKo: "회차", titleEn: "Episode", characters: [], cuts };
}

describe("컷 이미지 내보내기", () => {
  afterEach(() => vi.unstubAllGlobals());

  function mockImageRendering(sources: Readonly<Record<string, readonly [number, number]>>) {
    const urls: string[] = [];
    vi.stubGlobal("Image", class {
      naturalWidth = 0;
      naturalHeight = 0;
      url = "";
      onload?: () => void;
      onerror?: () => void;

      set src(url: string) {
        this.url = url;
        urls.push(url);
        queueMicrotask(() => {
          const size = sources[url];
          if (!size) {
            this.onerror?.();
            return;
          }
          [this.naturalWidth, this.naturalHeight] = size;
          this.onload?.();
        });
      }
    });

    const drawImage = vi.fn<(image: { url: string }) => void>();
    const fillText = vi.fn<(text: string) => void>();
    const context = {
      fillRect: vi.fn(), save: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
      scale: vi.fn(), restore: vi.fn(), drawImage, fillText,
      getImageData: (_x: number, _y: number, width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4).fill(255),
      }),
    };
    const createElement = vi.fn(() => ({ width: 0, height: 0, getContext: () => context }));
    vi.stubGlobal("document", { createElement });
    return { createElement, drawImage, fillText, urls };
  }

  it.each([
    ["", [], "이미지가 비었을 때"],
    ["   ", [], "이미지가 공백일 때"],
    ["https://example.test/failed.png", ["https://example.test/failed.png", "https://example.test/failed.png"], "두 이미지 요청이 실패했을 때"],
    ["https://example.test/zero.png", ["https://example.test/zero.png"], "이미지 크기가 0일 때"],
  ] as const)("%j (%j) %s 해당 컷을 알리고 빈 GIF를 만들지 않는다", async (imageUrl, attempts, _description) => {
    const valid = cut("valid", 2);
    const broken = { ...cut("broken", 2), imageUrl };
    const { createElement, urls } = mockImageRendering({ [valid.imageUrl]: [32, 16], "https://example.test/zero.png": [0, 16] });
    const onProgress = vi.fn();
    await expect(exportMotionEpisode(episode([valid, broken]), {
      format: "gif", fps: 1, width: 2, height: 2, onProgress,
    })).rejects.toMatchObject({ name: "MotionExportImageError", cutNumber: 2 });
    expect(urls).toEqual([valid.imageUrl, ...attempts]);
    expect(createElement).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it("정상 컷과 대사를 그려 자막 번인·마스터 .wav·동반 .srt/.vtt를 함께 만든다", async () => {
    const first: MotionCut = {
      ...cut("first", 2),
      dialogues: [{ id: "d1", text: "봉인된 문이 열렸어!", characterId: "c1", startOffsetSeconds: 0 }],
    };
    const second = cut("second", 2);
    const epWithChar: MotionEpisode = {
      id: "ep-1",
      titleKo: "회차",
      titleEn: "Episode",
      characters: [{ id: "c1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [first, second],
    };
    const { drawImage, fillText, urls } = mockImageRendering({
      [first.imageUrl]: [32, 16],
      [second.imageUrl]: [16, 32],
    });
    const onProgress = vi.fn();
    const output = await exportMotionEpisode(epWithChar, {
      format: "gif",
      fps: 1,
      width: 240,
      height: 320,
      includeAudio: true,
      burnInCaptions: true,
      includeSubtitles: true,
      captionStyle: { position: "top", size: "large" },
      onProgress,
    });
    expect(output.blob.type).toBe("image/gif");
    expect(output.fileName).toBe("회차-motion.gif");
    expect(output.wavBlob?.type).toBe("audio/wav");
    expect(output.captionsBurnedIn).toBe(true);
    expect(output.captionCueCount).toBe(1);
    expect(output.srtFileName).toBe("회차-captions.srt");
    expect(output.vttFileName).toBe("회차-captions.vtt");
    const vttText = await output.vttBlob!.text();
    expect(vttText).toContain("line:10%");
    expect(vttText).toContain("봉인된 문이 열렸어!");
    expect(fillText).toHaveBeenCalled();
    expect(urls).toEqual([first.imageUrl, second.imageUrl]);
    expect(drawImage).toHaveBeenCalledTimes(4);
    expect(onProgress).toHaveBeenLastCalledWith(1);

    const reelsOut = await exportMotionEpisode(epWithChar, {
      format: "gif",
      fps: 1,
      aspectRatio: "9:16",
      width: 144,
      height: 256,
      burnInCaptions: true,
      includeSubtitles: true,
      includeCueSheetCsv: true,
      captionStyle: { position: "bottom", size: "medium" },
    });
    expect(reelsOut.aspectRatio).toBe("9:16");
    expect(reelsOut.width).toBe(144);
    expect(reelsOut.height).toBe(256);
    expect(reelsOut.fileName).toBe("회차-9x16-motion.gif");
    expect(reelsOut.cueSheetCsvFileName).toBe("회차-9x16-cuesheet.csv");
    const reelsVtt = await reelsOut.vttBlob!.text();
    expect(reelsVtt).toContain("line:76%");
    const reelsCsv = await reelsOut.cueSheetCsvBlob!.text();
    expect(reelsCsv).toContain("9:16,720x1280");
  });

  it("drawMotionFrame이 flash·fade 전환 구간 동안 오프스크린 오버레이 사각형을 합성한다", () => {
    const fillRectCalls: Array<{ x: number; y: number; w: number; h: number; fillStyle: string; alpha: number }> = [];
    const mockState = {
      fillStyle: "",
      globalAlpha: 1,
      filter: "none",
      fillRect: (x: number, y: number, w: number, h: number): void => {
        fillRectCalls.push({
          x,
          y,
          w,
          h,
          fillStyle: String(mockState.fillStyle),
          alpha: mockState.globalAlpha,
        });
      },
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
    };
    const mockCtx = mockState as unknown as CanvasRenderingContext2D;

    const fakeImage = { source: {} as CanvasImageSource, width: 720, height: 960 };
    const neutralValues = { scale: 1, x: 0, y: 0, rotationDeg: 0, opacity: 1 };

    drawMotionFrame(mockCtx, fakeImage, neutralValues, 720, 960, {
      kind: "flash",
      cutLocalSeconds: 0.05,
    });
    expect(fillRectCalls).toHaveLength(2);
    expect(fillRectCalls[1]?.fillStyle).toBe("#ffffff");
    expect(fillRectCalls[1]?.alpha).toBeGreaterThan(0.5);

    fillRectCalls.length = 0;
    drawMotionFrame(mockCtx, fakeImage, neutralValues, 720, 960, {
      kind: "flash",
      cutLocalSeconds: 0.8,
    });
    expect(fillRectCalls).toHaveLength(1);
  });

  it("오프라인 합성 오디오를 MP4(sowt)와 WebM(A_PCM/INT/LIT) 듀얼 트랙 컨테이너로 멀티플렉싱한다", () => {
    const ep = episode([
      {
        ...cut("c1", 2),
        transitionIn: "flash",
        bgm: { sceneMood: "tension", crossfadeSeconds: 0.5, duckingDb: -6 },
        sfxCues: [{ kind: "impact", atSeconds: 0.05 }],
      },
    ]);
    const bounced = synthesizeMotionEpisodeAudio(ep, { sampleRate: 22050, channels: 1 });
    const avcC = new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 1, 0x67, 1, 0, 1, 0x68]);

    const mp4 = muxMp4({
      width: 64,
      height: 64,
      codecPrivate: avcC,
      samples: [{ data: new Uint8Array([0x65, 0x01]), timestampUs: 0, durationUs: 2_000_000, keyFrame: true }],
      audioTrack: {
        pcmS16Le: bounced.pcmS16Le,
        sampleRate: bounced.sampleRate,
        channels: bounced.channels,
      },
    });
    expect(mp4.hasAudioTrack).toBe(true);
    const mp4Ascii = new TextDecoder("latin1").decode(mp4.bytes);
    expect(mp4Ascii).toContain("avc1");
    expect(mp4Ascii).toContain("sowt");
    expect(mp4Ascii).toContain("soun");

    const webm = muxWebm({
      track: { codecId: "V_VP9", width: 64, height: 64 },
      frames: [{ data: new Uint8Array([0x9d, 0x01]), timestampUs: 0, durationUs: 2_000_000, keyFrame: true }],
      audioTrack: {
        codecId: "A_PCM/INT/LIT",
        sampleRate: bounced.sampleRate,
        channels: bounced.channels,
        bitDepth: 16,
      },
      audioFrames: bounced.packets,
    });
    expect(webm.hasAudioTrack).toBe(true);
    const webmAscii = new TextDecoder("latin1").decode(webm.bytes);
    expect(webmAscii).toContain("V_VP9");
    expect(webmAscii).toContain("A_PCM/INT/LIT");
  });
});

describe("planMotionExportFrames — 프레임 계획", () => {
  it("총 길이는 컷 길이 합과 같고 프레임 수는 fps × 길이이다", () => {
    const plan = planMotionExportFrames(episode([cut("a", 2), cut("b", 4)]), 10);
    expect(plan.durationSeconds).toBe(6);
    expect(plan.frames).toHaveLength(60);
    expect(plan.fps).toBe(10);
  });

  it("컷 경계에서 cutIndex가 바뀌고 로컬 시각이 0부터 다시 시작한다", () => {
    const plan = planMotionExportFrames(episode([cut("a", 2), cut("b", 4)]), 10);
    const boundary = plan.frames[20]!;
    expect(boundary.atSeconds).toBeCloseTo(2, 10);
    expect(boundary.cutIndex).toBe(1);
    expect(boundary.cutLocalSeconds).toBeCloseTo(0, 10);
    const before = plan.frames[19]!;
    expect(before.cutIndex).toBe(0);
    expect(before.cutLocalSeconds).toBeCloseTo(1.9, 10);
  });

  it("마지막 프레임은 마지막 컷 안에 머문다", () => {
    const plan = planMotionExportFrames(episode([cut("a", 2), cut("b", 4)]), 10);
    const last = plan.frames[plan.frames.length - 1]!;
    expect(last.cutIndex).toBe(1);
    expect(last.cutLocalSeconds).toBeLessThan(4);
    expect(last.cutLocalSeconds).toBeGreaterThan(3.8);
  });

  it("컷 길이는 모델 클램프(2~30초)를 따른다", () => {
    const plan = planMotionExportFrames(episode([cut("a", 100)]), 10);
    expect(plan.durationSeconds).toBe(30);
  });
});

describe("coverFitSize", () => {
  it("가로로 긴 이미지는 높이에 맞춰 확대된다", () => {
    const fitted = coverFitSize(1000, 500, 720, 960);
    expect(fitted.height).toBe(960);
    expect(fitted.width).toBe(1920);
  });

  it("세로로 긴 이미지는 너비에 맞춰 확대된다", () => {
    const fitted = coverFitSize(500, 1000, 720, 960);
    expect(fitted.width).toBe(720);
    expect(fitted.height).toBe(1440);
  });

  it("잘못된 이미지 크기는 프레임 크기로 떨어진다", () => {
    expect(coverFitSize(0, 0, 720, 960)).toEqual({ width: 720, height: 960 });
  });
});
