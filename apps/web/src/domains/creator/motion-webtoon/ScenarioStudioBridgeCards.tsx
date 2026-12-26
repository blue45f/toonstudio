import { Upload, Wand2 } from "lucide-react";
import type { JSX } from "react";

import { balloonSafeZoneShortBadgeKo } from "../ai/studio-comfy-balloon-safezone-mask";
import {
  originBadgeKo,
  type StudioComfyFaceSheetPacket,
  type StudioComfyLineartGuidePacket,
} from "../ai/studio-comfy-lineart-guide-bridge";

interface ScenarioStudioBridgeCardsProps {
  readonly isBusy: boolean;
  readonly stagedStudioGuide?: StudioComfyLineartGuidePacket | null;
  readonly stagedFaceSheet?: StudioComfyFaceSheetPacket | null;
  readonly onApplyStagedStudioGuide?: () => void;
  readonly onDismissStagedStudioGuide?: () => void;
  readonly onApplyStagedFaceSheet?: () => void;
  readonly onDismissStagedFaceSheet?: () => void;
  readonly onApplyHybridBundle?: () => void;
}

export function ScenarioStudioBridgeCards(
  props: ScenarioStudioBridgeCardsProps
): JSX.Element | null {
  const guide = props.stagedStudioGuide ?? null;
  const face = props.stagedFaceSheet ?? null;
  if (!guide && !face) return null;

  const hasBoth = Boolean(guide && face);

  return (
    <div className="space-y-2 [word-break:keep-all]">
      {hasBoth && props.onApplyHybridBundle ? (
        <button
          type="button"
          data-testid="runtime-apply-hybrid-bridge-btn"
          disabled={props.isBusy}
          onClick={props.onApplyHybridBundle}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Wand2 size={14} aria-hidden="true" />
          선화+얼굴 복합(Hybrid) 전환 · 2장 동시 서버 반영
        </button>
      ) : null}

      {guide ? (
        <div
          data-testid="runtime-studio-guide-bridge-card"
          className="space-y-2 rounded-xl bg-card p-2.5 ring-1 ring-inset ring-accent/45"
        >
          <div className="flex items-center gap-2.5">
            <img
              data-testid="runtime-studio-guide-preview"
              src={guide.dataUrl}
              alt={guide.labelKo}
              className="h-12 w-12 shrink-0 rounded-lg bg-panel object-contain ring-1 ring-line"
            />
            <div className="min-w-0 flex-1 text-[11px]">
              <p className="font-bold text-accent">
                {originBadgeKo(guide.origin)} 브리지 수신
              </p>
              <p className="truncate font-semibold text-fg">{guide.labelKo}</p>
              <p className="tabular-nums text-fg-3">
                {guide.width}×{guide.height}px · 파일 저장 없음
              </p>
              {balloonSafeZoneShortBadgeKo(guide.balloonSafeZoneLayout) ? (
                <p
                  data-testid="runtime-studio-guide-safezone-badge"
                  className="mt-0.5 inline-block rounded bg-raised px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent"
                >
                  {balloonSafeZoneShortBadgeKo(guide.balloonSafeZoneLayout)}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {props.onApplyStagedStudioGuide ? (
              <button
                type="button"
                data-testid="runtime-apply-studio-guide-btn"
                disabled={props.isBusy}
                onClick={props.onApplyStagedStudioGuide}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl bg-accent px-2.5 py-1.5 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
              >
                <Upload size={13} aria-hidden="true" />
                ControlNet 전환 + 서버 반영
              </button>
            ) : null}
            {props.onDismissStagedStudioGuide ? (
              <button
                type="button"
                data-testid="runtime-dismiss-studio-guide-btn"
                disabled={props.isBusy}
                onClick={props.onDismissStagedStudioGuide}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-raised px-2.5 py-1.5 text-xs font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
              >
                비우기
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {face ? (
        <div
          data-testid="runtime-studio-face-bridge-card"
          className="space-y-2 rounded-xl bg-card p-2.5 ring-1 ring-inset ring-accent/45"
        >
          <div className="flex items-center gap-2.5">
            <img
              data-testid="runtime-studio-face-preview"
              src={face.dataUrl}
              alt={face.labelKo}
              className="h-12 w-12 shrink-0 rounded-lg bg-panel object-contain ring-1 ring-line"
            />
            <div className="min-w-0 flex-1 text-[11px]">
              <p className="font-bold text-accent">
                캐릭터 시트 FaceID 브리지 수신
              </p>
              <p className="truncate font-semibold text-fg">{face.labelKo}</p>
              <p className="tabular-nums text-fg-3">
                {face.width}×{face.height}px · 파일 저장 없음
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {props.onApplyStagedFaceSheet ? (
              <button
                type="button"
                data-testid="runtime-apply-studio-face-btn"
                disabled={props.isBusy}
                onClick={props.onApplyStagedFaceSheet}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl bg-accent px-2.5 py-1.5 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
              >
                <Upload size={13} aria-hidden="true" />
                FaceID 전환 + 서버 반영
              </button>
            ) : null}
            {props.onDismissStagedFaceSheet ? (
              <button
                type="button"
                data-testid="runtime-dismiss-studio-face-btn"
                disabled={props.isBusy}
                onClick={props.onDismissStagedFaceSheet}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-raised px-2.5 py-1.5 text-xs font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
              >
                비우기
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
