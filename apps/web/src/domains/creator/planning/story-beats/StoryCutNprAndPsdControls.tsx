/**
 * 선택 컷의 4레이어 PSD · 구심 베지어 벡터 펜선(.svg) · 17×17×17 3D 컬러 LUT(.cube) · 탄젠트 법선 맵(.png) 내보내기 ·
 * 실픽셀 NPR 효과선 · 45° 만화 스크린톤 & 2.5D 역광 림라이트 ·
 * 구조 텐서 FDoG 결맞음 펜선화 추출 · 이방성 쿠와하라 수채/회화 필터 ·
 * 8밴드 Kubelka-Munk 분광 수채 글레이즈 · Fogra39 CMYK 인쇄 색역(TAC 300%) 안전 보정 ·
 * Lumo 2.5D 표면 법선 셀·림라이트 동적 리라이팅 ·
 * Trapped-Ball 선화 틈새 봉합 플래팅 · 한글 SFX 조형 스탬프 · Reinhard-OKLab 장면 톤 정합 조작.
 */
import { Brush, ChevronDown, Compass, Droplets, FileCode2, Grid, Layers, Palette, PenTool, Printer, SlidersHorizontal, SunMedium, Volume2 } from "lucide-react";
import { useState } from "react";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  bakeCutAnisotropicKuwaharaOnDevice,
  buildEpisodeOklab3dCubeLut,
} from "./story-anisotropic-kuwahara-and-lut";
import {
  PLOTR_EFFECT_LINE_LABELS,
  type PlotrCutCard,
  type PlotrDocumentState,
  type PlotrEffectLineKind,
} from "./story-beat-types";
import { bakeCutCoherentLineArtOnDevice } from "./story-coherent-fdog-lineart";
import { vectorizeCutCoherentInkToSvg } from "./story-coherent-lineart-vectorizer";
import type { NormalizedRegionRect, RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { exportCutSeparatedPsdBytes, triggerStoryPsdDownload } from "./story-cut-layered-psd";
import {
  bakeCutRisographDuotoneOnDevice,
  exportCutRisographPressPlatesSvg,
} from "./story-duotone-risograph-separator";
import { bakeCutKoreanSfxStampOnDevice } from "./story-korean-sfx-lettering-raster";
import {
  SPECTRAL_GLAZE_PRESETS,
  bakeCutCmykPrintSafeGamutOnDevice,
  bakeCutKubelkaMunkSpectralGlazeOnDevice,
  type SpectralGlazePresetId,
} from "./story-kubelka-munk-glaze-and-cmyk";
import {
  STORY_MANGA_TONE_LABELS,
  bakeCutMangaToneOrRimOnDevice,
  type StoryMangaTonePresetId,
} from "./story-manga-screentone-and-rimlight";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  bakeCutLumoNormalCelRelightOnDevice,
  exportCutTangentNormalMapPngDataUrl,
} from "./story-normal-map-cel-relighter";
import { bakeCutNprEffectLinesOnDevice } from "./story-npr-effect-and-continuity";
import { bakeCutSceneOklabColorMatchOnDevice } from "./story-oklab-episode-color-harmonizer";
import { bakeCutPoissonSeamBlendOnDevice } from "./story-poisson-seamless-cloner";
import { bakeCutTrappedBallFlattingOnDevice } from "./story-trapped-ball-color-flatter";

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

function triggerDataUrlDownload(filename: string, dataUrl: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    link.click();
    return true;
  } catch {
    return false;
  }
}

