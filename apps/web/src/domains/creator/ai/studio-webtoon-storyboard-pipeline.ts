/**
 * studio-webtoon-storyboard-pipeline.ts
 *
 * 화풍 프롬프트 바인딩(Artist Style DNA) + 지문·간단한 러프 스케치 기반 콘티 + 4막(기·승·전·결) 스토리라인·
 * 캐릭터 대사 추천을 한 번에 묶는 로컬 규칙 파이프라인. 대사 번역은 하지 않는다(콘티 화면의 `use-conti-translation`이 맡는다).
 *
 * 모델을 부르지 않는 결정적 규칙이라 키 없이 돌지만, 결과는 콘티·프롬프트·와이어프레임 설계이지 그림이 아니다
 * (REA 12에서 화풍 미리보기 그림 합성을 걷어 냈다). 실제 화풍 그림은 fal 학습 LoRA나 참조 이미지 도구로 그린다.
 */

import { splitDialogueIntoWebtoonBubbles } from "../lettering/studio-dialogue-suggest";
import {
  compileEpisodeArcToScript,
  generateEpisodeStorylineArc,
  type EpisodeStorylineArc,
  type PlotDevelopmentInput,
} from "../planning/studio-plot-development";
import {
  StudioAiEmotionBubbleMatcher,
  type EmotionBubbleRecommendation,
} from "./studio-ai-emotion-bubble-matcher";
import { readScriptCuts, stripBracketDirectives } from "./assist/script-cut-lines";
import {
  StudioAiStoryboardDirector,
  type StoryboardArtistStyleBinding,
  type StoryboardCutPlan,
  type StoryboardDirectingResult,
  type StoryboardRoughSketchInput,
} from "./studio-ai-storyboard-director";
import {
  analyzeArtistDatasetSamples,
  BUILTIN_ARTIST_STYLE_PRESETS,
  getArtistStyleDnaPreset,
  type ArtistDatasetAnalysisReport,
  type ArtistStyleTrainingSample,
} from "./studio-artist-style-dna";
import {
  analyzeFreehandRoughSketchStrokes,
  type FreehandRoughSketchAnalysis,
  type RoughSketchStroke,
} from "./studio-rough-sketch-analyzer";
import {
  buildFabulatorNarrativeChain,
  buildGenvasCharacterPoseLock,
  decomposeCutIntoProductionLayers,
  GENVAS_POSE_PRESETS,
  type CharacterRelationshipDynamicId,
  type FabulatorNarrativeChainResult,
  type GenvasCharacterPoseLockSpec,
  type GenvasPosePresetId,
  type RealDrawCutDecomposition,
} from "./studio-webtoon-industry-benchmarks";

export {
  buildFabulatorNarrativeChain,
  buildGenvasCharacterPoseLock,
  decomposeCutIntoProductionLayers,
  GENVAS_POSE_PRESETS,
  type CharacterRelationshipDynamicId,
  type FabulatorNarrativeChainResult,
  type GenvasCharacterPoseLockSpec,
  type GenvasPosePresetId,
  type RealDrawCutDecomposition,
};

export interface WebtoonStoryboardMasterInput {
  /** 작가가 직접 작성한 대본/지문. 비어 있으면 `storylineInput`으로 4막 대본을 자동 생성한다. */
  readonly scriptText?: string;
  /** 스토리라인·대사 자동 생성 및 추천용 플롯 시드 입력. */
  readonly storylineInput?: Partial<PlotDevelopmentInput>;
  /** 라이언로켓 젠버스형 웹툰 포즈 프리셋 ID. */
  readonly posePresetId?: GenvasPosePresetId;
  readonly protagonistName?: string;
  readonly partnerName?: string;
  /** 작가가 학습 데이터로 제공한 원고/일러스트 샘플 목록. */
  readonly artistTrainingSamples?: readonly ArtistStyleTrainingSample[];
  /** 직접 지정한 작가 그림체 모델 바인딩. */
  readonly artistStyle?: StoryboardArtistStyleBinding | null;
  /** 내장 K-웹툰 화풍 프리셋 ID (`preset-k-romance-fine`, `preset-k-action-ink` 등). */
  readonly artistPresetId?: string;
  /** 컷별 자유 드로잉 러프 스케치 스트로크 배열. */
  readonly freehandSketchStrokesByCut?: readonly (readonly RoughSketchStroke[])[];
  /** 컷별 구조화된 간단한 스케치 입력. */
  readonly roughSketches?: readonly (StoryboardRoughSketchInput | null | undefined)[];
  /** 대표 스케치 의도. */
  readonly defaultSketch?: StoryboardRoughSketchInput | null;
  /** 창작자 숙련도 모드 (`pro`: 전문 웹툰 작가, `aspiring`: 예비/지망생 작가). */
  readonly creatorLevel?: "pro" | "aspiring";
  /** 글로벌 K-콘텐츠 타깃 로케일. */
  readonly targetLocale?: "ko" | "en" | "ja" | "es";
}

