/**
 * 모션 웹툰 컷별 Living Panel 궤적 프리셋 + 인라인 마스크 부분 리테이크 패널.
 *
 * - LTX/Flow 식 결정론적 카메라·레이어 궤적 프리셋(`studio-motion-trajectory-director.ts`)을
 *   `cut.direction.livingPreset`으로 직접 연결해 실시간 미리보기와 MP4/WebM/GIF 내보내기에 동일 반영한다.
 * - `StudioDirectorMaskEditor` + `repairStudioAiComicImageRegion`으로 컷 그림 전체를 갈아엎지 않고
 *   특정 마스크 영역만 인라인으로 리테이크한다.
 */
import { SlidersHorizontal, Undo2, Wand2 } from "lucide-react";
import { useMemo, useRef, useState, type JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioDirectorMaskEditor } from "../ai/StudioDirectorMaskEditor";
import { loadEffectiveStudioAiSettings } from "../ai/studio-ai-settings";
import { repairStudioAiComicImageRegion } from "../ai/studio-ai-comic-director-media";
import {
  useStudioServerFreeImageStatus,
} from "../workspace/server-ai-client";
import {
  buildLivingPanelPreset,
  compileDirectorTimeline,
  type DirectorTimelineDocument,
  type LivingPanelPresetId,
} from "./director-timeline/studio-motion-trajectory-director";
import type { CutDirection, MotionCut } from "./motion-webtoon-model";

const LIVING_PRESETS: readonly {
  readonly id: LivingPanelPresetId | "";
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { id: "", labelKo: "기본 카메라만", labelEn: "Camera move only" },
  { id: "subtle-breath", labelKo: "인물 미세 호흡", labelEn: "Subtle breathing" },
  { id: "eye-blink", labelKo: "시선 · 눈꺼풀 움직임", labelEn: "Eye blink pulse" },
  { id: "hair-breeze", labelKo: "머리카락 바람 궤적", labelEn: "Hair breeze arc" },
  { id: "parallax-dolly-in", labelKo: "2.5D 심도 줌인", labelEn: "Parallax dolly in" },
  { id: "rain-drift", labelKo: "사선 빗줄기 드리프트", labelEn: "Rain drift" },
];

export interface MotionWebtoonDirectorRetakePanelProps {
  readonly cut: MotionCut;
  readonly onUpdateCut: (patch: Partial<MotionCut>) => void;
}

