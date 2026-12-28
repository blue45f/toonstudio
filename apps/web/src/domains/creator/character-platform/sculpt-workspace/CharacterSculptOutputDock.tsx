/**
 * 3D 캐릭터 출력 도구. 원고와 3D 배경은 같은 편집기의 현재 장면을 사용한다.
 * 파일 저장은 별도 캡처 세션을 사용하고 PSD에서 제외한 레이어도 결과에 표시한다.
 */
import { Box, Camera, Ellipsis, FileImage, ImageDown, Images, Layers, Paintbrush, Video } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import "../../studio-creator-workflow-status-i18n";
import { useCharacterShaperOutputSettings } from "./character-sculpt-session-settings";
import { roundExportSize } from "../../vrm/studio-vrm-poser-helpers";
import { encodeStudioVrmCapturePngBlob, captureStudioVrmRgbaCooperatively } from "../../vrm/studio-vrm-raster-capture";

import { createCharacterFramedCamera, DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-sculpt-framing";
import {
  characterOutputFrameVisible, characterOutputSizeIssue, characterOutputUsesWholeViewport, planCharacterOutputCapture, readCharacterViewportPixels,
} from "./character-output-size";
import { CharacterEditorSheet } from "./CharacterEditorSheet";
import { CharacterShaperFramingControls } from "./CharacterSculptFramingControls";
import { CharacterOutputSizeControls } from "./CharacterOutputSizeControls";
import { useCharacterOutputSizeIssueText } from "./use-character-output-size-issue";
import { readEditableCutFrame } from "../../vrm/studio-vrm-linked-cut-frame";
import { CharacterShaperProjectFileActions, CharacterShaperProjectFileStatus } from "./CharacterSculptProjectFileActions";
import { acquireCharacterExportSession } from "./character-sculpt-export";
import { resolveCharacterSemanticSceneInputs } from "./character-sculpt-psd-scene-inputs";
import { boundCharacterSemanticCaptureSize, exportCharacterSemanticPsd } from "./character-sculpt-semantic-psd";
import { CHARACTER_GROOM_PREVIEW_PREFIX, pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";

import type { CharacterExportSession } from "./character-sculpt-export";
import type { CharacterShaperDrawerMode, CharacterShaperOutputDockProps } from "./character-sculpt-ui-contract";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";
import type { ReactNode } from "react";
import type { Camera as ThreeCamera } from "three";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import "./character-sculpt-i18n";

type DrawerMode = Exclude<CharacterShaperDrawerMode, null>;
type ExportKind = "png" | "psd" | "sheet4" | "sheet8";

interface DockNotice {
  readonly tone: "info" | "good" | "bad";
  readonly text: string;
  readonly detail?: string;
}

const DRAWER_BUTTONS: readonly { readonly id: DrawerMode; readonly label: string; readonly icon: typeof Images }[] = [
  { id: "reference", label: "참고 이미지 AI 추천", icon: Images },
  { id: "photo", label: "사진 포즈", icon: Camera },
  { id: "webcam", label: "웹캠", icon: Video },
];

const NOTICE_MS = 9000;
const PSD_PROGRESS_LABELS: Readonly<Record<string, string>> = {
  beauty: "미리보기", flat: "밑색", shading: "음영·하이라이트",
  "line-outer": "외곽선", "line-inner": "내부선", "line-ink": "3D 펜선", "line-hair": "머리 선",
  shadow: "음영", highlight: "하이라이트", "surface-paint": "표면 드로잉",
  "mask-face": "얼굴 마스크", "mask-eyes": "눈 마스크", "mask-hair": "머리카락 마스크",
  "mask-skin": "피부 마스크", "mask-top": "상의 마스크", "mask-bottom": "하의 마스크",
  "mask-shoes": "신발 마스크", "mask-accessory": "액세서리 마스크", "eye-highlight": "눈 하이라이트",
};

const BUTTON = cn(
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2",
  "transition-colors duration-150 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const ICON_BUTTON = cn(
  "grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2",
  "transition-colors duration-150 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

const PRIMARY_ICON_BUTTON = cn(ICON_BUTTON, "border-accent/60 bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent");

const ACTIVE_BUTTON = "border-accent/60 bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent";

const PRIMARY_BUTTON = cn(
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-accent/60 bg-accent px-3 text-xs font-semibold text-on-accent",
  "transition-colors duration-150 hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

function safeFileStem(name: string): string {
  const cleaned = name.normalize("NFKC").replace(/[\\/:*?"<>|\s]+/gu, "-").replace(/-+/gu, "-").replace(/^-|-$/gu, "");
  return cleaned.length > 0 ? cleaned.slice(0, 48) : "character";
}

function timestamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** Anchor click download; blocked or unsupported environments report instead of failing silently. */
function downloadBlob(blob: Blob, fileName: string): boolean {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof document === "undefined") {
    return false;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

export function CharacterShaperOutputDock({
  h,
  binding,
  drawer,
  onOpenDrawer,
  paintActive,
  onTogglePaint,
  compact,
  collapsedSettings = false,
  framing = DEFAULT_CHARACTER_OUTPUT_FRAMING,
  onFramingChange,
  outputTarget = "canvas",
  projectFile,
  stageActionRoot,
}: CharacterShaperOutputDockProps) {
  const t = useT();
  const bt = useBilingual("CharacterShaperOutputDock");
  const sheetId = useId();
  const statusId = useId();
  const aliveRef = useRef(true);
  const hostRef = useRef(h);
  const exportRef = useRef<CharacterExportSession | null>(null);
  const helperLeaseRef = useRef<(() => void) | null>(null);
  const { psdOptions, setPsdOptions, exportEdge, setExportEdge } = useCharacterShaperOutputSettings();
  const { createHairLayer: psdHairLayerSplit } = psdOptions;
  const describeSizeIssue = useCharacterOutputSizeIssueText();
  const sheetTriggerRef = useRef<HTMLButtonElement>(null);
  const [running, setRunning] = useState<ExportKind | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<DockNotice | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [placing, setPlacing] = useState(false);
  const placingRef = useRef(false);
  const lastHostErrorRef = useRef<string | null>(null);

  useEffect(() => {
    const hostError = typeof h.error === "string" && h.error.trim().length > 0 ? h.error.trim() : null;
    if (hostError && hostError !== lastHostErrorRef.current) {
      lastHostErrorRef.current = hostError;
      if (aliveRef.current && h.status === "ready") {
        setNotice({ tone: "bad", text: hostError });
      }
    } else if (!hostError) {
      lastHostErrorRef.current = null;
    }
  }, [h.error, h.status]);

  useEffect(() => { hostRef.current = h; });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      exportRef.current?.cancel();
      helperLeaseRef.current?.();
      helperLeaseRef.current = null;
    };
  }, []);
  useEffect(() => () => {
    exportRef.current?.cancel();
    helperLeaseRef.current?.();
    helperLeaseRef.current = null;
  }, [h.vrm, h.activeModelId]);

  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const capturing = Boolean(h.insertPreparationMessage || h.isCapturing || h.isSharingPose || h.isThumbnailCapturing || placing);
  const modelReady = h.status === "ready";
  const transparent = Boolean(h.transparentBackground);
  const insertBackgroundColor: string =
    typeof h.insertBackgroundColor === "string" ? h.insertBackgroundColor : "#ffffff";
  const paintDisabledReason: string =
    typeof h.texturePaintDisabledReason === "string" ? h.texturePaintDisabledReason : "";
  const paintBlocked = paintDisabledReason.length > 0;
  const entries: readonly VrmLibraryEntry[] = Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
  const selectedModel = entries.find((entry) => entry.id === h.activeModelId);
  const modelName = selectedModel?.name ?? "character";
  const exportBusy = running !== null;
  const turnaroundBusy = running === "sheet4" || running === "sheet8";
  const auditionActive = binding.previewEntryId != null || binding.compareActive;
  const exportBlocked = capturing || !modelReady || exportBusy || binding.busyReason !== null || auditionActive;
  // Without an open document there is nothing to insert into; the transparent PNG leads instead.
  const fileTarget = outputTarget === "file";

  const fail = (text: string, detail?: string) => {
    if (!aliveRef.current) return;
    setNotice({ tone: "bad", text, detail });
  };

  const readViewportPixels = () => readCharacterViewportPixels(h.captureRef?.current?.gl?.domElement);

  const readCapture = (): { gl: unknown; scene: unknown; camera: unknown } | null => {
    const capture = h.captureRef?.current ?? null;
    if (!capture || !capture.gl || !capture.scene || !capture.camera) return null;
    return capture;
  };

  const toggleOutputSettings = () => {
    if (!turnaroundBusy) setSheetOpen((open) => !open);
  };

  const runExport = (kind: ExportKind) => {
    if (exportBlocked || exportRef.current !== null) return;
    // 정확한 픽셀 크기가 형식 한도를 넘으면 줄이지 않고 이유를 알린다.
    const sizeIssue = kind === "png" || kind === "psd" ? characterOutputSizeIssue(framing, kind) : null;
    if (sizeIssue) { fail(describeSizeIssue(sizeIssue)); return; }
    const capture = readCapture();
    if (!capture) { fail(t("studio.r3c04Status.shaper.outputDock.captureNotReady", "캡처할 3D 장면이 아직 준비되지 않았어요.")); return; }
    const vrm = h.vrm;
    if (!vrm) { fail(t("studio.r3c04Status.shaper.outputDock.noCharacter", "내보낼 캐릭터가 없어요.")); return; }
    let session: CharacterExportSession;
    try {
      session = acquireCharacterExportSession(h, () => hostRef.current);
    } catch (error) {
      fail(error instanceof Error ? error.message : t("studio.r3c04Status.shaper.outputDock.captureStartFailed", "캡처를 시작하지 못했어요."));
      return;
    }
    exportRef.current = session;
    setRunning(kind);
    if (sheetOpen && (kind === "sheet4" || kind === "sheet8")) {
      setSheetOpen(false);
    }
    setNotice(null);
    setProgress(kind === "png" ? t("studio.r3c04Status.shaper.outputDock.progressPng", "PNG로 굽는 중") : kind === "psd" ? t("studio.r3c04Status.shaper.outputDock.progressPsd", "레이어를 나누는 중 · 밑색 · 음영 · 하이라이트 · 선화") : t("studio.r3c04Status.shaper.outputDock.progressSheet", "다각도 설정화 준비 중"));
    void (async () => {
      let releaseHelpers: (() => void) | undefined;
      try {
        await session.freezeSettledPose();
        // 정지 상태를 화면에 반영한 뒤 카메라·포즈와 의상의 표면을 읽는다.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        session.assertCurrent();
        // Finish the frozen raw-bone pose and cloth solve before taking the first layer.
        vrm.update?.(0);
        for (const sync of h.wardrobeXpbdCaptureSyncRef?.current?.values() ?? []) {
          if (!sync().ok) throw new Error(t("studio.r3c04Status.shaper.outputDock.clothSyncFailed", "의상 천 물리를 현재 포즈에 맞추지 못했어요. 다시 시도해 주세요."));
        }
        const sourceCamera = capture.camera as ThreeCamera;
        const gl = capture.gl as { domElement: HTMLCanvasElement };
        const canvasRect = gl.domElement.getBoundingClientRect();
        const display = characterOutputUsesWholeViewport(framing) ? roundExportSize(gl.domElement) : {
          width: canvasRect.width || gl.domElement.width,
          height: canvasRect.height || gl.domElement.height,
        };
        const plan = planCharacterOutputCapture({ display, framing, edge: exportEdge });
        const framed = plan.rect === null
          ? { camera: sourceCamera.clone?.() ?? sourceCamera, screenOutlineScale: 1 }
          : createCharacterFramedCamera(sourceCamera, plan.rect);
        const exportCamera = framed.camera;
        // 정확한 픽셀은 위에서 한도를 검사했으니 그대로 쓰고, 긴 변 기준만 기존처럼 PSD 한도 안으로 줄인다.
        const size = kind === "psd" && !plan.exact ? boundCharacterSemanticCaptureSize(plan.size.width, plan.size.height) : plan.size;
        releaseHelpers = h.acquireVrmCaptureHelperLease({ subjectOnly: kind !== "png" || transparent });
        helperLeaseRef.current = releaseHelpers ?? null;
        let blob: Blob;
        let receipt: DockNotice;
        if (kind === "sheet4" || kind === "sheet8") {
          const { exportCharacterTurnaround } = await import("./character-sculpt-turnaround-export");
          session.assertCurrent();
          const sheet = await exportCharacterTurnaround({
            gl: capture.gl as never, scene: capture.scene as never, camera: sourceCamera,
            count: kind === "sheet4" ? 4 : 8, signal: session.signal, assertCurrent: session.assertCurrent,
            pngSession: h.pngSessionRef?.current ?? undefined,
            onProgress: (text) => { if (aliveRef.current) setProgress(text); },
            onCaptured: () => {
              releaseHelpers?.();
              releaseHelpers = undefined;
              helperLeaseRef.current = null;
            },
          });
          blob = sheet.blob;
          receipt = { tone: "good", text: `${sheet.count}방향 설정화 저장 · ${sheet.width}×${sheet.height} · 동일 축척 · 체커보드 배경` };
        } else if (kind === "png") {
          const rgba = await captureStudioVrmRgbaCooperatively(capture.gl as never, capture.scene as never, exportCamera,
            size, transparent ? { alpha: 0 } : { color: insertBackgroundColor, alpha: 1 }, {
              signal: session.signal,
              screenOutlineScale: framed.screenOutlineScale,
              assertCurrent: session.assertCurrent,
              onProgress: ({ completedTiles, totalTiles }) => {
                if (aliveRef.current) setProgress(`PNG 이미지 만드는 중 · ${Math.round(completedTiles / totalTiles * 100)}%`);
              },
            });
          session.assertCurrent();
          // PNG owns immutable pixels now; restore helpers during worker encoding.
          releaseHelpers?.();
          releaseHelpers = undefined;
          helperLeaseRef.current = null;
          if (aliveRef.current) setProgress("PNG 파일 압축 중");
          blob = await encodeStudioVrmCapturePngBlob(rgba, size, { signal: session.signal, session: h.pngSessionRef?.current ?? undefined });
          receipt = { tone: "good", text: `PNG를 저장했어요 · ${size.width}×${size.height}${transparent ? " · 투명 배경" : ""}` };
        } else {
          const sceneInputs = resolveCharacterSemanticSceneInputs(h, capture.scene as never);
          let result;
          try {
            result = await exportCharacterSemanticPsd({
              capture: { gl: capture.gl as never, scene: capture.scene as never, camera: exportCamera },
              vrm, width: size.width, height: size.height, title: modelName,
              createHairLayer: psdHairLayerSplit,
              screenOutlineScale: framed.screenOutlineScale,
              garmentRoots: sceneInputs.garmentRoots,
              propRoots: sceneInputs.propRoots,
              paintTextureProvider: sceneInputs.paintTextureProvider,
              signal: session.signal, assertCurrent: session.assertCurrent,
              onProgress: ({ pass, phase, completed, total }) => {
                if (!aliveRef.current || exportRef.current !== session || session.signal.aborted) return;
                const label = PSD_PROGRESS_LABELS[pass] ?? "레이어";
                const percent = total > 0 ? Math.round(Math.min(1, Math.max(0, completed / total)) * 100) : 0;
                setProgress(`PSD ${label} ${phase === "render" ? "렌더링" : "계산"} 중 · ${percent}%`);
              },
              onCaptured: () => {
                releaseHelpers?.();
                releaseHelpers = undefined;
                helperLeaseRef.current = null;
                if (aliveRef.current) setProgress("PSD 파일 만드는 중");
              },
            });
          } finally {
            sceneInputs.dispose();
          }
          blob = result.blob;
          const skipped = result.receipt.skipped;
          const shaperPsdFlags = psdHairLayerSplit ? "머리카락 그룹" : "";
          receipt = {
            tone: skipped.length > 0 ? "info" : "good",
            text: `PSD 레이어 ${result.receipt.layerNames.length}개 저장 · ${size.width}×${size.height}${shaperPsdFlags ? ` · ${shaperPsdFlags}` : ""}${skipped.length > 0 ? ` · 건너뛴 패스 ${skipped.length}개` : ""}`,
            detail: skipped.length > 0 ? skipped.map((entry) => `${entry.pass}: ${entry.reason}`).join(" · ") : undefined,
          };
        }
        session.assertCurrent();
        if (!aliveRef.current) return;
        if (!downloadBlob(blob, `${safeFileStem(modelName)}-${timestamp()}${kind.startsWith("sheet") ? `-${kind}` : ""}.${kind === "psd" ? "psd" : "png"}`)) {
          fail(t("studio.r3c04Status.shaper.outputDock.downloadUnavailable", "이 브라우저에서는 파일을 내려받을 수 없어요."));
          return;
        }
        setNotice(receipt);
      } catch (error) {
        if (session.signal.aborted) {
          if (aliveRef.current) setNotice({ tone: "info", text: "내보내기를 취소했어요." });
        } else {
          fail(kind === "png" ? t("studio.r3c04Status.shaper.outputDock.pngSaveFailed", "PNG를 저장하지 못했어요.") : kind === "psd" ? t("studio.r3c04Status.shaper.outputDock.psdExportFailed", "PSD를 내보내지 못했어요.") : t("studio.r3c04Status.shaper.outputDock.sheetExportFailed", "설정화를 내보내지 못했어요."),
            error instanceof Error ? error.message : undefined);
        }
      } finally {
        releaseHelpers?.();
        if (helperLeaseRef.current === releaseHelpers) helperLeaseRef.current = null;
        session.release();
        if (exportRef.current === session) {
          exportRef.current = null;
          if (aliveRef.current) { setRunning(null); setProgress(null); }
        }
      }
    })();
  };

  const savePng = () => runExport("png");
  const exportPsd = () => runExport("psd");
  const placeInBackground = h.handlePlaceInBackground;
  const placementBlocked = exportBlocked || !h.vrm?.scene || !h.activeModelId || !selectedModel || binding.compareActive
    || Boolean(projectFile?.busy || projectFile?.review || h.vrmCreativeReadOnly);
  const stagePicker = useRef<HTMLDialogElement>(null);
  const stageTitle = useId();
  const destinations = h.stageDestinations ?? [];
  const canPlace = typeof placeInBackground === "function" && !fileTarget && !h.returningToStage;
  const hasStagePicker = canPlace && destinations.length > 0;
  const releasePickerKeys = useRef<(() => void) | null>(null);
  const releasePicker = useCallback(() => {
    releasePickerKeys.current?.();
    releasePickerKeys.current = null;
  }, []);
  useLayoutEffect(() => hasStagePicker ? releasePicker : undefined, [hasStagePicker, releasePicker]);
  const openStagePicker = (trigger: HTMLButtonElement) => {
    const picker = stagePicker.current;
    if (!picker || picker.open) return;
    trigger.focus({ preventScroll: true });
    picker.showModal();
    releasePicker();
    // 창 캡처 단계에서 뒤쪽 작업실 단축키만 막고 Esc 취소·Tab 이동·버튼 실행은 브라우저에 맡긴다.
    releasePickerKeys.current = pushCharacterShaperKeyLayer((event) => {
      if (!picker.open || picker !== stagePicker.current) return false;
      if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) event.preventDefault();
      event.stopImmediatePropagation();
      return true;
    }, window);
  };
  const place = async (destination?: string) => {
    if (!placeInBackground || placementBlocked || placingRef.current || exportRef.current) return;
    stagePicker.current?.close();
    placingRef.current = true;
    setPlacing(true);
    setNotice(null);
    setSheetOpen(false);
    const showPlacementFailure = () => {
      const current = hostRef.current;
      if (current.vrm !== h.vrm || current.initialScene !== h.initialScene || current.activeModelId !== h.activeModelId) return;
      const reason = typeof current.error === "string" ? current.error.trim() : "";
      fail(reason || bt(
        "배경에 배치하지 못했어요. 편집 중인 캐릭터를 확인하고 다시 시도해 주세요.",
        "Couldn’t place the character. Check your character and try again.",
      ));
    };
    try {
      // 닫기와 배경 열기는 현재 원고에 장면을 저장한 호스트만 결정한다.
      const outcome = destination ? placeInBackground(destination) : placeInBackground();
      const accepted = typeof outcome === "object" ? await outcome : outcome;
      if (accepted === false) showPlacementFailure();
    } catch {
      showPlacementFailure();
    } finally {
      placingRef.current = false;
      if (aliveRef.current) setPlacing(false);
    }
  };
  const placementTitle = !selectedModel || !h.vrm?.scene
    ? bt("배경에 놓을 3D 캐릭터를 먼저 선택해 주세요.", "Select a 3D character first.")
    : auditionActive
      ? bt("미리보기나 비교를 마친 뒤 배치해 주세요.", "Finish previewing or comparing before placing.")
      : bt(
        "선택한 캐릭터를 현재 페이지에 저장하고 3D 배경에서 위치를 조절해요.",
        "Save the selected character on this page and position them in the 3D background.",
      );
  const ensembleCount = h.castSetup?.state.enabled ? h.castSetup.state.actorCount : 0;
  const ensembleLabel = bt(`${ensembleCount}인 새 장면 만들기`, `Create a scene with ${ensembleCount} characters`);
  const dockLabel = ensembleCount ? ensembleLabel : bt("3D 배경에 배치", "Place in 3D background");
  const headerLabel = ensembleCount
    ? bt(`${ensembleCount}인 장면`, `Cast of ${ensembleCount}`)
    : bt("장면에 배치", "Place in scene");
  const compactLabel = ensembleCount ? bt(`${ensembleCount}인`, `×${ensembleCount}`) : bt("3D 배치", "Scene");
  const stageButton = (header: boolean) => canPlace ? (
    <button
      type="button"
      disabled={placementBlocked}
      aria-busy={placing}
      data-character-dock-action={header ? undefined : "place-bg3d"}
      data-character-stage-placement={header ? "header" : "dock"}
      data-app-tooltip-preferred-side={header ? "left" : undefined}
      aria-label={header ? undefined : dockLabel}
      title={ensembleCount && !placementBlocked ? ensembleLabel : placementTitle}
      aria-haspopup={destinations.length ? "dialog" : undefined}
      onClick={(event) => {
        if (hasStagePicker) openStagePicker(event.currentTarget);
        else void place();
      }}
      className={cn(compact && !header ? ICON_BUTTON : BUTTON, ACTIVE_BUTTON)}
    >
      <Box size={16} aria-hidden />
      <span>{header ? headerLabel : compact ? compactLabel : dockLabel}</span>
    </button>
  ) : null;

  const insertLabel = h.returningToStage
    ? bt("저장하고 장면으로 돌아가기", "Save and return to scene") : bt("캔버스에 추가", "Add to canvas");
  const insert = () => {
    if (exportBlocked || placingRef.current || exportRef.current) return;
    setNotice(null);
    h.handleInsert();
  };

  const transparentSwitch = (
    <button
      type="button"
      role="switch"
      aria-checked={transparent}
      disabled={capturing || exportBusy || auditionActive}
      title={
        transparent
          ? "투명 배경 · 캔버스와 PNG에 캐릭터만 남아요"
          : resolveJosa`배경색 ${insertBackgroundColor.toUpperCase()}(으)로 채워요`
      }
      onClick={() => h.setTransparentBackground(!transparent)}
      className={cn(BUTTON, transparent && ACTIVE_BUTTON)}
    >
      <span
        aria-hidden
        className={cn(
          "size-3.5 shrink-0 rounded-sm border border-line-strong/70",
          transparent &&
            "[background-image:linear-gradient(45deg,oklch(0.75_0.01_80/0.5)_25%,transparent_25%),linear-gradient(-45deg,oklch(0.75_0.01_80/0.5)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,oklch(0.75_0.01_80/0.5)_75%),linear-gradient(-45deg,transparent_75%,oklch(0.75_0.01_80/0.5)_75%)] [background-position:0_0,0_3px,3px_-3px,-3px_0] [background-size:6px_6px]",
        )}
        style={transparent ? undefined : { backgroundColor: insertBackgroundColor }}
      />
      투명 배경
    </button>
  );

  const backgroundColorField = transparent ? null : (
    <label className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-card px-2 text-xs font-semibold text-fg-2">
      배경색
      <input
        type="color"
        value={insertBackgroundColor}
        disabled={capturing || exportBusy || auditionActive}
        aria-label="삽입 배경색"
        className="size-8 cursor-pointer rounded-md border border-line bg-panel p-0.5 disabled:cursor-not-allowed disabled:opacity-45"
        onChange={(event) => h.setInsertBackgroundColor(event.currentTarget.value)}
      />
    </label>
  );

  const pngButton = (icon: boolean, primary = false): ReactNode => (
    <button
      type="button"
      disabled={exportBlocked}
      aria-label="PNG 저장"
      data-character-dock-action={primary ? "save-png" : undefined}
      title={transparent ? "투명 배경 PNG로 저장" : "배경색을 포함한 PNG로 저장"}
      onClick={savePng}
      className={icon
        ? primary ? PRIMARY_ICON_BUTTON : ICON_BUTTON
        : primary ? PRIMARY_BUTTON : BUTTON}
    >
      <ImageDown size={16} aria-hidden />
      {icon ? (primary ? <span>{t("studio.character.workspace.savePng", "저장")}</span> : null) : "PNG 저장"}
    </button>
  );

  const psdButton = (icon: boolean): ReactNode => (
    <button
      type="button"
      disabled={exportBlocked}
      aria-label="PSD 내보내기"
      title="밑색, 음영, 하이라이트, 선화를 레이어로 나눠 저장해요. 선화는 외곽선, 내부선, 3D 펜선으로 다시 나눠요"
      onClick={exportPsd}
      className={icon ? ICON_BUTTON : BUTTON}
    >
      <Layers size={16} aria-hidden />
      {icon ? null : "PSD 내보내기"}
    </button>
  );

  const exportSettings = (
    <div className="min-w-0 space-y-1">
    {onFramingChange ? <CharacterShaperFramingControls value={framing} onChange={onFramingChange} disabled={exportBlocked}
      readViewportRatio={() => { const viewport = readViewportPixels(); return viewport ? viewport.width / viewport.height : null; }} /> : null}
    <div role="group" aria-label="파일 내보내기 설정" className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pb-1.5 text-xs font-semibold text-fg-2">
      <CharacterOutputSizeControls framing={framing} onFramingChange={onFramingChange} exportEdge={exportEdge}
        onExportEdgeChange={setExportEdge} disabled={exportBlocked} compact={compact} readViewportPixels={readViewportPixels}
        linkedCutPixels={readEditableCutFrame(h.initialScene, h.initialDataUrl)?.pixels ?? null} />
      <button type="button" className={BUTTON} disabled={exportBlocked} onClick={() => runExport("sheet4")} title="현재 방향을 기준으로 90°씩 회전 · 동일 축척 · 방향별 768×1024 · 체커보드 배경">4방향 설정화</button>
      <button type="button" className={BUTTON} disabled={exportBlocked} onClick={() => runExport("sheet8")} title="현재 방향을 기준으로 45°씩 회전 · 동일 축척 · 방향별 768×1024 · 체커보드 배경">8방향 설정화</button>
      <label className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-card px-2.5 text-xs font-semibold text-fg-2">
        <input
          type="checkbox"
          aria-label="머리카락 그룹 분리 (선 · 음영 · 밑색)"
          data-testid="shaper-dock-psd-hair-split"
          checked={psdHairLayerSplit}
          disabled={exportBlocked}
          onChange={(event) => setPsdOptions({ ...psdOptions, createHairLayer: event.currentTarget.checked })}
          className={cn("size-4 accent-accent", STUDIO_FOCUS_RING)}
        />
        머리카락 그룹 분리 (선 · 음영 · 밑색)
      </label>
    </div>
    {characterOutputFrameVisible(framing) ? <p className="text-xs text-fg-3">{fileTarget
      ? "가이드는 파일에 포함되지 않아요."
      : "가이드는 파일에 포함되지 않아요. 캔버스에 추가는 현재 화면 전체를 사용해요."}</p> : null}
    </div>
  );

  const statusLine = h.insertPreparationMessage ?? progress ?? notice?.text ?? (placing
    ? bt("현재 캐릭터를 배경에 배치하고 있어요…", "Placing the character in the background…")
    : auditionActive && !binding.compareActive && !binding.previewEntryId?.startsWith(CHARACTER_GROOM_PREVIEW_PREFIX)
      ? `후보 미리보기 중 · 클릭해 확정하거나 Esc로 취소한 뒤 ${fileTarget ? "저장할" : "원고에 적용할"} 수 있어요.`
      : null);

  const showSheet = (compact || collapsedSettings) && sheetOpen;
  const fileStatus = projectFile ? <CharacterShaperProjectFileStatus control={projectFile} showBubble={!showSheet && statusLine === null} /> : null;
  const feedback = statusLine ? (
    <div className={cn(
      "flex min-h-11 items-center gap-2 border-line bg-panel/95 px-3 py-2",
      showSheet
        ? "max-h-[35%] shrink-0 overflow-y-auto overscroll-contain border-t"
        : "absolute inset-x-2 bottom-full z-30 mb-2 rounded-xl border shadow-lg",
      !showSheet && !exportBusy && "pointer-events-none",
    )}>
      {/* 출력 중 안내가 카메라 크기를 바꾸지 않도록 도크 위 또는 시트 안에 둔다. */}
      <p
        role="status"
        id={statusId}
        aria-live="polite"
        title={notice?.detail}
        className={cn(
          "min-w-0 flex-1 text-xs font-semibold leading-relaxed",
          notice?.tone === "bad" ? "[overflow-wrap:anywhere] [word-break:keep-all]" : "truncate",
          notice?.tone === "bad" ? "text-bad" : notice?.tone === "good" ? "text-good" : "text-fg-3",
        )}
      >
        {statusLine}
        {notice?.detail ? <span className="ml-1 font-normal text-fg-3">{notice.detail}</span> : null}
      </p>
      {exportBusy ? <button type="button" onClick={() => exportRef.current?.cancel()} className={BUTTON}>내보내기 취소</button> : null}
    </div>
  ) : null;

  return (
    <div
      data-character-shaper-dock={compact ? "compact" : "wide"}
      className={cn("relative flex min-w-0 shrink-0 flex-wrap items-center border-t border-line bg-panel px-2 py-2", compact ? "gap-1" : "gap-1.5")}
    >
      {compact ? null : collapsedSettings ? (
        <button ref={sheetTriggerRef} type="button" aria-haspopup="dialog" aria-expanded={sheetOpen} aria-controls={sheetId}
          aria-disabled={turnaroundBusy || undefined}
          data-character-output-settings="true" className={cn(BUTTON, sheetOpen && ACTIVE_BUTTON)}
          onClick={toggleOutputSettings}>
          <Layers size={16} aria-hidden />{t("studio.character.workspace.outputSettings", "출력 설정")}
        </button>
      ) : <div className="w-full">{exportSettings}</div>}
      <div role="group" aria-label="참고 도구" className="flex shrink-0 items-center gap-1">
        {DRAWER_BUTTONS.map((item) => {
          const Icon = item.icon;
          const open = drawer === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={open}
              data-character-dock-action={item.id}
              aria-label={item.label}
              title={item.label}
              disabled={capturing || exportBusy}
              onClick={() => onOpenDrawer(item.id)}
              className={cn(compact ? ICON_BUTTON : BUTTON, open && ACTIVE_BUTTON)}
            >
              <Icon size={16} aria-hidden />
              {compact ? <span>{item.id === "reference"
                ? t("studio.character.workspace.reference", "참고")
                : item.id === "photo" ? t("studio.character.workspace.photoPose", "사진")
                  : t("studio.character.workspace.webcam", "웹캠")}</span> : item.label}
            </button>
          );
        })}
      </div>

      <span aria-hidden className="mx-0.5 hidden h-6 w-px shrink-0 bg-line sm:block" />

      <button
        type="button"
        aria-pressed={paintActive}
        aria-keyshortcuts="B"
        data-character-dock-action="paint"
        aria-label="표면 드로잉"
        disabled={capturing || exportBusy || paintBlocked || (!paintActive && !modelReady)}
        title={paintBlocked ? paintDisabledReason : "모델 표면에 직접 그려요 (B)"}
        onClick={onTogglePaint}
        className={cn(compact ? ICON_BUTTON : BUTTON, paintActive && ACTIVE_BUTTON)}
      >
        <Paintbrush size={16} aria-hidden />
        {compact ? <span>{t("studio.character.workspace.draw", "그리기")}</span> : "표면 드로잉"}
      </button>

      <div className={cn("ml-auto flex min-w-0 items-center", compact ? "shrink-0 gap-1" : "flex-wrap gap-1.5")}>
        {compact ? null : (
          <>
            {transparentSwitch}
            {backgroundColorField}
          </>
        )}
        {fileTarget ? (compact ? pngButton(true, true) : null) : (
          <button
            type="button"
            disabled={exportBlocked}
            data-character-dock-action="insert"
            aria-busy={Boolean(h.insertPreparationMessage || h.isCapturing)}
            aria-label={insertLabel}
            aria-describedby={statusLine && !showSheet ? statusId : undefined}
            title={binding.compareActive ? bt("비교를 마친 뒤 원고에 적용할 수 있어요.", "Finish comparing before applying to the page.")
              : auditionActive ? bt("미리보기를 확정하거나 취소한 뒤 저장해 주세요.", "Apply or cancel the preview before saving.")
                : h.returningToStage ? insertLabel : "지금 화면 그대로 현재 페이지에 넣어요"}
            onClick={insert}
            className={compact ? PRIMARY_ICON_BUTTON : PRIMARY_BUTTON}
          >
            <FileImage size={16} aria-hidden />
            {compact ? <span>{h.returningToStage ? bt("저장", "Save")
              : t("studio.character.workspace.insert", "추가")}</span> : insertLabel}
          </button>
        )}
        {stageButton(false)}
        {stageActionRoot && canPlace ? createPortal(stageButton(true), stageActionRoot) : null}
        {hasStagePicker ? (
          <dialog
            ref={stagePicker}
            onClose={event => { if (!event.currentTarget.open) releasePicker(); }}
            aria-labelledby={stageTitle}
            onKeyDown={event => event.stopPropagation()}
            className="m-auto max-h-[min(80dvh,32rem)] w-[min(23rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line bg-panel p-5 text-fg shadow-xl backdrop:bg-scrim/55 [word-break:keep-all]"
          >
            <h2 id={stageTitle} className="text-base font-bold">{bt("캐릭터를 놓을 장면", "Choose a scene")}</h2>
            <p className="mb-4 mt-1 text-sm leading-relaxed text-fg-2">{bt(
              "캐릭터를 원고에 저장한 뒤 선택한 배경을 엽니다. 배치와 카메라는 원고에 적용할 때 저장돼요.",
              "We’ll save the character to this page and open the scene. Apply the scene to save placement and camera.",
            )}</p>
            <div className="grid gap-2">
              <button type="button" className={cn(BUTTON, ACTIVE_BUTTON)} disabled={placementBlocked}
                onClick={() => { void place(); }}>{bt("새 3D 장면", "New 3D scene")}</button>
              {destinations.map(({ id, label }) => (
                <button key={id} type="button" className={cn(BUTTON, "w-full min-w-0 justify-start")} disabled={placementBlocked}
                  title={label} onClick={() => { void place(id); }}>
                  <Layers aria-hidden size={16} /><span className="min-w-0 truncate">{label}</span>
                </button>
              ))}
              <button type="button" className={BUTTON} onClick={() => stagePicker.current?.close()}>{bt("취소", "Cancel")}</button>
            </div>
          </dialog>
        ) : null}
        {compact ? (
          <button
            ref={sheetTriggerRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            aria-controls={sheetId}
            aria-disabled={turnaroundBusy || undefined}
            data-character-dock-action="export"
            aria-label="내보내기 더 보기"
            title="내보내기 더 보기"
            onClick={toggleOutputSettings}
            className={cn(ICON_BUTTON, sheetOpen && ACTIVE_BUTTON)}
          >
            <Ellipsis size={16} aria-hidden />
            <span>{t("studio.character.workspace.export", "출력")}</span>
          </button>
        ) : (
          fileTarget ? (
            <>
              {psdButton(false)}
              {pngButton(false, true)}
            </>
          ) : (
            <>
              {pngButton(false)}
              {psdButton(false)}
            </>
          )
        )}
      </div>

      {!showSheet && fileStatus}
      {!showSheet && feedback}

      {showSheet ? (
        <CharacterEditorSheet
          kind="output"
          id={sheetId}
          triggerRef={sheetTriggerRef}
          label={t("studio.character.workspace.outputSettings", "출력 설정")}
          onDismiss={() => setSheetOpen(false)}
          feedback={feedback}
        >
          {exportSettings}
          <div className="flex flex-wrap items-center gap-1.5">
            {transparentSwitch}
            {backgroundColorField}
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={exportBlocked}
              onClick={savePng}
              className={BUTTON}
            >
              <ImageDown size={16} aria-hidden />
              PNG 저장
            </button>
            <button
              type="button"
              disabled={exportBlocked}
              onClick={exportPsd}
              className={BUTTON}
            >
              <Layers size={16} aria-hidden />
              PSD 내보내기
            </button>
          </div>
          {fileStatus}
          {projectFile ? <CharacterShaperProjectFileActions control={projectFile} /> : null}
        </CharacterEditorSheet>
      ) : null}
    </div>
  );
}