export function StoryCutPsdExportButton({ document: storyDoc, cut, inkThreshold, disabled }: {
  readonly document: PlotrDocumentState; readonly cut: PlotrCutCard; readonly inkThreshold: number; readonly disabled: boolean;
}) {
  const [statusKo, setStatusKo] = useState<string | null>(null);
  const safeName = `${storyDoc.title.trim() || "story"}-${cut.sceneTitle}`.replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");

  const handleExportPsd = async () => {
    if (disabled) return;
    try {
      const psdBytes = await exportCutSeparatedPsdBytes(storyDoc, cut, inkThreshold);
      if (triggerStoryPsdDownload(`${safeName}-4layers.psd`, psdBytes)) {
        setStatusKo(
          resolveJosa(`${cut.sceneTitle}을(를) 배경·셀채색·조명·선화 4레이어 PSD(${psdBytes.byteLength.toLocaleString()}B)로 내보냈어요.`),
        );
        return;
      }
    } catch (err) {
      setStatusKo(err instanceof Error ? err.message : "PSD 레이어 파일을 만들지 못했어요.");
      return;
    }
    setStatusKo("PSD 레이어 파일을 내려받지 못했어요.");
  };

  const handleExportVectorInkSvg = () => {
    if (disabled) return;
    const vec = vectorizeCutCoherentInkToSvg(storyDoc, cut);
    if (triggerStoryTextDownload(`${safeName}-vector-ink.svg`, vec.svgMarkup, "image/svg+xml;charset=utf-8")) {
      setStatusKo(`${cut.sceneTitle}의 펜선을 구심 베지어 경로 ${vec.pathCount}개(제어점 ${vec.controlPointCount}개) 벡터 SVG(.svg)로 내보냈어요.`);
      return;
    }
    setStatusKo("벡터 펜선(.svg)을 내려받지 못했어요.");
  };

  const handleExportCubeLut = () => {
    if (disabled) return;
    const cube = buildEpisodeOklab3dCubeLut(storyDoc, cut);
    if (triggerStoryTextDownload(`${safeName}-look-17x17x17.cube`, cube, "text/plain;charset=utf-8")) {
      setStatusKo(`${cut.sceneTitle}의 조명·화풍 색감을 17×17×17 3D 컬러 LUT(.cube)로 내보냈어요.`);
      return;
    }
    setStatusKo("3D 컬러 LUT(.cube)를 내려받지 못했어요.");
  };

  const handleExportNormalMapPng = () => {
    if (disabled) return;
    const pngUrl = exportCutTangentNormalMapPngDataUrl(storyDoc, cut);
    if (triggerDataUrlDownload(`${safeName}-normal-map.png`, pngUrl)) {
      setStatusKo(`${cut.sceneTitle}의 펜선 윤곽에서 부풀린 탄젠트 법선 맵(.png)을 내보냈어요.`);
      return;
    }
    setStatusKo("탄젠트 법선 맵(.png)을 내려받지 못했어요.");
  };

  const handleExportRisoPlatesSvg = () => {
    if (disabled) return;
    const svg = exportCutRisographPressPlatesSvg(storyDoc, cut, "indigo-fluopink");
    if (triggerStoryTextDownload(`${safeName}-riso-plates.svg`, svg, "image/svg+xml;charset=utf-8")) {
      setStatusKo(resolveJosa(`${cut.sceneTitle}을(를) 75°·15° 무모아레 2도 별색 리소그라프 분판 원판(.svg)으로 내보냈어요.`));
      return;
    }
    setStatusKo("리소 분판 원판(.svg)을 내려받지 못했어요.");
  };

  return (
    <>
      <button type="button" data-testid={`story-cut-export-psd-btn-${cut.id}`} disabled={disabled} onClick={() => { void handleExportPsd(); }} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
        <Layers className="size-3.5 text-accent" aria-hidden="true" />
        <span>PSD 4레이어</span>
      </button>
      <details className="relative rounded-lg border border-line bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-semibold text-fg-2 hover:text-fg">
          <Printer className="size-3.5 text-accent" aria-hidden="true" />
          <span>원판 포맷 4종</span>
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </summary>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
          <button type="button" data-testid={`story-cut-export-vector-ink-btn-${cut.id}`} disabled={disabled} onClick={handleExportVectorInkSvg} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <FileCode2 className="size-3.5 text-accent" aria-hidden="true" />
            <span>벡터 펜선(.svg)</span>
          </button>
          <button type="button" data-testid={`story-cut-export-cube-lut-btn-${cut.id}`} disabled={disabled} onClick={handleExportCubeLut} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Palette className="size-3.5 text-accent" aria-hidden="true" />
            <span>3D 컬러 LUT(.cube)</span>
          </button>
          <button type="button" data-testid={`story-cut-export-normal-map-btn-${cut.id}`} disabled={disabled} onClick={handleExportNormalMapPng} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Compass className="size-3.5 text-accent" aria-hidden="true" />
            <span>법선 맵(.png)</span>
          </button>
          <button type="button" data-testid={`story-cut-export-riso-plates-btn-${cut.id}`} disabled={disabled} onClick={handleExportRisoPlatesSvg} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
            <Printer className="size-3.5 text-accent" aria-hidden="true" />
            <span>리소 분판 원판(.svg)</span>
          </button>
        </div>
      </details>
      {statusKo ? <p role="status" className="basis-full text-fg-2">{statusKo}</p> : null}
    </>
  );
}