export interface EnrichedStoryboardCutSpec {
  readonly cutPlan: StoryboardCutPlan;
  readonly sketchAnalysis: FreehandRoughSketchAnalysis | null;
  readonly emotionBubble: EmotionBubbleRecommendation;
  readonly mobileBubbles: readonly string[];
  readonly cutWireframeDataUrl: string;
  /** 리얼드로우(RealDraw) 벤치마크: 4레이어(3D배경/밑색/명암/선화) 및 카메라 초점거리 분해 사양. */
  readonly productionLayers: RealDrawCutDecomposition;
}

export interface WebtoonStoryboardMasterOutput {
  readonly resolvedArtistStyle: StoryboardArtistStyleBinding;
  readonly datasetAnalysis: ArtistDatasetAnalysisReport | null;
  readonly storylineArc: EpisodeStorylineArc;
  /** 라이언로켓 젠버스 벤치마크 대응: 캐릭터 토큰 + 포즈 프리셋 프롬프트(원고 권리 확인은 작가 몫이다). */
  readonly genvasCharacterPoseLock: GenvasCharacterPoseLockSpec;
  readonly directingResult: StoryboardDirectingResult;
  readonly enrichedCuts: readonly EnrichedStoryboardCutSpec[];
}

/**
 * 컷별 카메라 구도·지평선·피사체 실루엣·말풍선 안전 영역을 직관적으로 보여주는
 * 스토리보드 와이어프레임 SVG Data URL을 결정적으로 렌더링한다.
 */
