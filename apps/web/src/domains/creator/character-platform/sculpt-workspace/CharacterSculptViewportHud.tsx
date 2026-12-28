/**
 * Character Shaper — floating controls over the 3D viewport.
 *
 * 카메라 프리셋과 선택 필드는 모든 화면에서 별도의 정상 흐름 bar가 예약한 공간을 사용한다.
 * Top-right: turntable, lighting tone, transparent background, zoom.
 * Bottom-left: a status pill (model status / busy reason / hold-to-compare). Every control is a
 * labelled 44px button; the wrapper is pointer-transparent so orbiting the model keeps working.
 */
import { CircleQuestionMark, Eye, EyeOff, LoaderCircle, Maximize2, PenLine, RotateCw, SlidersHorizontal, SunMedium, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { STUDIO_3D_ACTION_LABELS } from "../../scene-3d/viewport-ui/studio-3d-terminology";
import { StudioHudPill } from "../../workspace/chrome-ui";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { r3c04StatusText } from "../../studio-creator-workflow-status-i18n";
import {
  StudioLtConvertDialog,
  type StudioLtConvertDialogSource,
} from "../../lt-convert/StudioLtConvertDialog";
import { createStudioLtConvertLayerPayloads } from "../../lt-convert/studio-lt-convert-layer";
import { captureCharacterShaperLt } from "./character-sculpt-lt-capture";
import { encodeStudioLtPng } from "../../lt-convert/studio-lt-raster-output";
import { decodeStudioLtSourceFile } from "../../lt-convert/studio-lt-convert-source";
import type { StudioLtConvertResult } from "../../lt-convert/studio-lt-convert";
import { resolveVrmLibraryEntryDisplayName } from "../../vrm/studio-vrm-display-name";
import { CAMERA_PRESETS } from "../../vrm/studio-vrm-poser-catalogs";

import {
  characterLightingToneLabel,
  nextCharacterLightingTone,
} from "./character-sculpt-ui-model";
import { resolveViewportKeycapStatusGuide } from "./character-viewport-input-guide";

import { useCharacterShaperSessionSettings } from "./character-sculpt-session-settings";

import type { CharacterShaperViewportHudProps } from "./character-sculpt-ui-contract";
import type { LoadStatus } from "../../vrm/StudioVrmPoserTypes";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const HUD_BUTTON = cn(
  "grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-xl border border-line/70 bg-panel/85 text-fg-2 shadow-sm",
  "transition-colors duration-150 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const HUD_BUTTON_ACTIVE = "border-accent/60 bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent";

/**
 * 도구 이름표. 터치 화면의 세로 도구에서만 보인다(마우스 화면은 툴팁이 같은 이름을 보여 준다).
 * 터치에는 올려 보기(hover)가 없어 아이콘만으로는 뜻을 알기 어렵다.
 */
function HudLabel({ children }: { readonly children: string }) {
  return <span aria-hidden data-character-hud-label="true">{children}</span>;
}

function statusText(input: {
  readonly status: LoadStatus;
  readonly compareActive: boolean;
  readonly fingerComparison?: string;
  readonly busyReason: string | null;
  readonly cameraLabel: string;
  readonly transparent: boolean;
  readonly paintMode: boolean;
}): { readonly text: string; readonly accent: boolean } {
  if (input.compareActive) return { text: input.fingerComparison ?? r3c04StatusText("studio.r3c04Status.shaper.viewportHud.comparing", "기준 상태 보는 중"), accent: true };
  if (input.busyReason) return { text: input.busyReason, accent: true };
  if (input.status === "loading") return { text: r3c04StatusText("studio.r3c04Status.shaper.viewportHud.loading", "VRM 불러오는 중"), accent: false };
  if (input.status === "error") return { text: r3c04StatusText("studio.r3c04Status.shaper.viewportHud.loadFailed", "불러오기 실패"), accent: false };
  if (input.status === "empty") return { text: r3c04StatusText("studio.r3c04Status.shaper.viewportHud.emptyModel", "모델 없음"), accent: false };
  const parts = [input.cameraLabel];
  if (input.paintMode) parts.push("표면 드로잉");
  if (input.transparent) parts.push("투명 배경");
  return { text: parts.join(" · "), accent: false };
}

export function CharacterShaperViewportHud({ h, binding, compact, onShowGuide, onInsertLtLayers, detailId, onHandNotice, compactToolsOpen: controlledCompactToolsOpen, onCompactToolsOpenChange }: CharacterShaperViewportHudProps & {
  detailId?: string;
  onHandNotice?: (notice: { ok: boolean; text: string }) => void;
  compactToolsOpen?: boolean;
  onCompactToolsOpenChange?: (open: boolean) => void;
}) {
  const settings = useCharacterShaperSessionSettings();
  const locale = useI18n((state) => state.lang);
  const bt = useBilingual("CharacterShaperViewportHud");
  const toolsPanelId = useId();
  const [internalCompactToolsOpen, setInternalCompactToolsOpen] = useState(false);
  const compactToolsOpen = controlledCompactToolsOpen ?? internalCompactToolsOpen;
  const setCompactToolsOpen = (next: boolean) => {
    if (controlledCompactToolsOpen === undefined) setInternalCompactToolsOpen(next);
    onCompactToolsOpenChange?.(next);
  };
  const [ltOpen, setLtOpen] = useState(false);
  const [ltApplyError, setLtApplyError] = useState<string | null>(null);
  const [ltSource, setLtSource] = useState<StudioLtConvertDialogSource>({
    status: "idle",
    imageData: null,
    error: null,
    label: "3D 뷰 캡처",
  });
  const status: LoadStatus = h.status ?? "empty";
  const activeCameraId: string = detailId ?? (typeof h.activeCameraId === "string" ? h.activeCameraId : "front");
  const turntable = Boolean(h.turntable);
  const transparent = Boolean(h.transparentBackground);
  const paintMode = Boolean(h.texturePaintModeSelected);
  const cameraLocked = Boolean(h.viewportCameraInteractionLocked || h.isCapturing || h.isSharingPose || h.isThumbnailCapturing);
  const lightingTone: string | undefined = typeof h.lightingTone === "string" ? h.lightingTone : undefined;
  const modelReady = status === "ready";
  const activePresetLabel = CAMERA_PRESETS.find((preset) => preset.id === activeCameraId)?.label ?? "정면";
  const entries: readonly VrmLibraryEntry[] = Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
  const activeEntry = entries.find((entry) => entry.id === h.activeModelId) ?? null;
  const modelName = activeEntry ? resolveVrmLibraryEntryDisplayName(activeEntry, locale) : null;
  const viewingHand = detailId === "inspectLeftHand" || detailId === "inspectRightHand";
  const handView = binding.handSide === "left" ? bt("왼손 편집", "Edit left hand")
    : binding.handSide === "right" ? bt("오른손 편집", "Edit right hand")
    : detailId === "inspectLeftHand" ? bt("양손 적용 · 왼손 보기", "Edit both · View left")
    : bt("양손 적용 · 오른손 보기", "Edit both · View right");
  const side = detailId === "inspectLeftHand" ? "left" : "right";
  const canShowRaise = Boolean(viewingHand && binding.poseEditor?.raiseHand && modelReady && !(compact && compactToolsOpen));
  const raiseLabel = side === "left" ? bt("왼손 들기", "Raise left hand") : bt("오른손 들기", "Raise right hand");
  const raiseHand = () => {
    const result = binding.poseEditor?.raiseHand?.(side, raiseLabel);
    if (!result) return;
    const text = {
      applied: bt("손 모양은 그대로 두고 팔을 들었어요.", "Arm raised with your hand shape intact."),
      unchanged: bt("이미 손을 들고 있어요.", "The hand is already raised."),
      held: bt("소품을 놓은 뒤 손을 들어 주세요.", "Release the prop before raising this hand."),
      locked: bt("팔의 잠금과 고정 상태를 확인해 주세요.", "Check arm locks and pinned joints."),
      unavailable: bt("이 자세에서는 손을 들기 어려워요.", "Cannot raise this hand safely in this pose."),
    }[result];
    onHandNotice?.({ ok: result === "applied" || result === "unchanged", text });
  };
  const originalHand = binding.handSide === "both" ? bt("처음 양손 모양", "Original hands")
    : binding.handSide === "left" ? bt("처음 왼손 모양", "Original left hand") : bt("처음 오른손 모양", "Original right hand");
  const pill = statusText({
    status,
    compareActive: binding.compareActive,
    fingerComparison: viewingHand ? originalHand : undefined,
    busyReason: binding.busyReason,
    cameraLabel: viewingHand ? handView : activePresetLabel,
    transparent: transparent && !viewingHand,
    paintMode,
  });
  const lightingLabel = characterLightingToneLabel(lightingTone);

  const hostRef = useRef(h);
  useEffect(() => { hostRef.current = h; });
  const request = useRef(0);
  const insertion = useRef<AbortController | null>(null);
  const [applying, setApplying] = useState(false);
  useEffect(() => () => { request.current += 1; insertion.current?.abort(); }, []);
  const closeLt = () => {
    request.current += 1;
    insertion.current?.abort();
    insertion.current = null;
    setApplying(false);
    setLtOpen(false);
    setLtSource({ status: "idle", imageData: null, error: null, label: "" });
  };
  const openLtDialog = async () => {
    setCompactToolsOpen(false);
    insertion.current?.abort();
    const controller = new AbortController();
    insertion.current = controller;
    const token = ++request.current;
    setLtApplyError(null);
    setLtOpen(true);
    setLtSource({ status: "capturing", imageData: null, error: null, label: "3D 뷰 캡처" });
    try {
      const imageData = await captureCharacterShaperLt(h, () => hostRef.current, controller.signal);
      if (request.current !== token) return;
      setLtSource({ status: "ready", imageData, label: "3D 뷰 캡처", error: null });
    } catch (cause) {
      if (request.current !== token) return;
      setLtSource({ status: "error", imageData: null, label: "3D 뷰 캡처",
        error: cause instanceof Error ? cause.message : r3c04StatusText("studio.r3c04Status.shaper.viewportHud.captureFailed", "3D 뷰 캡처에 실패했어요.") });
    } finally {
      if (insertion.current === controller) insertion.current = null;
    }
  };

  const handleLtImportImage = useCallback(async (file: File) => {
    insertion.current?.abort();
    insertion.current = null;
    setApplying(false);
    const token = ++request.current;
    setLtApplyError(null);
    setLtSource({ status: "capturing", imageData: null, error: null, label: file.name });
    try {
      const imageData = await decodeStudioLtSourceFile(file);
      if (request.current === token) setLtSource({ status: "ready", imageData, error: null, label: file.name });
    } catch (cause) {
      if (request.current === token) setLtSource({ status: "error", imageData: null, label: file.name,
        error: cause instanceof Error ? cause.message : r3c04StatusText("studio.r3c04Status.shaper.viewportHud.imageLoadFailed", "이미지를 불러오지 못했어요.") });
    }
  }, []);

  const handleLtApply = async (result: StudioLtConvertResult) => {
    if (!onInsertLtLayers || insertion.current) return;
    const controller = new AbortController();
    insertion.current = controller;
    setApplying(true);
    try {
      const [line, tone] = createStudioLtConvertLayerPayloads(result);
      const committed = await onInsertLtLayers([encodeStudioLtPng(line), encodeStudioLtPng(tone)], controller.signal);
      if (controller.signal.aborted) return;
      if (!committed) {
        setLtApplyError(r3c04StatusText("studio.r3c04Status.shaper.viewportHud.ltNotConnected", "이 페이지에 레이어를 추가할 수 없어요. 원고의 편집 권한과 잠금 상태를 확인하세요."));
        return;
      }
      closeLt();
    } catch (cause) {
      if (!controller.signal.aborted) setLtApplyError(cause instanceof Error ? cause.message : r3c04StatusText("studio.r3c04Status.shaper.viewportHud.layerAddFailed", "레이어를 추가하지 못했어요."));
    } finally {
      if (insertion.current === controller) { insertion.current = null; setApplying(false); }
    }
  };

  const downloadLt = (result: StudioLtConvertResult, kind: "line" | "tone") => {
    try {
      const [line, tone] = createStudioLtConvertLayerPayloads(result);
      const png = encodeStudioLtPng(kind === "line" ? line : tone);
      const link = document.createElement("a");
      link.href = png.src;
      link.download = png.name + ".png";
      link.click();
      setLtApplyError(null);
    } catch (cause) { setLtApplyError(cause instanceof Error ? cause.message : r3c04StatusText("studio.r3c04Status.shaper.outputDock.pngSaveFailed", "PNG를 저장하지 못했어요.")); }
  };
  const toolButtons = (
    <>
      <button
        type="button"
        aria-pressed={turntable}
        aria-keyshortcuts="T"
        disabled={paintMode || cameraLocked || !modelReady}
        title={
          paintMode
            ? "표면 드로잉 중에는 턴테이블을 잠가요."
            : turntable
              ? "턴테이블 정지 (T)"
              : "턴테이블 회전 (T)"
        }
        aria-label={turntable ? "턴테이블 정지" : "턴테이블 회전"}
        onClick={() => h.setTurntable((value: boolean) => !value)}
        className={cn(HUD_BUTTON, turntable && HUD_BUTTON_ACTIVE)}
      >
        <RotateCw
          size={17}
          aria-hidden
          className={turntable ? "animate-spin [animation-duration:3s] motion-reduce:animate-none" : ""}
        />
        <HudLabel>{bt("회전", "Spin")}</HudLabel>
      </button>
      <button
        type="button"
        aria-label={`조명 톤 바꾸기 (현재 ${lightingLabel})`}
        title={`조명 톤: ${lightingLabel} → ${characterLightingToneLabel(nextCharacterLightingTone(lightingTone))}`}
        disabled={!modelReady}
        onClick={() => h.setLightingTone(nextCharacterLightingTone(lightingTone))}
        className={cn(HUD_BUTTON, "relative")}
      >
        <SunMedium size={17} aria-hidden />
        <span aria-hidden data-character-hud-tone="true" className="absolute inset-x-0 bottom-0.5 text-center text-xs font-semibold leading-none">
          {lightingLabel}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={transparent}
        aria-label={transparent ? "투명 배경 끄기" : "투명 배경 켜기"}
        title={transparent ? "투명 배경 · 캔버스에 추가하면 캐릭터만 남아요" : "배경색 포함 · 투명 배경으로 바꾸려면 누르세요"}
        onClick={() => h.setTransparentBackground(!transparent)}
        className={cn(
          HUD_BUTTON,
          transparent &&
            "border-accent/60 text-accent [background-image:linear-gradient(45deg,oklch(0.75_0.01_80/0.22)_25%,transparent_25%),linear-gradient(-45deg,oklch(0.75_0.01_80/0.22)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,oklch(0.75_0.01_80/0.22)_75%),linear-gradient(-45deg,transparent_75%,oklch(0.75_0.01_80/0.22)_75%)] [background-position:0_0,0_6px,6px_-6px,-6px_0] [background-size:12px_12px]",
        )}
      >
        {transparent ? <Eye size={17} aria-hidden /> : <EyeOff size={17} aria-hidden />}
        <HudLabel>{bt("배경", "BG")}</HudLabel>
      </button>
      <div className={cn("my-0.5 h-px w-full bg-line/70", compact && "hidden")} aria-hidden />
      <button
        type="button"
        aria-label="확대"
        title="확대"
        disabled={cameraLocked || !modelReady}
        onClick={() => h.zoomViewport(0.82)}
        className={HUD_BUTTON}
      >
        <ZoomIn size={17} aria-hidden />
        <HudLabel>{bt("확대", "Zoom in")}</HudLabel>
      </button>
      <button
        type="button"
        aria-label="축소"
        title="축소"
        disabled={cameraLocked || !modelReady}
        onClick={() => h.zoomViewport(1.22)}
        className={HUD_BUTTON}
      >
        <ZoomOut size={17} aria-hidden />
        <HudLabel>{bt("축소", "Zoom out")}</HudLabel>
      </button>
      <button
        type="button"
        aria-label="시점 초기화"
        title="시점 초기화"
        disabled={cameraLocked || !modelReady}
        onClick={() => h.handleViewReset()}
        className={HUD_BUTTON}
      >
        <Maximize2 size={17} aria-hidden />
        <HudLabel>{bt("초기화", "Reset")}</HudLabel>
      </button>
      <div className={cn("my-0.5 h-px w-full bg-line/70", compact && "hidden")} aria-hidden />
      <button
        type="button"
        aria-label={STUDIO_3D_ACTION_LABELS.extractLineTone}
        title={`${STUDIO_3D_ACTION_LABELS.extractLineTone} · 3D 뷰를 선화와 톤 레이어로 분리해요`}
        disabled={!modelReady}
        onClick={openLtDialog}
        className={HUD_BUTTON}
      >
        <PenLine size={17} aria-hidden />
        <HudLabel>{bt(STUDIO_3D_ACTION_LABELS.extractLineTone, "Line & Tone")}</HudLabel>
      </button>
    </>
  );

  return (
    <div
      data-character-shaper-hud="true"
      className="pointer-events-none absolute inset-0 z-20"
    >
      <div
        data-character-shaper-hud-controls="true"
        data-compact-tools-open={compact ? (compactToolsOpen ? "true" : "false") : "true"}
        className={cn(
          "pointer-events-auto absolute right-2 top-2 flex flex-col gap-1.5",
          compact && "items-end",
        )}
      >
        {compact ? (
          <div
            role="group"
            aria-label="뷰포트 보기 설정"
            data-character-hud-compact-bar="true"
            className="flex items-center justify-end gap-1.5"
          >
            <button
              type="button"
              data-testid="shaper-hud-tools-toggle"
              data-character-hud-tools-toggle="true"
              aria-expanded={compactToolsOpen}
              aria-controls={toolsPanelId}
              aria-label={compactToolsOpen ? bt("보기 도구 접기", "Hide view tools") : bt("보기 도구 펼치기", "Show view tools")}
              title={compactToolsOpen ? bt("보기 도구 접기", "Hide view tools") : bt("보기 도구 펼치기", "Show view tools")}
              onClick={() => setCompactToolsOpen(!compactToolsOpen)}
              className={cn(
                "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-line/70 bg-panel/90 px-3 text-xs font-semibold text-fg-2 shadow-sm [word-break:keep-all]",
                "transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none",
                STUDIO_FOCUS_RING,
                compactToolsOpen && HUD_BUTTON_ACTIVE,
              )}
            >
              <SlidersHorizontal size={15} aria-hidden />
              <span>{bt("보기 도구", "View tools")}</span>
            </button>
            {onShowGuide ? (
              <button
                type="button"
                data-character-gesture-guide-trigger="true"
                aria-label={bt("화면 조작 안내 보기", "Show touch controls")}
                title={bt("화면 조작 안내", "Touch controls")}
                onClick={() => {
                  setCompactToolsOpen(false);
                  onShowGuide();
                }}
                className={HUD_BUTTON}
              >
                <CircleQuestionMark size={17} aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}
        <div
          id={toolsPanelId}
          role="group"
          aria-label={compact ? bt("뷰포트 빠른 도구", "Viewport quick tools") : "뷰포트 보기 설정"}
          data-character-hud-tools="true"
          data-app-tooltip-preferred-side={compact ? undefined : "left"}
          data-compact-tools-open={compact ? (compactToolsOpen ? "true" : "false") : "true"}
          className={cn(
            compact
              ? compactToolsOpen
                ? "grid grid-cols-2 gap-1.5 rounded-2xl border border-line-strong/80 bg-panel/95 p-1.5 shadow-lg"
                : "hidden"
              : "flex flex-col gap-1.5",
          )}
        >
          {toolButtons}
        </div>
      </div>

      <div
        data-character-hud-status="true"
        data-has-raise-hand={canShowRaise ? "true" : undefined}
        className={cn("absolute bottom-2 left-2 flex gap-1.5",
          compact && canShowRaise
            ? "pointer-events-none right-2 items-end justify-between"
            : "pointer-events-auto max-w-[calc(100%-10.5rem)] flex-wrap items-center xl:max-w-[75%]",
        )}
      >
        <div role="status" className="min-w-0 max-w-full">
          <StudioHudPill
            accent={pill.accent}
            title={modelName ? `${modelName} · ${pill.text}` : pill.text}
            className="max-w-full truncate"
          >
            {status === "loading" ? (
              <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />
            ) : null}
            {pill.text}
          </StudioHudPill>
        </div>
        {canShowRaise && (
          <button type="button" data-character-raise-hand={side}
            className={cn("pointer-events-auto inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-accent/60 bg-panel px-2.5 text-xs font-semibold text-fg enabled:hover:bg-accent enabled:hover:text-on-accent disabled:cursor-not-allowed disabled:border-line disabled:text-fg-3", STUDIO_FOCUS_RING)}
            disabled={Boolean(cameraLocked || binding.busyReason || binding.compareActive || binding.previewEntryId
              || (binding.handSide !== "both" && binding.handSide !== side))}
            title={bt("손 모양을 유지하며 얼굴 옆으로 들어요.", "Raise the hand beside the face without changing its shape.")}
            onClick={raiseHand}>{raiseLabel}</button>
        )}
        {!compact && modelReady ? (
          <div
            data-testid="shaper-hud-context-keycaps"
            aria-label="단축키 안내"
            className="hidden items-center gap-2 rounded-xl border border-line/60 bg-panel/85 px-2.5 py-1 text-xs font-medium text-fg-2 shadow-sm xl:flex"
          >
            {resolveViewportKeycapStatusGuide({
              tab: paintMode ? "draw" : "camera",
              drawingActive: paintMode,
              cameraStyle: settings?.cameraStyle,
              primaryMouseOrbit: settings?.primaryMouseOrbit,
            }).map((item) => (
              <span key={item.keycap} className="inline-flex items-center gap-1">
                <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded border border-line-strong/70 bg-card px-1 font-mono text-xs font-bold text-fg">
                  {item.keycap}
                </kbd>
                <span>{bt(item.labelKo, item.labelEn)}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <StudioLtConvertDialog
        open={ltOpen}
        source={ltSource}
        applyError={ltApplyError}
        onImportImage={handleLtImportImage}
        onApply={onInsertLtLayers ? handleLtApply : undefined}
        applying={applying}
        onDownload={downloadLt}
        onCancel={closeLt}
      />
    </div>
  );
}