export function StoryCutNprBakeControls({
  cut,
  region,
  disabled,
  onBake,
}: {
  readonly cut: PlotrCutCard;
  readonly region?: NormalizedRegionRect;
  readonly disabled: boolean;
  readonly onBake: (
    updater: (prev: PlotrDocumentState, sourceBuffer?: RawRgbaBuffer) => PlotrDocumentState,
    notice: string,
  ) => void;
}) {
  const [nprEffect, setNprEffect] = useState<Exclude<PlotrEffectLineKind, "none">>(
    cut.effectLine !== "none" ? cut.effectLine : "focus",
  );
  const [mangaTone, setMangaTone] = useState<StoryMangaTonePresetId>("dot-60lpi");
  const [spectralGlaze, setSpectralGlaze] = useState<SpectralGlazePresetId>("golden-sunset");

  return (
    <div className="space-y-2 border-t border-line pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          aria-label={`${cut.sceneTitle} 실픽셀 만화 효과선 종류`}
          data-testid={`story-cut-npr-effect-select-${cut.id}`}
          disabled={disabled}
          value={nprEffect}
          onChange={(e) => setNprEffect(e.target.value as Exclude<PlotrEffectLineKind, "none">)}
          className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
        >
          {(["focus", "speed", "fall", "flash"] as const).map((kind) => (
            <option key={kind} value={kind}>{PLOTR_EFFECT_LINE_LABELS[kind]}</option>
          ))}
        </select>
        <button
          type="button"
          data-testid={`story-cut-bake-effect-btn-${cut.id}`}
          disabled={disabled}
          onClick={() =>
            onBake(
              (prev, sourceBuffer) => bakeCutNprEffectLinesOnDevice(prev, cut.id, nprEffect, sourceBuffer),
              `${cut.sceneTitle} 이미지 위에 '${PLOTR_EFFECT_LINE_LABELS[nprEffect]}' 실픽셀 효과선을 합성했어요.`,
            )
          }
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
          <span>실픽셀 효과선 베이킹</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          aria-label={`${cut.sceneTitle} 만화 스크린톤 및 역광 림라이트 종류`}
          data-testid={`story-cut-manga-tone-select-${cut.id}`}
          disabled={disabled}
          value={mangaTone}
          onChange={(e) => setMangaTone(e.target.value as StoryMangaTonePresetId)}
          className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
        >
          {(Object.keys(STORY_MANGA_TONE_LABELS) as StoryMangaTonePresetId[]).map((tid) => (
            <option key={tid} value={tid}>{STORY_MANGA_TONE_LABELS[tid]}</option>
          ))}
        </select>
        <button
          type="button"
          data-testid={`story-cut-bake-tone-btn-${cut.id}`}
          disabled={disabled}
          onClick={() =>
            onBake(
              (prev, sourceBuffer) => bakeCutMangaToneOrRimOnDevice(prev, cut.id, mangaTone, sourceBuffer),
              `${cut.sceneTitle}에 '${STORY_MANGA_TONE_LABELS[mangaTone]}' 실픽셀 톤을 입혔어요(선화·얼굴 하이라이트 보존).`,
            )
          }
          className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
        >
          <Grid className="size-3.5" aria-hidden="true" />
          <span>스크린톤·림라이트 베이크</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`story-cut-bake-sfx-btn-${cut.id}`}
          disabled={disabled}
          onClick={() =>
            onBake(
              (prev, sourceBuffer) =>
                bakeCutKoreanSfxStampOnDevice(prev, cut.id, cut.sfxText || "쾅!", sourceBuffer),
              `${cut.sceneTitle}에 한글 만화 효과음('${cut.sfxText.trim() || "쾅!"}') 조형 타이포를 합성했어요.`,
            )
          }
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Volume2 className="size-3.5 text-accent" aria-hidden="true" />
          <span>한글 효과음(SFX) 스탬프</span>
        </button>

        <button
          type="button"
          data-testid={`story-cut-bake-lumo-relight-btn-${cut.id}`}
          disabled={disabled}
          onClick={() =>
            onBake(
              (prev, sourceBuffer) => bakeCutLumoNormalCelRelightOnDevice(prev, cut.id, sourceBuffer),
              `${cut.sceneTitle}의 윤곽 거리장으로부터 2.5D 표면 법선을 부풀려 셀 음영·림라이트를 재조명했어요.`,
            )
          }
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <SunMedium className="size-3.5 text-accent" aria-hidden="true" />
          <span>2.5D 셀 리라이팅</span>
        </button>
      </div>

      <details className="rounded-xl border border-line bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-fg-2 hover:text-fg">
          <span className="inline-flex items-center gap-1.5">
            <Palette className="size-3.5 text-accent" aria-hidden="true" />
            <span>고급 화풍 · 인쇄 색역 필터 8종</span>
          </span>
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </summary>
        <div className="space-y-2 border-t border-line p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label={`${cut.sceneTitle} 8밴드 분광 수채 글레이즈 종류`}
              data-testid={`story-cut-spectral-glaze-select-${cut.id}`}
              disabled={disabled}
              value={spectralGlaze}
              onChange={(e) => setSpectralGlaze(e.target.value as SpectralGlazePresetId)}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
            >
              {(Object.keys(SPECTRAL_GLAZE_PRESETS) as SpectralGlazePresetId[]).map((gid) => (
                <option key={gid} value={gid}>{SPECTRAL_GLAZE_PRESETS[gid].labelKo}</option>
              ))}
            </select>
            <button
              type="button"
              data-testid={`story-cut-bake-spectral-glaze-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) =>
                    bakeCutKubelkaMunkSpectralGlazeOnDevice(prev, cut.id, spectralGlaze, sourceBuffer),
                  `${cut.sceneTitle}에 '${SPECTRAL_GLAZE_PRESETS[spectralGlaze].labelKo}' 물리 분광 수채 글레이즈를 입혔어요.`,
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Droplets className="size-3.5 text-accent" aria-hidden="true" />
              <span>분광 수채 글레이즈</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid={`story-cut-bake-fdog-ink-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) => bakeCutCoherentLineArtOnDevice(prev, cut.id, sourceBuffer),
                  `${cut.sceneTitle}에서 구조 텐서 접선 흐름(FDoG) 기반으로 끊김 없는 만화 펜선화를 추출했어요.`,
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <PenTool className="size-3.5 text-accent" aria-hidden="true" />
              <span>결맞음 펜선화</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-bake-kuwahara-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) => bakeCutAnisotropicKuwaharaOnDevice(prev, cut.id, sourceBuffer),
                  `${cut.sceneTitle}의 먹선을 보존한 채 배경·채색 면을 이방성 쿠와하라 수채·회화 터치로 정제했어요.`,
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Brush className="size-3.5 text-accent" aria-hidden="true" />
              <span>쿠와하라 회화화</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-bake-cmyk-proof-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) => bakeCutCmykPrintSafeGamutOnDevice(prev, cut.id, sourceBuffer),
                  `${cut.sceneTitle}의 단행본 CMYK 인쇄 색역 이탈과 총 잉크량(TAC 300% 이하)을 Fogra39 규격으로 보정했어요.`,
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Printer className="size-3.5 text-accent" aria-hidden="true" />
              <span>CMYK 인쇄 보정</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-bake-flatting-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) => bakeCutTrappedBallFlattingOnDevice(prev, cut.id, 2.6, sourceBuffer),
                  `${cut.sceneTitle}의 열린 선화 틈새를 봉합하고 캐릭터 바이블 팔레트로 누수 없이 밑색을 채웠어요.`,
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Layers className="size-3.5 text-accent" aria-hidden="true" />
              <span>선화 틈새 봉합</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-harmonize-grade-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) => bakeCutSceneOklabColorMatchOnDevice(prev, cut.id, sourceBuffer),
                  `${cut.sceneTitle}의 노출·화이트밸런스를 동일 장면 기준 OKLab 톤으로 정합했어요.`,
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Palette className="size-3.5 text-accent" aria-hidden="true" />
              <span>OKLab 톤 정합</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-bake-poisson-seam-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) => bakeCutPoissonSeamBlendOnDevice(prev, cut.id, region, sourceBuffer),
                  `${cut.sceneTitle}의 선택 영역 경계 단차를 푸아송 조화 막 솔버로 매끄럽게 정합했어요.`,
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
              <span>푸아송 이음새 정합</span>
            </button>

            <button
              type="button"
              data-testid={`story-cut-bake-risograph-btn-${cut.id}`}
              disabled={disabled}
              onClick={() =>
                onBake(
                  (prev, sourceBuffer) =>
                    bakeCutRisographDuotoneOnDevice(prev, cut.id, "indigo-fluopink", sourceBuffer),
                  resolveJosa(`${cut.sceneTitle}을(를) 75°·15° 로제트 망점 인디고×형광핑크 2도 별색 리소그라프 판화로 베이킹했어요.`),
                )
              }
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Printer className="size-3.5 text-accent" aria-hidden="true" />
              <span>리소 2도 인쇄</span>
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
