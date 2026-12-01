/**
 * 자동 명암 패널 폭 미리보기(REA 9회차). 예전 64px 썸네일을 대신한다.
 *
 * 긴 변 320px 표본에 엔진 초안을 돌린 결과를 레이어와 같은 식(그림자 곱하기·선형 번·일반 → 빛 스크린,
 * composeStudioShadingBake)으로 그린다. "깊이 보기"를 켜면 형태 필드의 높이를, [누르고 있으면 원본]을 누르는 동안은
 * 원본을 그린다. 캔버스 아래에 화면 낭독용 한 줄 요약을 둔다. 캔버스가 없는 환경에서는 그리지 않고 요약만 남는다.
 * (REA 10회차) "선 벽 보기"를 켜면 선화 참조의 선 벽을 가장 가까운 표본으로 겹쳐 그린다.
 */
import { Eye, Layers } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { encodeStudioShadingDepthPreview, type StudioShadingGeometryField } from "./studio-shading-depth-geometry";
import { composeStudioShadingBake } from "./studio-shading-layer-commit-plan";

import type { StudioImageDataLike } from "../studio-filters";
import type { ShadingAssistBlendMode, ShadingAssistDraft, StudioShadingLineWalls } from "../studio-shading-assist";
import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-shading-depth-i18n";

export interface StudioShadingPreviewProps {
  /** 긴 변 320px 표본(원본). */
  readonly sample: StudioImageDataLike | null;
  readonly draft: Extract<ShadingAssistDraft, { readonly status: "created" }> | null;
  readonly blendMode: ShadingAssistBlendMode;
  readonly includeLight: boolean;
  /** AI 입체 형태 필드(있으면 "깊이 보기"를 켤 수 있다). */
  readonly geometry: StudioShadingGeometryField | null;
  /** 화면 낭독용 요약(광원·그림자 비율). */
  readonly summary: string;
  /** AI 입체를 골랐지만 아직 형태를 읽지 않았다. */
  readonly waiting?: boolean;
  /** 캔버스와 같은 방향으로 보이게 할 레이어 변형(초안은 레이어 픽셀 공간에서 계산한다). */
  readonly orientation?: { readonly rotation?: number; readonly flipped?: boolean; readonly flippedY?: boolean };
  /** 겹쳐 볼 선 벽("선 벽 보기"를 켰을 때만 넘긴다). */
  readonly walls?: StudioShadingLineWalls | null;
}

/** 선 벽 픽셀을 강조색으로 겹친다(가장 가까운 표본, 원본 픽셀은 바꾸지 않는다). */
function overlayStudioShadingWalls(pixels: StudioImageDataLike, walls: StudioShadingLineWalls): StudioImageDataLike {
  const data = new Uint8ClampedArray(pixels.data);
  for (let y = 0; y < pixels.height; y += 1) {
    const row = Math.min(walls.height - 1, Math.floor(((y + 0.5) * walls.height) / pixels.height)) * walls.width;
    for (let x = 0; x < pixels.width; x += 1) {
      if (!walls.data[row + Math.min(walls.width - 1, Math.floor(((x + 0.5) * walls.width) / pixels.width))]) continue;
      data.set([236, 72, 153, 255], (y * pixels.width + x) * 4);
    }
  }
  return { data, width: pixels.width, height: pixels.height };
}

/** 지금 그릴 픽셀: 원본 비교 > 깊이 보기 > 명암 합성 > 원본. */
function studioShadingPreviewPixels(
  props: Pick<StudioShadingPreviewProps, "sample" | "draft" | "blendMode" | "includeLight" | "geometry">,
  view: { readonly original: boolean; readonly depth: boolean },
): StudioImageDataLike | null {
  const { sample, draft, geometry } = props;
  if (!sample) return null;
  if (view.original) return sample;
  if (view.depth && geometry) return encodeStudioShadingDepthPreview(geometry);
  if (!draft || draft.mask.width !== sample.width || draft.mask.height !== sample.height) return sample;
  return composeStudioShadingBake(sample, draft.mask, props.includeLight ? (draft.light ?? null) : null, props.blendMode);
}

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none";

export function StudioShadingPreview(props: StudioShadingPreviewProps): ReactElement {
  const { sample, draft, blendMode, includeLight, geometry, summary, waiting = false, orientation, walls = null } = props;
  const rotation = orientation?.rotation ?? 0;
  const scaleX = orientation?.flipped === true ? -1 : 1;
  const scaleY = orientation?.flippedY === true ? -1 : 1;
  const transform = rotation !== 0 || scaleX !== 1 || scaleY !== 1 ? `rotate(${rotation}deg) scale(${scaleX}, ${scaleY})` : undefined;
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showDepth, setShowDepth] = useState(false);
  const [holding, setHolding] = useState(false);
  const depthView = showDepth && geometry !== null;

  useEffect(() => {
    const canvas = canvasRef.current;
    const base = studioShadingPreviewPixels({ sample, draft, blendMode, includeLight, geometry }, { original: holding, depth: depthView });
    const pixels = base && walls && !holding ? overlayStudioShadingWalls(base, walls) : base;
    if (!canvas || !pixels) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const imageData = context.createImageData(pixels.width, pixels.height);
    imageData.data.set(pixels.data);
    context.putImageData(imageData, 0, 0);
  }, [sample, draft, blendMode, includeLight, geometry, holding, depthView, walls]);

  const release = () => setHolding(false);

  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line/75 bg-card/70 p-2" data-studio-shading-preview="true">
      <div className="overflow-hidden rounded-lg">
        <canvas
          ref={canvasRef}
          style={transform ? { transform } : undefined}
          aria-label={t("studio.shadingDepth.preview.label", "자동 명암 미리보기")}
          role="img"
          className="mx-auto w-full max-w-[288px] rounded-lg bg-panel object-contain outline-1 -outline-offset-1 outline-line [image-rendering:auto]"
        />
      </div>
      <p className="text-center text-[0.7rem] tabular-nums text-fg-2">{summary}</p>
      {waiting ? <p className="text-center text-[0.68rem] text-fg-3">{t("studio.shadingDepth.preview.waiting", "형태를 읽으면 미리보기에 명암이 보여요.")}</p> : null}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          aria-pressed={depthView}
          disabled={!geometry}
          onClick={() => setShowDepth((prev) => !prev)}
          className={cn(BUTTON, STUDIO_FOCUS_RING, depthView ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised", "disabled:cursor-not-allowed disabled:opacity-45")}
        >
          <Layers size={13} aria-hidden />
          <span>{t("studio.shadingDepth.shape.showDepth", "깊이 보기")}</span>
        </button>
        <button
          type="button"
          aria-pressed={holding}
          onPointerDown={() => setHolding(true)}
          onPointerUp={release}
          onPointerLeave={release}
          onPointerCancel={release}
          onKeyDown={(event) => {
            if (event.key === " " || event.key === "Enter") {
              event.preventDefault();
              setHolding(true);
            }
          }}
          onKeyUp={release}
          onBlur={release}
          className={cn(BUTTON, STUDIO_FOCUS_RING, holding ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}
        >
          <Eye size={13} aria-hidden />
          <span>{t("studio.shadingDepth.shape.compare", "누르고 있으면 원본")}</span>
        </button>
      </div>
    </div>
  );
}
