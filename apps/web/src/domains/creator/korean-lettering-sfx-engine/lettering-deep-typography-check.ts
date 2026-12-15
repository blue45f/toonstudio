/**
 * 한국어 식자·말풍선·음향 효과 정밀 점검 지연 번들 헬퍼.
 * - 단일 동적 청크로 식자·운율·음향·금칙 리플로우 모듈을 묶어 로드한다.
 */
import * as balloonSdf from "../wasm64/moire-balloon-scroll-solver";
import * as mixedOpt from "../wasm64/hangul-optical-kerning-scroll-muxer";
import * as acousticSfx from "../wasm64/delaunay-puppet-korean-sfx-synth";
import * as spineSync from "../wasm64/parallax-sfx-storyboard-sync";
import * as prosodyShaper from "../wasm64/acoustic-balloon-sfx-sculpt";
import * as l10nReflow from "../wasm64/multilingual-balloon-reflow-l10n";

export interface DeepTypographyCheckInput {
  readonly sampleText: string;
  readonly fontSizePx: number;
  readonly balloonWidthPx: number;
  readonly writingMode: "horizontal-tb" | "vertical-rl";
}

export interface DeepTypographyCheckResult {
  readonly lineCount: number;
  readonly widowCount: number;
  readonly kinsokuViolationCount: number;
  readonly emotionLabelKo: string;
  readonly emotion: string;
  readonly sfxStyle: string;
  readonly smoothDistance: number;
}

export function runDeepTypographyCheck(
  input: DeepTypographyCheckInput,
): DeepTypographyCheckResult {
  const smoothDistance = balloonSdf.polynomialSmoothMin(1.1, 1.7, 0.35);
  const mixed = mixedOpt.layoutBalloonMixedTypography({
    text: input.sampleText,
    maxWidthEm: 13,
    shape: "rectangle",
  });
  const pcm = new Float32Array(800);
  for (let i = 0; i < pcm.length; i += 1) {
    pcm[i] = Math.sin((2 * Math.PI * 140 * i) / 16_000) * 0.7;
  }
  const sfxCls = acousticSfx.classifyAcousticKoreanSfx(
    acousticSfx.extractAcousticEnvelopeFromPcm(pcm, 16_000),
  );
  const est = spineSync.estimateKoreanBalloonBox({
    balloonShape: "ellipse",
    fontSizePx: input.fontSizePx,
    maxCharsPerLine: 10,
    text: input.sampleText,
  });
  const prosody = prosodyShaper.analyzeDialogueProsody({ text: input.sampleText });
  const reflow = l10nReflow.layoutMultilingualBalloonLines({
    text: input.sampleText,
    locale: "ko",
    writingMode: input.writingMode === "vertical-rl" ? "vertical-rl" : "horizontal-tb",
    contour: "ellipse",
    innerWidthPx: Math.max(120, input.balloonWidthPx - 24),
    innerHeightPx: 180,
    fontSizePx: input.fontSizePx,
  });
  return {
    lineCount: est.lineCount,
    widowCount: mixed.widowCount,
    kinsokuViolationCount: reflow.kinsokuViolationCount,
    emotionLabelKo: prosody.emotionLabelKo,
    emotion: prosody.emotion,
    sfxStyle: sfxCls.style,
    smoothDistance,
  };
}
