/**
 * Bodymovin / Lottie v5.7.14 벡터·래스터 하이브리드 모션 웹툰 애니매틱 컴파일러(`.lottie.json`),
 * 무결성 검증기 및 방송 송출 표준 SMPTE RP 219-1 HD 컬러바 + 2-Pop 리더 슬레이트(`.svg`) 생성 엔진.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type StoryMovieClip,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";
import { parseOklchTokenComponents } from "./story-oklch-palette-harmony";

export interface CompileMovieLottieOptions {
  readonly frameRate?: 24 | 30 | 60;
  readonly includeRasterAssets?: boolean;
}

export interface LottieIntegrityReport {
  readonly valid: boolean;
  readonly version: string;
  readonly frameRate: number;
  readonly width: number;
  readonly height: number;
  readonly totalFrames: number;
  readonly durationSec: number;
  readonly layerCount: number;
  readonly assetCount: number;
  readonly keyframeCount: number;
}

interface LottieKeyframe {
  readonly t: number;
  readonly s: readonly number[];
  readonly i?: { readonly x: readonly number[]; readonly y: readonly number[] };
  readonly o?: { readonly x: readonly number[]; readonly y: readonly number[] };
}

const EASE_STD = Object.freeze({
  o: Object.freeze({ x: Object.freeze([0.22]), y: Object.freeze([1]) }),
  i: Object.freeze({ x: Object.freeze([0.36]), y: Object.freeze([1]) }),
});

function escapeXml(raw: string): string {
  return raw.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

function linearChannelToSrgbUnit(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  const enc = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Number(Math.max(0, Math.min(1, enc)).toFixed(4));
}

/** OKLCH 토큰을 헥스·문자열 색상 표기 없이 Lottie 표준 정규화 색 배열 `[r, g, b, 1]`(`0..1`)로 직접 변환한다. */
export function oklchTokenToLottieRgbaUnit(token: string): readonly [number, number, number, number] {
  const { L, a, b } = parseOklchTokenComponents(token);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    linearChannelToSrgbUnit(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearChannelToSrgbUnit(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearChannelToSrgbUnit(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    1,
  ] as const;
}

function resolveStageDimensions(aspectRatio: StoryMovieTimelineState["aspectRatio"]): {
  readonly width: number;
  readonly height: number;
} {
  if (aspectRatio === "9:16") return { width: 1080, height: 1920 };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

function buildClipCameraKeyframes(
  clip: StoryMovieClip,
  inFrame: number,
  outFrame: number,
  stageW: number,
  stageH: number,
): {
  readonly positionKfs: readonly LottieKeyframe[];
  readonly scaleKfs: readonly LottieKeyframe[];
  readonly opacityKfs: readonly LottieKeyframe[];
} {
  const cx = stageW * 0.5;
  const cy = stageH * 0.5;
  const span = Math.max(2, outFrame - inFrame);

  let positionKfs: LottieKeyframe[] = [
    { t: inFrame, s: [cx, cy, 0], ...EASE_STD },
    { t: outFrame, s: [cx, cy, 0] },
  ];
  let scaleKfs: LottieKeyframe[] = [
    { t: inFrame, s: [100, 100, 100], ...EASE_STD },
    { t: outFrame, s: [100, 100, 100] },
  ];

  if (clip.cameraMotion === "zoom-in") {
    const s0 = clip.reversed ? 114 : 100;
    const s1 = clip.reversed ? 100 : 114;
    scaleKfs = [{ t: inFrame, s: [s0, s0, 100], ...EASE_STD }, { t: outFrame, s: [s1, s1, 100] }];
  } else if (clip.cameraMotion === "pan-down") {
    const dy = Number((stageH * 0.045).toFixed(1));
    scaleKfs = [{ t: inFrame, s: [112, 112, 100], ...EASE_STD }, { t: outFrame, s: [112, 112, 100] }];
    positionKfs = [
      { t: inFrame, s: [cx, clip.reversed ? cy + dy : cy - dy, 0], ...EASE_STD },
      { t: outFrame, s: [cx, clip.reversed ? cy - dy : cy + dy, 0] },
    ];
  } else if (clip.cameraMotion === "shake") {
    const steps = 6;
    const shakeBuf = new Float64Array((steps + 1) * 3);
    for (let k = 0; k <= steps; k += 1) {
      const u = k / steps;
      const damp = Math.exp(-u * 2.4);
      shakeBuf[k * 3] = Math.round(inFrame + u * span);
      shakeBuf[k * 3 + 1] = Number((cx + Math.sin(u * Math.PI * 6) * stageW * 0.018 * damp).toFixed(1));
      shakeBuf[k * 3 + 2] = Number((cy + Math.cos(u * Math.PI * 5) * stageH * 0.012 * damp).toFixed(1));
    }
    positionKfs = [];
    for (let k = 0; k <= steps; k += 1) {
      positionKfs.push({
        t: shakeBuf[k * 3] ?? inFrame,
        s: [shakeBuf[k * 3 + 1] ?? cx, shakeBuf[k * 3 + 2] ?? cy, 0],
        ...(k < steps ? EASE_STD : {}),
      });
    }
    scaleKfs = [{ t: inFrame, s: [105, 105, 100], ...EASE_STD }, { t: outFrame, s: [105, 105, 100] }];
  }

  const fadeFrames = Math.max(2, Math.min(12, Math.round(span * 0.2)));
  const opacityKfs: LottieKeyframe[] = clip.fadeIn
    ? [{ t: inFrame, s: [0], ...EASE_STD }, { t: inFrame + fadeFrames, s: [100], ...EASE_STD }]
    : [{ t: inFrame, s: [100], ...EASE_STD }];
  if (clip.fadeOut && outFrame - fadeFrames > inFrame + fadeFrames) {
    opacityKfs.push({ t: outFrame - fadeFrames, s: [100], ...EASE_STD }, { t: outFrame, s: [8] });
  } else {
    opacityKfs.push({ t: outFrame, s: [100] });
  }

  return { positionKfs, scaleKfs, opacityKfs };
}

/**
 * 무비 타임라인 클립(카메라 줌인·세로 패닝·충격 쉐이크·페이드·말풍선 팝인)을
 * 웹·iOS·Android·After Effects 호환 Bodymovin / Lottie v5.7.14 애니메이션 JSON으로 컴파일한다.
 */
export function compileMovieTimelineLottieJson(
  title: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
  options?: CompileMovieLottieOptions,
): string {
  const fr = options?.frameRate ?? 24;
  const includeRasterAssets = options?.includeRasterAssets ?? false;
  const { width, height } = resolveStageDimensions(timeline.aspectRatio);
  const clipCount = timeline.clips.length;

  const inFrames = new Int32Array(Math.max(1, clipCount));
  const outFrames = new Int32Array(Math.max(1, clipCount));
  let frameCursor = 0;
  for (let i = 0; i < clipCount; i += 1) {
    const spanFrames = Math.max(6, Math.round(effectiveClipDurationSec(timeline.clips[i]!) * fr));
    inFrames[i] = frameCursor;
    outFrames[i] = frameCursor + spanFrames;
    frameCursor += spanFrames;
  }
  const totalFrames = Math.max(fr, frameCursor);

  const cutMap = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));
  const moodPaletteOklch: Readonly<Record<string, string>> = {
    sunny: "oklch(0.76 0.12 85)",
    sunset: "oklch(0.62 0.16 42)",
    rain: "oklch(0.46 0.09 242)",
    "neon-night": "oklch(0.38 0.17 295)",
  };
  const borderUnit = oklchTokenToLottieRgbaUnit("oklch(0.92 0.02 250)");
  const identityTr = {
    ty: "tr",
    p: { a: 0, k: [0, 0] },
    a: { a: 0, k: [0, 0] },
    s: { a: 0, k: [100, 100] },
    r: { a: 0, k: 0 },
    o: { a: 0, k: 100 },
  };

  const assets: Record<string, unknown>[] = [];
  const layers: Record<string, unknown>[] = [];
  let layerInd = 1;

  for (let i = 0; i < clipCount; i += 1) {
    const clip = timeline.clips[i]!;
    const ip = inFrames[i] ?? 0;
    const op = outFrames[i] ?? fr;
    const sourceCut = cutMap.get(clip.sourceCutId);
    const fillUnit = oklchTokenToLottieRgbaUnit(
      moodPaletteOklch[sourceCut?.lightingMood ?? "sunset"] ?? "oklch(0.54 0.12 250)",
    );
    const { positionKfs, scaleKfs, opacityKfs } = buildClipCameraKeyframes(clip, ip, op, width, height);

    if (clip.cutSubtitleKo.trim().length > 0) {
      const popEnd = Math.min(op - 1, ip + Math.max(3, Math.round(fr * 0.22)));
      layers.push({
        ddd: 0,
        ind: layerInd++,
        ty: 4,
        nm: `Balloon - ${clip.labelKo}`,
        sr: 1,
        ks: {
          o: { a: 1, k: [{ t: ip, s: [0], ...EASE_STD }, { t: popEnd, s: [96], ...EASE_STD }, { t: op, s: [96] }] },
          r: { a: 0, k: 0 },
          p: { a: 0, k: [width * 0.5, height * 0.82, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 1, k: [{ t: ip, s: [84, 84, 100], ...EASE_STD }, { t: popEnd, s: [100, 100, 100], ...EASE_STD }, { t: op, s: [100, 100, 100] }] },
        },
        ao: 0,
        shapes: [{
          ty: "gr",
          nm: "SpeechBalloonCard",
          it: [
            { ty: "rc", d: 1, s: { a: 0, k: [Math.round(width * 0.78), Math.round(height * 0.11)] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 26 } },
            { ty: "fl", c: { a: 0, k: [0.98, 0.98, 0.99, 1] }, o: { a: 0, k: 95 }, r: 1 },
            identityTr,
          ],
        }],
        ip,
        op,
        st: ip,
        bm: 0,
      });
    }

    if (includeRasterAssets && clip.imageDataUrl) {
      const assetId = `img_cut_${i + 1}`;
      assets.push({ id: assetId, w: width, h: height, u: "", p: clip.imageDataUrl, e: 1 });
      layers.push({
        ddd: 0,
        ind: layerInd++,
        ty: 2,
        nm: `Raster - ${clip.labelKo}`,
        refId: assetId,
        sr: 1,
        ks: {
          o: { a: 1, k: opacityKfs },
          r: { a: 0, k: 0 },
          p: { a: 1, k: positionKfs },
          a: { a: 0, k: [width * 0.5, height * 0.5, 0] },
          s: { a: 1, k: scaleKfs },
        },
        ao: 0,
        ip,
        op,
        st: ip,
        bm: 0,
      });
    }

    layers.push({
      ddd: 0,
      ind: layerInd++,
      ty: 4,
      nm: `Panel - ${clip.labelKo}`,
      sr: 1,
      ks: {
        o: { a: 1, k: opacityKfs },
        r: { a: 0, k: 0 },
        p: { a: 1, k: positionKfs },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 1, k: scaleKfs },
      },
      ao: 0,
      shapes: [{
        ty: "gr",
        nm: "CutFrameGroup",
        it: [
          { ty: "rc", d: 1, s: { a: 0, k: [Math.round(width * 0.92), Math.round(height * 0.9)] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 16 } },
          { ty: "st", c: { a: 0, k: [...borderUnit] }, o: { a: 0, k: 100 }, w: { a: 0, k: 6 }, lc: 2, lj: 2 },
          { ty: "fl", c: { a: 0, k: [...fillUnit] }, o: { a: 0, k: 100 }, r: 1 },
          identityTr,
        ],
      }],
      ip,
      op,
      st: ip,
      bm: 0,
    });
  }

  return JSON.stringify(
    {
      v: "5.7.14",
      fr,
      ip: 0,
      op: totalFrames,
      w: width,
      h: height,
      nm: title.trim() || "ToonStudio Animatic",
      ddd: 0,
      assets,
      layers,
      markers: timeline.clips.map((clip, i) => ({
        tm: inFrames[i] ?? 0,
        dr: Math.max(1, (outFrames[i] ?? fr) - (inFrames[i] ?? 0)),
        cm: clip.labelKo,
      })),
    },
    null,
    2,
  );
}

/** 생성된 Lottie JSON의 Bodymovin v5.7 스키마·키프레임 단조 증가·구간 무결성을 검증한다. */
export function verifyLottieAnimationIntegrity(lottieJsonRaw: string): LottieIntegrityReport {
  const parsed = JSON.parse(lottieJsonRaw) as {
    v?: unknown;
    fr?: unknown;
    op?: unknown;
    w?: unknown;
    h?: unknown;
    assets?: unknown[];
    layers?: { ip?: number; op?: number; ks?: Record<string, { a?: number; k?: { t?: number }[] | number[] }> }[];
  };

  const version = typeof parsed.v === "string" ? parsed.v : "";
  const frameRate = typeof parsed.fr === "number" ? parsed.fr : 0;
  const width = typeof parsed.w === "number" ? parsed.w : 0;
  const height = typeof parsed.h === "number" ? parsed.h : 0;
  const totalFrames = typeof parsed.op === "number" ? parsed.op : 0;
  const layers = Array.isArray(parsed.layers) ? parsed.layers : [];
  const assets = Array.isArray(parsed.assets) ? parsed.assets : [];

  let keyframeCount = 0;
  let valid = version === "5.7.14" && frameRate > 0 && width > 0 && height > 0 && totalFrames > 0;

  for (const layer of layers) {
    const lip = layer.ip ?? -1;
    const lop = layer.op ?? -1;
    if (lip < 0 || lop <= lip || lop > totalFrames) valid = false;
    for (const track of Object.values(layer.ks ?? {})) {
      if (track.a === 1 && Array.isArray(track.k)) {
        let prevT = -Infinity;
        for (const kf of track.k) {
          const t = typeof kf === "object" && kf !== null && typeof kf.t === "number" ? kf.t : NaN;
          if (!Number.isFinite(t) || t < prevT) valid = false;
          prevT = t;
          keyframeCount += 1;
        }
      }
    }
  }

  return Object.freeze({
    valid,
    version,
    frameRate,
    width,
    height,
    totalFrames,
    durationSec: frameRate > 0 ? Number((totalFrames / frameRate).toFixed(2)) : 0,
    layerCount: layers.length,
    assetCount: assets.length,
    keyframeCount,
  });
}

/**
 * 방송 편집실·더빙 스튜디오 싱크 검수용 SMPTE RP 219-1 HD 75% 컬러바 · PLUGE 암부 계조 패치 ·
 * 1kHz `-20 dBFS` 2-Pop(`00:59:58:00`) 리더 슬레이트(`.svg`)를 생성한다.
 */
export function buildSmpteRp219LeaderSlateSvg(
  title: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const totalSec = totalMovieTimelineDurationSec(timeline);
  const cutCount = doc?.cuts.length ?? timeline.clips.length;
  const topBars = [
    "oklch(0.79 0.00 0)",
    "oklch(0.83 0.16 98)",
    "oklch(0.78 0.13 196)",
    "oklch(0.74 0.19 144)",
    "oklch(0.60 0.23 328)",
    "oklch(0.55 0.21 28)",
    "oklch(0.40 0.22 264)",
  ];
  const castellatedBars = [
    "oklch(0.40 0.22 264)",
    "oklch(0.14 0.00 0)",
    "oklch(0.60 0.23 328)",
    "oklch(0.14 0.00 0)",
    "oklch(0.78 0.13 196)",
    "oklch(0.14 0.00 0)",
    "oklch(0.79 0.00 0)",
  ];
  const plugePatches = [
    { label: "-2%", fill: "oklch(0.10 0.00 0)" },
    { label: "0% BLK", fill: "oklch(0.14 0.00 0)" },
    { label: "+2%", fill: "oklch(0.18 0.00 0)" },
    { label: "+4%", fill: "oklch(0.22 0.00 0)" },
  ];

  const barW = Number((1280 / 7).toFixed(2));
  const topSvg = topBars
    .map((fill, idx) => `<rect x="${(idx * barW).toFixed(2)}" y="0" width="${(barW + 0.5).toFixed(2)}" height="432" fill="${fill}" />`)
    .join("");
  const midSvg = castellatedBars
    .map((fill, idx) => `<rect x="${(idx * barW).toFixed(2)}" y="432" width="${(barW + 0.5).toFixed(2)}" height="68" fill="${fill}" />`)
    .join("");
  const plugeSvg = plugePatches
    .map((p, idx) => `<g><rect x="${680 + idx * 140}" y="500" width="140" height="220" fill="${p.fill}" /><text x="${750 + idx * 140}" y="696" text-anchor="middle" font-family="monospace" font-size="13" fill="oklch(0.72 0.02 250)">${p.label}</text></g>`)
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720" data-generator="toonstudio-smpte-rp219-slate">`,
    `  <rect width="1280" height="720" fill="oklch(0.14 0.00 0)" />`,
    `  ${topSvg}`,
    `  ${midSvg}`,
    `  <rect x="0" y="500" width="228" height="220" fill="oklch(0.32 0.09 242)" />`,
    `  <rect x="228" y="500" width="228" height="220" fill="oklch(0.98 0.00 0)" />`,
    `  <rect x="456" y="500" width="224" height="220" fill="oklch(0.30 0.12 308)" />`,
    `  ${plugeSvg}`,
    `  <rect x="280" y="138" width="720" height="236" rx="18" fill="oklch(0.15 0.015 255 / 0.92)" stroke="oklch(0.86 0.03 250)" stroke-width="2" />`,
    `  <circle cx="388" cy="256" r="64" fill="none" stroke="oklch(0.78 0.14 85)" stroke-width="3" />`,
    `  <line x1="312" y1="256" x2="464" y2="256" stroke="oklch(0.78 0.14 85)" stroke-width="1.5" />`,
    `  <line x1="388" y1="180" x2="388" y2="332" stroke="oklch(0.78 0.14 85)" stroke-width="1.5" />`,
    `  <text x="388" y="274" text-anchor="middle" font-family="monospace" font-size="52" font-weight="700" fill="oklch(0.96 0.02 90)">2</text>`,
    `  <text x="488" y="198" font-family="Pretendard, sans-serif" font-size="22" font-weight="700" fill="oklch(0.97 0.01 250)">${escapeXml(title.trim() || "ToonStudio Master")} — LEADER SLATE</text>`,
    `  <text x="488" y="236" font-family="monospace" font-size="16" fill="oklch(0.82 0.12 190)">SMPTE RP 219-1 · 2-POP TC 00:59:58:00 (1kHz -20 dBFS)</text>`,
    `  <text x="488" y="272" font-family="Pretendard, sans-serif" font-size="15" fill="oklch(0.85 0.02 250)">화면비 ${timeline.aspectRatio} · 총 ${cutCount}컷 (${timeline.clips.length}클립) · 러닝타임 ${totalSec.toFixed(2)}s @ 24fps</text>`,
    `  <text x="488" y="308" font-family="monospace" font-size="14" fill="oklch(0.72 0.04 250)">AUDIO TARGET: -14.0 LUFS / -1.0 dBTP · COLOR: OKLab/BT.709</text>`,
    `</svg>`,
  ].join("\n");
}