export function renderStoryboardCutWireframeDataUrl(
  cut: StoryboardCutPlan,
  sketchAnalysis: FreehandRoughSketchAnalysis | null = null,
): string {
  const width = 360;
  const height = Math.round(240 * Math.min(1.8, Math.max(0.85, cut.panelHeightRatio)));
  const horizonY = Math.round(
    height * (sketchAnalysis?.roughSketchInput.horizonRatio ?? (cut.cameraAngle === "low-angle" ? 0.76 : cut.cameraAngle === "high-angle" ? 0.28 : 0.52)),
  );
  const bubbleHeight = Math.round(height * (cut.reserveDialogueAreaRatio ?? 0.16));
  const subX = Math.round(width * (sketchAnalysis?.roughSketchInput.focalX ?? 0.5));
  const subY = Math.round(height * (sketchAnalysis?.roughSketchInput.focalY ?? 0.54));
  const subRadius =
    cut.shotScale === "extreme-close-up"
      ? 72
      : cut.shotScale === "close-up"
        ? 56
        : cut.shotScale === "full-shot" || cut.shotScale === "long-shot"
          ? 34
          : 46;

  const safeShot = `${cut.shotScale} · ${cut.cameraAngle}`.replace(/[<>&"']/gu, "");
  const safeSfx = (cut.suggestedSfx ?? "").replace(/[<>&"']/gu, "");

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#0f172a" stroke="#334155" stroke-width="2" rx="10"/>`,
    `<rect x="12" y="10" width="${width - 24}" height="${Math.max(28, bubbleHeight)}" rx="14" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="6 4"/>`,
    `<line x1="0" y1="${horizonY}" x2="${width}" y2="${horizonY}" stroke="#64748b" stroke-width="1.5" stroke-dasharray="4 4"/>`,
    `<circle cx="${subX}" cy="${subY}" r="${subRadius}" fill="#312e81" fill-opacity="0.55" stroke="#a855f7" stroke-width="2.5"/>`,
    `<text x="20" y="28" fill="#e2e8f0" font-family="sans-serif" font-size="12" font-weight="bold">CUT #${cut.cutNumber} [${safeShot}]</text>`,
    safeSfx
      ? `<text x="${width - 20}" y="${height - 16}" text-anchor="end" fill="#f43f5e" font-family="sans-serif" font-size="14" font-weight="bold">SFX: ${safeSfx}</text>`
      : "",
    `</svg>`,
  ].join("");

  const encoded =
    typeof globalThis.btoa === "function"
      ? globalThis.btoa(unescape(encodeURIComponent(svg)))
      : Buffer.from(svg, "utf8").toString("base64");

  return `data:image/svg+xml;base64,${encoded}`;
}

/**
 * 작가 그림체 모델 + 스토리라인/대사 추천 + 지문/스케치 기반 스토리보드 생성 + 글로벌 K-웹툰 현지화 검수를
 * 한 번에 수행하는 통합 마스터 파이프라인.
 */
export function runWebtoonStoryboardMasterPipeline(
  input: WebtoonStoryboardMasterInput = {},
): WebtoonStoryboardMasterOutput {
  const creatorLevel = input.creatorLevel ?? "aspiring";
  const targetLocale = input.targetLocale ?? "ko";

  // 1. 작가 그림체 학습 데이터셋 분석 또는 프리셋/바인딩 결정
  const datasetAnalysis =
    input.artistTrainingSamples && input.artistTrainingSamples.length > 0
      ? analyzeArtistDatasetSamples(input.artistTrainingSamples, {
          artistLabel: input.artistStyle?.artistLabel,
          triggerWord: input.artistStyle?.triggerWord,
          modelId: input.artistStyle?.modelId,
        })
      : null;

  const presetDescriptor = input.artistPresetId
    ? getArtistStyleDnaPreset(input.artistPresetId)
    : undefined;

  const resolvedArtistStyle: StoryboardArtistStyleBinding =
    input.artistStyle ??
    datasetAnalysis?.synthesizedStyleBinding ??
    (presetDescriptor
      ? BUILTIN_ARTIST_STYLE_PRESETS.find((p) => p.artistLabel === presetDescriptor.name) ??
        BUILTIN_ARTIST_STYLE_PRESETS[0]!
      : BUILTIN_ARTIST_STYLE_PRESETS[0]!);

  // 2. 4막(기·승·전·결) 스토리라인 아크
  const storylineSeed: PlotDevelopmentInput = {
    genre: input.storylineInput?.genre ?? "판타지",
    coreConflict: input.storylineInput?.coreConflict ?? "봉인된 기억의 각성과 세계의 균열",
    turningPoints: input.storylineInput?.turningPoints ?? ["도입", "촉발", "위기", "결전"],
    ...(input.storylineInput?.logline ? { logline: input.storylineInput.logline } : {}),
    ...(input.storylineInput?.cliffhanger ? { cliffhanger: input.storylineInput.cliffhanger } : {}),
  };
  const storylineArc = generateEpisodeStorylineArc(storylineSeed, {
    protagonistName: input.protagonistName ?? "주인공",
    partnerName: input.partnerName ?? "조력자",
  });

  // 3. 캐릭터 토큰과 포즈 프롬프트
  const genvasCharacterPoseLock = buildGenvasCharacterPoseLock({
    artistStyle: resolvedArtistStyle,
    posePresetId: input.posePresetId,
    sampleCount: input.artistTrainingSamples?.length ?? 10,
    protagonistName: input.protagonistName,
  });

  // 4. 자유 드로잉 스케치 스트로크 분석 및 컷별 스케치 의도 병합
  const freehandAnalyses: (FreehandRoughSketchAnalysis | null)[] = (
    input.freehandSketchStrokesByCut ?? []
  ).map((strokes) =>
    strokes && strokes.length > 0 ? analyzeFreehandRoughSketchStrokes(strokes) : null,
  );

  const mergedSketches: (StoryboardRoughSketchInput | null | undefined)[] = [];
  const maxSketchLen = Math.max(
    freehandAnalyses.length,
    input.roughSketches?.length ?? 0,
  );
  for (let i = 0; i < maxSketchLen; i++) {
    mergedSketches.push(
      input.roughSketches?.[i] ?? freehandAnalyses[i]?.roughSketchInput ?? null,
    );
  }

  // 5. 지문 + 스케치 + 화풍 프롬프트 결합 콘티(로컬 규칙)
  const effectiveScript =
    input.scriptText && readScriptCuts(input.scriptText).length > 0
      ? input.scriptText
      : compileEpisodeArcToScript(storylineArc);

  const director = new StudioAiStoryboardDirector();
  const directingResult = director.direct(effectiveScript, {
    sketches: mergedSketches.length > 0 ? mergedSketches : undefined,
    defaultSketch: input.defaultSketch ?? null,
    artistStyle: resolvedArtistStyle,
    creatorLevel,
    targetLocale,
  });

  // 6. 컷별 말풍선 감정 매칭 · 모바일 말풍선 분할 · 와이어프레임 · 리얼드로우 4레이어 분해
  const bubbleMatcher = new StudioAiEmotionBubbleMatcher();
  const enrichedCuts: EnrichedStoryboardCutSpec[] = directingResult.cuts.map((cut, idx) => {
    // 대사·나레이션이 없는 컷은 요약으로 말풍선을 만들므로 [ ] 연출 지시는 빼고 쓴다.
    // 지시만 있던 '카엘: [침묵]'은 '카엘:'만 남으므로 그 이름표도 지워 말풍선을 만들지 않는다([ ]가 없던 줄은 그대로).
    const summaryText = stripBracketDirectives(cut.summary);
    const lineText =
      cut.dialogue ??
      cut.narration ??
      (cut.summary.includes("[") ? summaryText.replace(/^[^:：\n(["“]{1,20}[:：]$/u, "") : summaryText);
    const emotionBubble = bubbleMatcher.match(lineText);
    const mobileBubbles = splitDialogueIntoWebtoonBubbles(lineText);
    const sketchAnalysis = freehandAnalyses[idx] ?? null;
    const cutWireframeDataUrl = renderStoryboardCutWireframeDataUrl(cut, sketchAnalysis);
    const productionLayers = decomposeCutIntoProductionLayers(cut, resolvedArtistStyle);

    return Object.freeze({
      cutPlan: cut,
      sketchAnalysis,
      emotionBubble,
      mobileBubbles,
      cutWireframeDataUrl,
      productionLayers,
    });
  });

  return Object.freeze({
    resolvedArtistStyle,
    datasetAnalysis,
    storylineArc,
    genvasCharacterPoseLock,
    directingResult,
    enrichedCuts: Object.freeze(enrichedCuts),
  });
}
