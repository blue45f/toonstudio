/**
 * 컷 부분 편집 드로어 내 직전 리비전 ΔE_OK 지각 히트맵 · 이전 컷 청·적연필 어니언스킨 투과 ·
 * Wang-Bovik OKLab-SSIM 구조 유사도 & Haar 웨이블릿 먹선 선명도 진단/복원 ·
 * 구조 텐서 3단 크로스해칭 동판화 · 한지 수묵 담채 · 셀 역광 프레넬 림라이트 & 할레이션 글로우 ·
 * 아나모픽 보케 피사계 심도(CoC) · 45° 무모아레 회전 AM 망점 스크린톤 베이킹 바.
 */
import { Aperture, CloudRain, Droplet, Eye, Feather, Film, Flame, Grid, ScanSearch, Sun, Wand2, X, Zap } from "lucide-react";
import { useState } from "react";
import { bakeCutAnamorphicBokehDofOnDevice } from "./story-anamorphic-bokeh-dof-filter";
import { bakeCutAtmosphericWeatherOnDevice } from "./story-atmospheric-weather-particle-filter";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { bakeCutAnimeRimLightBloomOnDevice } from "./story-cel-rimlight-bloom-filter";
import { bakeCutAnimeCelShadeOnDevice } from "./story-cel-shade-posterize-filter";
import { bakeCutChromaticLensOnDevice } from "./story-cut-chromatic-aberration-lens-filter";
import { bakeCutSilverHalideGrainOnDevice } from "./story-cut-film-grain-halide-filter";
import { bakeCutMangaBetaFlashOnDevice } from "./story-cut-manga-beta-flash-ink-filter";
import { bakeCutSubsurfaceSkinScatterOnDevice } from "./story-cut-subsurface-skin-scatter-filter";
import { bakeCutCrossHatchEngravingOnDevice } from "./story-crosshatch-engraving-filter";
import type { RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import {
  inspectCutRevisionOrOnionSkin,
  type CutRevisionDiffReport,
} from "./story-cut-revision-diff-inspector";
import {
  inspectCutSsimAndWavelet,
  restoreCrispCutInkAcuityOnDevice,
  type CutSsimAndWaveletAuditReport,
} from "./story-cut-ssim-wavelet-auditor";
import { bakeCutHalftoneScreentoneOnDevice } from "./story-halftone-screentone-rosette-filter";
import { bakeCutDynamicActionLinesOnDevice } from "./story-radial-focus-speedline-filter";
import { bakeCutSumieWetInkWashOnDevice } from "./story-sumie-wet-ink-wash-filter";

export interface StoryCutRevisionDiffBarProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly disabled?: boolean;
  readonly onRunRasterEdit?: (
    updater: (prev: PlotrDocumentState, sourceBuffer?: RawRgbaBuffer) => PlotrDocumentState,
    notice: string,
    lineartOnly?: boolean,
  ) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryCutRevisionDiffBar({
  document: storyDoc,
  cut,
  disabled = false,
  onRunRasterEdit,
}: StoryCutRevisionDiffBarProps) {
  const [report, setReport] = useState<CutRevisionDiffReport | null>(null);
  const [ssimAudit, setSsimAudit] = useState<CutSsimAndWaveletAuditReport | null>(null);

  const handleOpenHeatmap = () => {
    if (disabled) return;
    setSsimAudit(null);
    setReport(
      inspectCutRevisionOrOnionSkin(storyDoc, cut, {
        reference: "previous-revision",
        mode: "deltae-heatmap",
      }),
    );
  };

  const handleOpenOnionSkin = () => {
    if (disabled) return;
    setSsimAudit(null);
    setReport(
      inspectCutRevisionOrOnionSkin(storyDoc, cut, {
        reference: "previous-cut",
        mode: "onion-skin",
      }),
    );
  };

  const handleOpenSsimWavelet = () => {
    if (disabled) return;
    setReport(null);
    setSsimAudit(inspectCutSsimAndWavelet(storyDoc, cut));
  };

  const handleSharpenInk = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => restoreCrispCutInkAcuityOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}의 흐린 먹선 윤곽을 색번짐 없이 또렷하게 복원했어요.`,
    );
  };

  const handleBakeCrossHatch = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutCrossHatchEngravingOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}에 구조 텐서 주방향 3단 펜화 크로스해칭 동판 에칭을 입혔어요.`,
    );
  };

  const handleBakeSumieWash = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutSumieWetInkWashOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}에 커피링 습윤 경계와 닥종이 섬유 결이 살아 있는 한지 수묵 담채화를 입혔어요.`,
    );
  };

  const handleBakeRimLight = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutAnimeRimLightBloomOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}에 조명 무드 맞춤 셀 역광 프레넬 림라이트와 아나모픽 할레이션 글로우를 합성했어요.`,
    );
  };

  const handleBakeActionLines = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutDynamicActionLinesOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}에 피사체 얼굴 보호 타원 기반 G펜 집중선·속도선을 베이킹했어요.`,
    );
  };

  const handleBakeAnamorphicDof = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutAnamorphicBokehDofOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}에 피사체 초점은 선명하게 유지하고 배경만 타원형 아나모픽 보케 심도로 정돈했어요.`,
    );
  };

  const handleBakeScreentone = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutHalftoneScreentoneOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}에 펜선과 하이라이트를 보호한 45° 무모아레 회전 망점 스크린톤을 입혔어요.`,
    );
  };

  const handleBakeWeatherParticles = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutAtmosphericWeatherOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}에 피사체 얼굴 초점 구역을 보호한 3단 공기원근 기후·감정 파티클을 합성했어요.`,
    );
  };

  const handleBakeCelShade = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutAnimeCelShadeOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}의 먹선 윤곽을 보존한 채 3단 셀 애니메이션 명암으로 정돈했어요.`,
    );
  };

  const handleBakeChromaticLens = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutChromaticLensOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}의 중앙 초점은 선명하게 보호하고 외곽에 광학 색수차·비네팅 렌즈 연출을 입혔어요.`,
    );
  };

  const handleBakeHalideGrain = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutSilverHalideGrainOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}의 먹선과 말풍선 순백을 보호한 채 할로겐화은 필름 그레인과 H&D 롤오프를 입혔어요.`,
    );
  };

  const handleBakeBetaFlash = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutMangaBetaFlashOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}의 중앙 피사체와 말풍선을 보호하고 외곽 먹 베타와 백색 플래시 침선을 입혔어요.`,
    );
  };

  const handleBakeSssScatter = () => {
    if (disabled || !onRunRasterEdit) return;
    onRunRasterEdit(
      (prev, sourceBuffer) => bakeCutSubsurfaceSkinScatterOnDevice(prev, cut.id, sourceBuffer),
      `${cut.sceneTitle}의 먹선과 말풍선을 보호하고 명암 경계에 서브서피스 피부 투과광을 입혔어요.`,
    );
  };

  return (
    <div className="space-y-2 border-t border-line pt-2 text-xs [word-break:keep-all]">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`story-cut-diff-heatmap-btn-${cut.id}`}
          disabled={disabled}
          onClick={handleOpenHeatmap}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Flame className="size-3.5 text-accent" aria-hidden="true" />
          <span>변경점 ΔE 히트맵</span>
        </button>

        <button
          type="button"
          data-testid={`story-cut-onion-prevcut-btn-${cut.id}`}
          disabled={disabled}
          onClick={handleOpenOnionSkin}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Eye className="size-3.5 text-accent" aria-hidden="true" />
          <span>이전 컷 청·적 어니언스킨</span>
        </button>

        <button
          type="button"
          data-testid={`story-cut-ssim-wavelet-btn-${cut.id}`}
          disabled={disabled}
          onClick={handleOpenSsimWavelet}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <ScanSearch className="size-3.5 text-accent" aria-hidden="true" />
          <span>구조 유사도(SSIM)·선명도 진단</span>
        </button>

        {onRunRasterEdit ? (
          <>
            <button
              type="button"
              data-testid={`story-cut-sharpen-ink-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleSharpenInk}
              className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
            >
              <Wand2 className="size-3.5" aria-hidden="true" />
              <span>흐린 먹선 선명도 복원</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-crosshatch-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeCrossHatch}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Feather className="size-3.5 text-accent" aria-hidden="true" />
              <span>3단 크로스해칭 동판화</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-sumie-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeSumieWash}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Droplet className="size-3.5 text-accent" aria-hidden="true" />
              <span>한지 수묵 담채화</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-rimlight-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeRimLight}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Sun className="size-3.5 text-accent" aria-hidden="true" />
              <span>역광 림라이트·글로우</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-speedlines-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeActionLines}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Zap className="size-3.5 text-accent" aria-hidden="true" />
              <span>집중선·속도선 펜터치</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-anamorphic-dof-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeAnamorphicDof}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Aperture className="size-3.5 text-accent" aria-hidden="true" />
              <span>아나모픽 보케 심도</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-screentone-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeScreentone}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Grid className="size-3.5 text-accent" aria-hidden="true" />
              <span>45° 망점 스크린톤</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-weather-particles-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeWeatherParticles}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <CloudRain className="size-3.5 text-accent" aria-hidden="true" />
              <span>기후·파티클 공기원근</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-cel-shade-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeCelShade}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Sun className="size-3.5 text-accent" aria-hidden="true" />
              <span>3단 셀 명암 양자화</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-chromatic-lens-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeChromaticLens}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Aperture className="size-3.5 text-accent" aria-hidden="true" />
              <span>광학 색수차·비네팅</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-halide-grain-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeHalideGrain}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Film className="size-3.5 text-accent" aria-hidden="true" />
              <span>할로겐화은 필름 그레인</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-beta-flash-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeBetaFlash}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Zap className="size-3.5 text-accent" aria-hidden="true" />
              <span>베타플래시 먹선 연출</span>
            </button>
            <button
              type="button"
              data-testid={`story-cut-bake-sss-scatter-btn-${cut.id}`}
              disabled={disabled}
              onClick={handleBakeSssScatter}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Sun className="size-3.5 text-accent" aria-hidden="true" />
              <span>서브서피스 피부 투과광</span>
            </button>
          </>
        ) : null}

        {(report || ssimAudit) ? (
          <button
            type="button"
            onClick={() => {
              setReport(null);
              setSsimAudit(null);
            }}
            className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
          >
            <X className="size-3.5" aria-hidden="true" />
            <span>비교 닫기</span>
          </button>
        ) : null}
      </div>

      {report ? (
        <figure
          data-testid={`story-cut-diff-preview-${cut.id}`}
          className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-2.5"
        >
          <img
            src={report.compositePngDataUrl}
            alt={`${cut.sceneTitle} 시각 비교 프리뷰`}
            className="max-h-32 w-28 rounded border border-line object-contain"
          />
          <figcaption className="min-w-0 flex-1 space-y-1 tabular-nums">
            <p className="font-bold text-fg">
              {report.mode === "deltae-heatmap" ? "OKLab ΔE_OK 변경 히트맵" : "원화실 청·적연필 어니언스킨"}
            </p>
            <p className="text-fg-2">{report.summaryKo}</p>
          </figcaption>
        </figure>
      ) : null}

      {ssimAudit ? (
        <figure
          data-testid={`story-cut-ssim-preview-${cut.id}`}
          className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-2.5"
        >
          <img
            src={ssimAudit.ssimMapPngDataUrl}
            alt={`${cut.sceneTitle} OKLab-SSIM 구조 보존 지도`}
            className="max-h-32 w-28 rounded border border-line object-contain"
          />
          <figcaption className="min-w-0 flex-1 space-y-1 tabular-nums">
            <p className="font-bold text-fg">OKLab-SSIM 구조 유사도 · Haar 웨이블릿 선예도</p>
            <p className="text-fg-2">{ssimAudit.summaryKo}</p>
          </figcaption>
        </figure>
      ) : null}
    </div>
  );
}