export function MotionWebtoonDirectorRetakePanel({
  cut,
  onUpdateCut,
}: MotionWebtoonDirectorRetakePanelProps): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const serverFreeImage = useStudioServerFreeImageStatus();
  const freeRepair = useMemo(
    () => (serverFreeImage?.configured && serverFreeImage.references?.configured ? serverFreeImage.references : null),
    [serverFreeImage],
  );
  const [retakeOpen, setRetakeOpen] = useState(false);
  const [maskDataUrl, setMaskDataUrl] = useState("");
  const [retakePrompt, setRetakePrompt] = useState(
    "선택한 마스크 영역의 표정·시선만 자연스럽게 다듬고 구도와 화풍은 그대로 유지",
  );
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [previousImageUrl, setPreviousImageUrl] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const livingPreset = cut.direction.livingPreset;
  const presetMeta = useMemo(
    () => (livingPreset ? buildLivingPanelPreset(livingPreset) : null),
    [livingPreset],
  );

  const trajectorySummary = useMemo(() => {
    if (!presetMeta) return null;
    const anchor = {
      assetRef: cut.imageUrl,
      focusPoint: { x: 0.5, y: 0.5 },
      exposureEv: 0,
    };
    const doc: DirectorTimelineDocument = {
      id: `cut-trajectory-${cut.id}`,
      title: cut.altKo,
      fps: 24,
      aspectRatio: "9:16",
      deterministicSeed: 1,
      scenes: [
        {
          id: "scene-1",
          title: cut.altKo,
          shots: [
            {
              id: cut.id,
              sceneId: "scene-1",
              label: cut.altKo,
              durationMs: Math.round(cut.direction.durationSeconds * 1000),
              startAnchor: anchor,
              endAnchor: anchor,
              cameraRig: presetMeta.cameraRig,
              trajectories: [],
              motionBrushes: presetMeta.motionBrushes,
              livingPreset,
            },
          ],
        },
      ],
    };
    const compiled = compileDirectorTimeline(doc);
    return `${compiled.totalFrames}프레임 · ${presetMeta.descriptionKo}`;
  }, [cut.altKo, cut.direction.durationSeconds, cut.id, cut.imageUrl, livingPreset, presetMeta]);

  const handleSelectLivingPreset = (nextId: string) => {
    const nextDirection: CutDirection = {
      ...cut.direction,
      livingPreset: nextId ? (nextId as LivingPanelPresetId) : undefined,
    };
    onUpdateCut({ direction: nextDirection });
  };

  const handleRunRetake = async () => {
    if (!maskDataUrl || busy || !cut.imageUrl.trim()) return;
    let aiSettings: ReturnType<typeof loadEffectiveStudioAiSettings>["settings"] | null = null;
    try {
      aiSettings = loadEffectiveStudioAiSettings(globalThis.sessionStorage).settings;
    } catch {
      /* sessionStorage unavailable */
    }
    const hasPersonalKey = Boolean(aiSettings?.apiKey && aiSettings?.baseUrl);
    if (!hasPersonalKey && !freeRepair) {
      setStatusMessage(
        t(
          "개인 이미지 키나 서버 무료 이미지 AI 연결이 필요해요.",
          "Personal image key or free image AI connection is required.",
        ),
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setStatusMessage(null);
    try {
      const repairInput = {
        sourceImageDataUrl: cut.imageUrl,
        maskDataUrl,
        prompt: retakePrompt,
        target: "composition" as const,
        parentCandidateId: cut.id,
        signal: controller.signal,
      };
      const result = hasPersonalKey && aiSettings
        ? await repairStudioAiComicImageRegion({ settings: aiSettings, ...repairInput })
        : freeRepair
          ? await (
              await import("../ai/studio-ai-free-image-repair")
            ).repairStudioAiComicImageRegionWithFreeImage({
              ...repairInput,
              referenceMaxEdge: freeRepair.maxEdge,
              referenceModel: freeRepair.model,
            })
          : null;
      if (!result || controller.signal.aborted) {
        setStatusMessage(t("부분 리테이크를 취소했어요.", "Retake cancelled."));
        return;
      }
      if (!result.ok) {
        setStatusMessage(result.error);
        return;
      }
      setPreviousImageUrl(cut.imageUrl);
      onUpdateCut({ imageUrl: result.data.imageDataUrl });
      setStatusMessage(
        t(
          "마스크 영역만 부분 리테이크해 이 컷에 바로 반영했어요.",
          "Updated cut with localized mask retake.",
        ),
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : t("부분 리테이크에 실패했어요.", "Failed to apply localized retake."),
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
  };

  return (
    <details
      className="mw-retake-details rounded-xl border border-line bg-panel/60 p-2.5"
      data-testid="motion-webtoon-trajectory-retake-details"
    >
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg">
        <span className="inline-flex items-center gap-1.5 [word-break:keep-all]">
          <SlidersHorizontal size={14} className="text-accent" aria-hidden />
          {t("궤적 프리셋 · 부분 프레임 리테이크", "Trajectory & inline frame retake")}
        </span>
        <span className="text-xs text-fg-3">
          {livingPreset
            ? LIVING_PRESETS.find((item) => item.id === livingPreset)?.labelKo
            : t("접힘", "Collapsed")}
        </span>
      </summary>

      <div className="mt-2.5 space-y-3 border-t border-line pt-2.5">
        <label className="mw-field">
          <span>{t("Living Panel 궤적 프리셋", "Living Panel trajectory preset")}</span>
          <select
            aria-label={t("Living Panel 궤적 프리셋", "Living Panel trajectory preset")}
            value={livingPreset ?? ""}
            onChange={(event) => handleSelectLivingPreset(event.target.value)}
          >
            {LIVING_PRESETS.map((preset) => (
              <option key={preset.id || "none"} value={preset.id}>
                {t(preset.labelKo, preset.labelEn)}
              </option>
            ))}
          </select>
        </label>
        {trajectorySummary ? (
          <p className="text-xs text-fg-2" data-testid="motion-living-preset-summary">
            {trajectorySummary}
          </p>
        ) : null}

        <div className="space-y-2 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="mw-btn mw-btn-small min-h-11"
              aria-expanded={retakeOpen}
              onClick={() => setRetakeOpen((open) => !open)}
            >
              <Wand2 size={14} aria-hidden />
              {retakeOpen
                ? t("리테이크 마스크 닫기", "Close retake mask")
                : t("선택 컷 부분 수정 (마스크 리테이크)", "Inline frame retake (mask)")}
            </button>
            {previousImageUrl ? (
              <button
                type="button"
                className="mw-btn mw-btn-small min-h-11"
                onClick={() => {
                  onUpdateCut({ imageUrl: previousImageUrl });
                  setPreviousImageUrl(null);
                  setStatusMessage(t("직전 원본 컷으로 되돌렸어요.", "Restored previous frame."));
                }}
              >
                <Undo2 size={14} aria-hidden />
                {t("원본 컷 복구", "Restore frame")}
              </button>
            ) : null}
          </div>

          {retakeOpen ? (
            <div className="space-y-2" data-testid="motion-inline-retake-workspace">
              <StudioDirectorMaskEditor
                source={cut.imageUrl}
                onChange={setMaskDataUrl}
                imageAlt={cut.altKo || t("리테이크 대상 컷", "Cut for retake")}
                maskLabel={t("다시 그릴 컷 영역 마스크", "Cut retake mask")}
              />
              <label className="mw-field">
                <span>{t("부분 수정 지시", "Retake instruction")}</span>
                <input
                  type="text"
                  value={retakePrompt}
                  onChange={(event) => setRetakePrompt(event.target.value)}
                  maxLength={240}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="mw-btn mw-btn-primary min-h-11"
                  disabled={busy || !maskDataUrl}
                  onClick={() => void handleRunRetake()}
                >
                  {busy
                    ? t("선택 영역 리테이크 중…", "Retaking region…")
                    : t("마스크 영역만 다시 생성", "Apply mask retake")}
                </button>
                {busy ? (
                  <button
                    type="button"
                    className="mw-btn mw-btn-small min-h-11"
                    onClick={() => abortRef.current?.abort()}
                  >
                    {t("취소", "Cancel")}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {statusMessage ? (
            <p className="text-xs text-fg-2" role="status">
              {statusMessage}
            </p>
          ) : null}
        </div>
      </div>
    </details>
  );
}
