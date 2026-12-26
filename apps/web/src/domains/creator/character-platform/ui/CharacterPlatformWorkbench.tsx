import {
  Cpu,
  Download,
  Gauge,
  Layers,
  PenLine,
  Redo2,
  Save,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
  PersonStanding,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { createCharacterExportPreflight, formatCharacterBytes } from "../export/character-export-preflight";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { creatorSub2StatusText } from "../../status-i18n/studio-sub-extended-status-i18n";
import {
  CHARACTER_GROOM_PREVIEW_PREFIX,
  CHARACTER_SHAPER_TABLET_QUERY,
  CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY,
  CHARACTER_SHAPER_TOUCH_PORTRAIT_QUERY,
  isCharacterShaperTypingTarget,
  pushCharacterShaperKeyLayer,
} from "../sculpt-workspace/character-sculpt-ui-model";
import { resolveCharacterInkToolShortcut, resolveViewportKeycapStatusGuide } from "../sculpt-workspace/character-viewport-input-guide";
import { executeCharacterAuthoringTaskInBrowser } from "../runtime/character-authoring-worker-client";
import { LegacyCharacterAppearanceImport } from "./LegacyCharacterAppearanceImport";
import { CharacterGroomPanel } from "./CharacterGroomPanel";
import { CharacterPoseV3Panel } from "../pose-document/CharacterPosePanel";
import { CharacterCanonicalPartsPanel } from "./CharacterCanonicalPartsPanel";
import { CharacterPresetListSection, CharacterPresetSaveSection } from "./CharacterPresetLibraryPanel";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";
import { CharacterSurfaceInkToolPanel, CharacterSurfaceInkToolSwitch } from "./CharacterSurfaceInkToolPanel";
import { CharacterSurfaceInkLayerList } from "./CharacterSurfaceInkLayerList";
import { characterOutputSizeIssue, characterOutputUsesWholeViewport, planCharacterOutputCapture } from "../sculpt-workspace/character-output-size";
import { boundCharacterSemanticCaptureSize } from "../sculpt-workspace/character-sculpt-semantic-psd";
import { useCharacterOutputSizeIssueText } from "../sculpt-workspace/use-character-output-size-issue";
import { roundExportSize } from "../../vrm/studio-vrm-poser-helpers";
import { CharacterOutlineControls } from "./CharacterOutlineControls";
import { useCharacterShaperOutputSettings, useCharacterShaperSessionSettings } from "../sculpt-workspace/character-sculpt-session-settings";
import { CharacterShaperCameraStyleSelect, CharacterShaperGazeSelect } from "../sculpt-workspace/CharacterSculptCameraControls";

import type { CharacterShaperBinding } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterPoseRegion } from "../pose/character-pose";
import type { ChangeEvent, ReactNode, RefObject } from "react";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import {
  VRM_CHARACTER_SUB_ROUTES,
  VRM_LICENSE_PRESETS,
  resolveCreatorPostActionBridgeRoutes,
  summarizeVrmUsageMatrix,
  type VrmUsageConditionMatrix,
} from "@/shared/navigation/webtoon-platform-router-ux-model";

type WorkbenchTab = "quality" | "presets" | "groom" | "pose" | "ink" | "render" | "runtime";
type ImportTarget = "manifest" | "presets" | "ink" | "document-v3";

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);
const PRIMARY_BUTTON = cn(
  BUTTON,
  "border-accent/60 bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent",
);
const ICON_BUTTON = cn(
  "grid size-11 place-items-center rounded-xl border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
  STUDIO_FOCUS_RING,
);

const TABS: readonly { readonly id: WorkbenchTab; readonly label: string; readonly icon: typeof ShieldCheck }[] = [
  { id: "quality", label: "품질", icon: ShieldCheck },
  { id: "presets", label: "프리셋", icon: Save },
  { id: "groom", label: "헤어 저작", icon: Layers },
  { id: "pose", label: "포즈", icon: PersonStanding },
  { id: "ink", label: "3D 펜선", icon: PenLine },
  { id: "render", label: "렌더", icon: Layers },
  { id: "runtime", label: "웹 코어", icon: Cpu },
];

const POSE_REGIONS: readonly { readonly id: CharacterPoseRegion; readonly label: string }[] = [
  { id: "head", label: "머리" },
  { id: "torso", label: "몸통" },
  { id: "left-arm", label: "왼팔" },
  { id: "right-arm", label: "오른팔" },
  { id: "left-leg", label: "왼다리" },
  { id: "right-leg", label: "오른다리" },
  { id: "left-hand", label: "왼손" },
  { id: "right-hand", label: "오른손" },
];

function Section({ title, description, children }: {
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card/70 p-3">
      <h3 className="text-sm font-bold text-fg">{title}</h3>
      {description ? <p className="mt-1 text-xs leading-relaxed text-fg-3">{description}</p> : null}
      <div className="mt-3 space-y-2">{children}</div>
    </section>
  );
}

function downloadText(text: string, fileName: string): boolean {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false;
  const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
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

async function readTextFile(file: File, maximumBytes: number): Promise<string> {
  if (file.size > maximumBytes) throw new Error(`파일은 ${Math.round(maximumBytes / 1024)} KiB 이하여야 해요.`);
  return file.text();
}

function featureTone(status: "supported" | "partial" | "unsupported" | "unknown"): string {
  if (status === "supported") return "border-good/40 bg-good/10 text-good";
  if (status === "partial") return "border-warn/45 bg-warn/10 text-warn";
  if (status === "unsupported") return "border-bad/45 bg-bad/10 text-bad";
  return "border-line bg-raised text-fg-3";
}

function passTone(status: "available" | "conditional" | "unavailable"): string {
  if (status === "available") return "text-good";
  if (status === "conditional") return "text-warn";
  return "text-bad";
}

const PASS_AVAILABILITY_LABEL: Readonly<Record<"available" | "conditional" | "unavailable", string>> = {
  available: "사용 가능",
  conditional: "조건부 가능",
  unavailable: "현재 비활성",
};

const KERNEL_STATUS_LABEL: Readonly<Record<"ready" | "degraded" | "unavailable", string>> = {
  ready: "준비됨",
  degraded: "일부 제한",
  unavailable: "미지원",
};

function kernelTone(status: "ready" | "degraded" | "unavailable"): string {
  if (status === "ready") return "border-good/40 bg-good/10 text-good";
  if (status === "degraded") return "border-warn/45 bg-warn/10 text-warn";
  return "border-bad/45 bg-bad/10 text-bad";
}

export function CharacterPlatformWorkbench(props: {
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  readonly controller?: ReturnType<typeof useCharacterPlatformWorkbench>;
}) {
  return props.controller ? <CharacterPlatformWorkbenchView {...props} workbench={props.controller} /> : <OwnedCharacterPlatformWorkbench {...props} />;
}

function OwnedCharacterPlatformWorkbench(props: { readonly h: StudioVrmPoserHost; readonly binding: CharacterShaperBinding }) {
  const workbench = useCharacterPlatformWorkbench(props.h, props.binding);
  return <CharacterPlatformWorkbenchView {...props} workbench={workbench} />;
}

function CharacterPlatformWorkbenchView({ h, binding, workbench }: {
  readonly workbench: ReturnType<typeof useCharacterPlatformWorkbench>;
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
}) {
  const t = useT();
  const bt = useBilingual("CharacterPlatformWorkbench");
  const cancelledInputKey = useRef(false);
  const tabIds = useId();
  const [fileError, setFileError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<WorkbenchTab>("quality");
  const [importTarget, setImportTarget] = useState<ImportTarget>("manifest");
  // G12: 프리셋 적용 팝오버가 열려 있으면 Esc 가 워크벤치보다 팝오버를 먼저 닫는다.
  const presetEscapeRef = useRef<(() => boolean) | null>(null);
  const registerPresetEscape = useCallback((handler: (() => boolean) | null) => { presetEscapeRef.current = handler; }, []);
  const [runtimeTestStatus, setRuntimeTestStatus] = useState<"idle" | "running" | "passed" | "failed">("idle");
  const [runtimeTestMessage, setRuntimeTestMessage] = useState<string | null>(null);
  const { psdOptions, setPsdOptions, exportEdge, framing } = useCharacterShaperOutputSettings();
  const settings = useCharacterShaperSessionSettings();
  const { createHairLayer } = psdOptions;
  const [vrmLicensePresetId, setVrmLicensePresetId] = useState<VrmUsageConditionMatrix["presetId"]>("webtoon-serial-ready");
  const activeVrmLicense = VRM_LICENSE_PRESETS.find((item) => item.presetId === vrmLicensePresetId) ?? VRM_LICENSE_PRESETS[0]!;
  const vrmLicenseBadges = summarizeVrmUsageMatrix(activeVrmLicense);
  const activeSubRoute = VRM_CHARACTER_SUB_ROUTES.find((route) => route.workbenchTab === tab) ?? VRM_CHARACTER_SUB_ROUTES[0]!;
  const onwardBridges = resolveCreatorPostActionBridgeRoutes(tab === "presets" ? "preset" : tab === "groom" ? "groom" : tab === "pose" ? "pose" : tab === "ink" ? "ink" : "render");
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
  const [launcherRoot, setLauncherRoot] = useState<HTMLElement | null>(null);
  const compact = !useMediaQuery(CHARACTER_SHAPER_TABLET_QUERY);
  const touchLandscape = useMediaQuery(CHARACTER_SHAPER_TOUCH_LANDSCAPE_QUERY);
  const touchPortrait = useMediaQuery(CHARACTER_SHAPER_TOUCH_PORTRAIT_QUERY);
  // 셰이퍼 요약 바와 같은 기준: 좁거나 터치 화면이면 시트 머리글, 아니면 요약 바에 실행 버튼 자리가 있다.
  const shellCompact = compact || touchLandscape || touchPortrait;
  const runtimeTestAbortRef = useRef<AbortController | null>(null);
  const persistenceLabels = {
    loading: t("studio.character.persistence.loading", "복원 중"),
    ready: t("studio.character.persistence.ready", "저장 대기"),
    saving: t("studio.character.persistence.saving", "저장 중"),
    saved: t("studio.character.persistence.saved", "저장 완료"),
    error: t("studio.character.persistence.error", "저장하지 못했어요. 작업 내용은 이 화면에 남아 있으니 다시 저장해 주세요."),
  };
  const drawing = open && workbench.surfaceInk.active;
  const groomPreviewPrefix = `${CHARACTER_GROOM_PREVIEW_PREFIX}${tabIds}/`;
  const groomPreview = open && tab === "groom"
    && workbench.authoring.snapshot.previewCommandId?.startsWith(groomPreviewPrefix) === true;
  const compactGroomPreview = shellCompact && groomPreview;
  const viewportOverlay = drawing || groomPreview;
  const shaperContextStatusGuide = resolveViewportKeycapStatusGuide({
    tab,
    drawingActive: drawing,
    cameraStyle: settings?.cameraStyle,
    primaryMouseOrbit: settings?.primaryMouseOrbit,
    inkTool: workbench.surfaceInk.tool,
  });
  const ownerDialogRef = h.dialogRef as RefObject<HTMLElement | null> | undefined;

  useEffect(() => {
    // Escape the app's stacking context while remaining inside the poser's focus boundary.
    const root = ownerDialogRef?.current ?? document.body;
    setPortalRoot(root);
    // 셸이 마련한 자리(요약 바 또는 모바일 시트 머리글)를 쓰고, 셸이 없는 호스트만 떠 있는 버튼을 쓴다.
    setLauncherRoot(root.querySelector<HTMLElement>("[data-character-quality-launcher]"));
  }, [shellCompact, ownerDialogRef]);

  const captureCanvas = h.captureRef?.current?.gl?.domElement as HTMLCanvasElement | undefined;
  const captureRect = captureCanvas?.getBoundingClientRect();
  const displaySize = !captureCanvas ? { width: 2048, height: 2048 } : characterOutputUsesWholeViewport(framing) ? roundExportSize(captureCanvas)
    : { width: captureRect?.width || captureCanvas.width, height: captureRect?.height || captureCanvas.height };
  const capturePlan = planCharacterOutputCapture({
    display: { width: Math.max(1, displaySize.width), height: Math.max(1, displaySize.height) }, framing, edge: exportEdge,
  });
  const psdSizeIssue = characterOutputSizeIssue(framing, "psd");
  const describeSizeIssue = useCharacterOutputSizeIssueText();
  const psdSizeBlocked = psdSizeIssue !== null;
  const exportSize = capturePlan.exact ? capturePlan.size : boundCharacterSemanticCaptureSize(capturePlan.size.width, capturePlan.size.height);
  const psdPreflight = useMemo(() => psdSizeBlocked ? null : createCharacterExportPreflight({
    format: "psd",
    width: exportSize.width,
    height: exportSize.height,
    transparent: Boolean(h.transparentBackground),
    profile: binding.profile,
    compatibility: workbench.compatibility,
    hasSurfacePaint: Boolean(h.texturePaintSnapshot?.history.undoCount || h.texturePaintSnapshot?.targets.length),
    canonical: workbench.canonicalManifest !== null,
    createHairLayer,
  }), [binding.profile, createHairLayer, exportSize.height, exportSize.width, psdSizeBlocked, h.texturePaintSnapshot, h.transparentBackground, workbench.canonicalManifest, workbench.compatibility]);

  const close = () => {
    runtimeTestAbortRef.current?.abort();
    runtimeTestAbortRef.current = null;
    setRuntimeTestStatus("idle");
    workbench.surfaceInk.setActive(false);
    workbench.authoring.cancelPreview();
    setOpen(false);
    window.setTimeout(() => triggerRef.current?.focus({ preventScroll: true }), 0);
  };

  useEffect(() => () => {
    runtimeTestAbortRef.current?.abort();
    runtimeTestAbortRef.current = null;
  }, [workbench.modelId]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
  }, [open, viewportOverlay]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): boolean => {
      if (event.defaultPrevented || event.isComposing) return false;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (presetEscapeRef.current?.()) return true;
        if (drawing) workbench.surfaceInk.setActive(false);
        else if (groomPreview) workbench.authoring.cancelPreview();
        else close();
        return true;
      } else if (event.key === "Tab" && !viewportOverlay) {
        const panel = panelRef.current;
        if (!panel) return false;
        const controls = Array.from(panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        const active = document.activeElement;
        if (!first || !last) {
          event.preventDefault();
          panel.focus();
        } else if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || active === panel || !panel.contains(active))) {
          event.preventDefault();
          first.focus();
        }
        return true;
      } else if ((drawing || tab === "ink") && (event.metaKey || event.ctrlKey) && !event.altKey && !isCharacterShaperTypingTarget(event.target)) {
        const key = event.key.toLowerCase();
        if (key !== "z" && key !== "y") return false;
        event.preventDefault();
        event.stopImmediatePropagation();
        // 획 취소에 쓴 키를 길게 눌러도 전에 그린 획까지 사라지지 않게 한다.
        if (event.repeat && cancelledInputKey.current) return true;
        cancelledInputKey.current = workbench.surfaceInk.inProgress;
        if (key === "y" || event.shiftKey) workbench.surfaceInk.redo();
        else workbench.surfaceInk.undo();
        return true;
      } else if ((tab === "groom" || tab === "pose" || tab === "runtime") && (event.metaKey || event.ctrlKey) && !event.altKey && !isCharacterShaperTypingTarget(event.target)) {
        const key = event.key.toLowerCase();
        if (key !== "z" && key !== "y") return false;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (key === "y" || event.shiftKey) workbench.authoring.redo();
        else workbench.authoring.undo();
        return true;
      } else if (drawing && !isCharacterShaperTypingTarget(event.target)) {
        // 그리는 중에만 B 펜 · E 지우개. 입력란(글자 · 색 · 범위)에 포커스가 있으면 쓰지 않는다.
        const inkTool = resolveCharacterInkToolShortcut(event);
        if (!inkTool) return false;
        event.preventDefault();
        event.stopImmediatePropagation();
        workbench.surfaceInk.setTool(inkTool);
        return true;
      }
      return false;
    };
    return pushCharacterShaperKeyLayer(onKeyDown, window);
  });

  const requestImport = (target: ImportTarget) => {
    setImportTarget(target);
    fileInputRef.current?.click();
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setFileError(null);
    void (async () => {
      try {
        const maximum = importTarget === "manifest"
          ? 512 * 1024
          : importTarget === "document-v3"
            ? 8 * 1024 * 1024
            : 4 * 1024 * 1024;
        const text = await readTextFile(file, maximum);
        if (importTarget === "manifest") await workbench.importCanonicalManifest(text);
        else if (importTarget === "presets") await workbench.importPresets(text);
        else if (importTarget === "document-v3") await workbench.authoring.importJson(text);
        else workbench.surfaceInk.importJson(text);
      } catch (error) {
        setFileError(error instanceof Error ? error.message : t("studio.character.workspace.fileError", "파일을 읽지 못했어요. 다시 선택해 주세요."));
      }
    })();
  };

  const runRuntimeSelfTest = async () => {
    if (runtimeTestAbortRef.current) return;
    const controller = new AbortController();
    runtimeTestAbortRef.current = controller;
    setRuntimeTestStatus("running");
    setRuntimeTestMessage("브라우저 Worker에서 실제 3D 리본 메시를 생성하는 중이에요.");
    try {
      const result = await executeCharacterAuthoringTaskInBrowser({
        kind: "build-geometry-stroke",
        stroke: {
          strokeId: "stroke:runtime-self-test",
          name: "Runtime self-test",
          visible: true,
          locked: false,
          status: "valid",
          style: {
            color: "#111111",
            baseWidth: 0.02,
            opacity: 1,
            taperStart: 0,
            taperEnd: 0.5,
            pressureWidth: 0.5,
            profile: "ribbon",
            fill: true,
            lineOnly: false,
          },
          points: [
            { anchor: { kind: "free", position: [0, 0, 0] }, pressure: 0.5, width: 1, twist: 0 },
            { anchor: { kind: "free", position: [0.25, 0.2, 0.05] }, pressure: 0.8, width: 0.65, twist: 0.15 },
            { anchor: { kind: "free", position: [0.5, 0.1, 0.1] }, pressure: 0.25, width: 0.2, twist: 0.3 },
          ],
        },
      }, { signal: controller.signal, latestKey: `${workbench.modelId}:runtime-self-test` });
      if (runtimeTestAbortRef.current !== controller || controller.signal.aborted) return;
      if (result.kind !== "mesh") throw new Error("Worker가 메시 결과를 반환하지 않았어요.");
      setRuntimeTestStatus("passed");
      setRuntimeTestMessage(
        `브라우저 3D 코어 정상 · 정점 ${result.vertexCount}개 · 삼각형 ${result.triangleCount}개 · ${formatCharacterBytes(result.byteLength)}`,
      );
    } catch (error) {
      if (runtimeTestAbortRef.current !== controller || controller.signal.aborted) return;
      setRuntimeTestStatus("failed");
      setRuntimeTestMessage(
        error instanceof Error ? error.message : creatorSub2StatusText("studio.creatorSub2.status.character.workbench.runtimeTestFailed", "브라우저 3D 코어 검증에 실패했어요."),
      );
    } finally {
      if (runtimeTestAbortRef.current === controller) runtimeTestAbortRef.current = null;
    }
  };

  const qualityPanel = (
    <div className="space-y-3">
      <Section title={`${workbench.compatibility.label} · ${workbench.modelId}`} description={workbench.compatibility.summary}>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-good/10 p-2"><strong className="block text-base text-good">{workbench.compatibility.supportedCount}</strong><span className="text-xs text-fg-3">지원</span></div>
          <div className="rounded-xl bg-warn/10 p-2"><strong className="block text-base text-warn">{workbench.compatibility.partialCount}</strong><span className="text-xs text-fg-3">일부</span></div>
          <div className="rounded-xl bg-bad/10 p-2"><strong className="block text-base text-bad">{workbench.compatibility.unsupportedCount}</strong><span className="text-xs text-fg-3">미지원</span></div>
        </div>
        <ul className="space-y-1.5">
          {workbench.compatibility.features.map((feature) => (
            <li key={feature.id} className="rounded-xl border border-line bg-panel/70 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">{feature.label}</span>
                <span className={cn("rounded-full border px-1.5 py-0.5 text-xs font-bold", featureTone(feature.status))}>{feature.status}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-fg-3">{feature.reason}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Canonical Character" description="검증된 토폴로지, 리그, 시맨틱 파츠, 렌더 패스 계약을 현재 모델에 연결해요.">
        {workbench.canonicalManifest ? (
          <div className="rounded-xl border border-good/40 bg-good/10 p-2.5 text-xs text-good">
            <strong>{workbench.canonicalManifest.identity.topologyFamily}</strong>
            <span className="ml-2">v{workbench.canonicalManifest.identity.version}</span>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-line p-2.5 text-xs text-fg-3">현재 모델은 검증 가능한 호환 모드로 동작해요.</p>
        )}
        {workbench.canonicalError ? <p role="alert" className="text-xs text-bad">{workbench.canonicalError}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} onClick={() => requestImport("manifest")}><Upload size={14} aria-hidden />매니페스트 연결</button>
          <button type="button" className={BUTTON} disabled={!workbench.canonicalManifest} onClick={() => {
            const json = workbench.exportCanonicalManifest();
            if (json) downloadText(json, `${workbench.modelId}-character-manifest.json`);
          }}><Download size={14} aria-hidden />내보내기</button>
          <button type="button" className={BUTTON} disabled={!workbench.canonicalManifest} onClick={workbench.removeCanonicalManifest}><Trash2 size={14} aria-hidden />연결 해제</button>
        </div>
        {workbench.canonicalManifest ? (
          <div className="mt-3 border-t border-line pt-3">
            <CharacterCanonicalPartsPanel workbench={workbench.canonicalParts} />
          </div>
        ) : null}
      </Section>
    </div>
  );

  const presetsPanel = (
    <div className="space-y-3">
      <CharacterPresetSaveSection workbench={workbench} binding={binding} />
      <LegacyCharacterAppearanceImport catalog={binding.catalog} importPresets={workbench.importPresets} download={downloadText} buttonClass={BUTTON} />
      <CharacterPresetListSection workbench={workbench} registerEscape={registerPresetEscape} onImport={() => requestImport("presets")}
        onExport={() => downloadText(workbench.exportPresets(), "toonstudio-character-presets.json")} />
    </div>
  );

  const posePanel = (
    <div className="space-y-3">
      <Section title={t("studio.character.pose.selection", "포즈 적용 부위")} description={t("studio.character.pose.selectionHelp", "선택한 본만 수정하고, 발 고정과 관절 제한을 실제 리그에 적용해요.")}>
        <div role="group" aria-label="포즈 적용 부위" className="grid grid-cols-2 gap-2">
          {POSE_REGIONS.map((region) => {
            const checked = workbench.selectedPoseRegions.includes(region.id);
            return <button key={region.id} type="button" role="switch" aria-checked={checked} onClick={() => workbench.setSelectedPoseRegions(checked ? workbench.selectedPoseRegions.filter((item) => item !== region.id) : [...workbench.selectedPoseRegions, region.id])} className={cn(BUTTON, "justify-between", checked && "border-accent/50 bg-accent-soft text-accent")}><span>{region.label}</span><span aria-hidden>{checked ? "✓" : "—"}</span></button>;
          })}
        </div>
      </Section>
      <CharacterPoseV3Panel runtime={workbench.poseRuntime} />
    </div>
  );

  const inkPanel = (
    <div className="space-y-3">
      <Section title={`3D 펜선 · ${workbench.surfaceInk.strokeCount}획`} description="UV 픽셀이 아니라 배리센트릭 표면점과 스킨 웨이트를 가진 실제 리본 메시를 생성해요.">
        <button type="button" role="switch" aria-checked={workbench.surfaceInk.active} onClick={() => workbench.surfaceInk.setActive(!workbench.surfaceInk.active)} className={cn(PRIMARY_BUTTON, workbench.surfaceInk.active && "bg-good text-on-accent hover:bg-good")}><PenLine size={14} aria-hidden />{workbench.surfaceInk.active ? "그리기 종료" : "뷰포트에 그리기"}</button>
        <CharacterSurfaceInkToolPanel ink={workbench.surfaceInk} />
        <CharacterSurfaceInkLayerList ink={workbench.surfaceInk} />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={BUTTON} disabled={!workbench.surfaceInk.canUndo} onClick={workbench.surfaceInk.undo}>실행 취소</button>
          <button type="button" className={BUTTON} disabled={!workbench.surfaceInk.canRedo} onClick={workbench.surfaceInk.redo}>다시 실행</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} onClick={() => requestImport("ink")}><Upload size={14} aria-hidden />불러오기</button>
          <button type="button" className={BUTTON} disabled={workbench.surfaceInk.strokeCount === 0} onClick={() => downloadText(workbench.surfaceInk.exportJson(), `${workbench.modelId}-surface-ink.json`)}><Download size={14} aria-hidden />백업</button>
        </div>
        {workbench.surfaceInk.notice ? <p role="status" className="text-xs leading-relaxed text-accent">{workbench.surfaceInk.notice}</p> : null}
      </Section>
      <Section title="동작 방식">
        <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{t("studio.character.ink.howItWorks", "선은 닿은 삼각형과 그 안의 배리센트릭 좌표를 저장하고, 그릴 때 그 삼각형의 스킨 웨이트를 보간해서 포즈를 바꾸면 GPU 스키닝으로 함께 움직여요. 표면 구조가 달라진 획은 지우지 않고 다시 맞춰야 하는 상태로 보관해요. 펜의 필압은 그대로 쓰고, 「마우스 필압 흉내」를 켜 두면 마우스 · 터치는 그은 속도로 필압을 흉내 내요. 지우개와 좌우 대칭 획은 손을 뗄 때 한 번에 저장돼서 실행 취소 한 번으로 되돌릴 수 있어요.")}</p>
      </Section>
    </div>
  );

  const renderPanel = (
    <div className="space-y-3 [word-break:keep-all]">
      <Section title={workbench.renderGraph.mode === "canonical" ? "표준 3D 화면 구성" : "호환 3D 화면 구성"} description={`지금 화면에서 ${workbench.renderGraph.enabled.length}가지 표현 단계가 켜져 있어요.`}>
        <ul className="space-y-1.5">
          {workbench.renderGraph.passes.map((pass) => (
            <li key={pass.id} className="rounded-xl border border-line bg-panel/70 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-fg">{pass.label}</span><span className={cn("text-xs font-bold", passTone(pass.availability))}>{PASS_AVAILABILITY_LABEL[pass.availability]}</span></div>
              {pass.reason ? <p className="mt-1 text-xs leading-relaxed text-fg-3">{pass.reason}</p> : null}
            </li>
          ))}
        </ul>
      </Section>
      <CharacterOutlineControls h={h} authoring={workbench.authoring} />
      {psdPreflight ? <Section title="PSD 출력 Preflight" description={`${psdPreflight.width}×${psdPreflight.height} · ${psdPreflight.strategy === "tile-worker" ? "타일 Worker" : "직접 처리"}`}>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-good/10 p-2"><strong className="block text-good">{psdPreflight.plannedCount}</strong><span className="text-xs text-fg-3">생성</span></div>
          <div className="rounded-xl bg-warn/10 p-2"><strong className="block text-warn">{psdPreflight.conditionalCount}</strong><span className="text-xs text-fg-3">조건부</span></div>
          <div className="rounded-xl bg-bad/10 p-2"><strong className="block text-bad">{psdPreflight.skippedCount}</strong><span className="text-xs text-fg-3">생략</span></div>
        </div>
        <div data-testid="shaper-psd-preflight-options" className="space-y-1.5 rounded-xl border border-line bg-panel/60 p-2 text-xs text-fg-2">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-4 accent-accent" checked={createHairLayer} onChange={(event) => setPsdOptions({ ...psdOptions, createHairLayer: event.currentTarget.checked })} />
            <span>머리카락 그룹 분리 ({psdPreflight.hairGroupLayers.map((layer) => layer.psdLayerName).join(" / ") || "비활성"})</span>
          </label>
        </div>
        <p className="text-xs text-fg-3">예상 작업 메모리 {formatCharacterBytes(psdPreflight.estimatedResidentBytes)}</p>
        {psdPreflight.warnings.map((warning) => <p key={warning.code} className="rounded-lg border border-warn/35 bg-warn/10 p-2 text-xs text-warn">{warning.message}</p>)}
        <p className="text-xs leading-relaxed text-fg-3">실제 PNG·PSD 파일 생성은 아래 기존 내보내기 버튼에서 동일한 카메라·문서 상태를 사용해요.</p>
      </Section> : psdSizeIssue ? <Section title="PSD 출력 Preflight">
        <p role="status" className="text-xs text-fg">{describeSizeIssue(psdSizeIssue)}</p>
      </Section> : null}
    </div>
  );

  const runtimePanel = (
    <div className="space-y-3 [word-break:keep-all]">
      <Section title="브라우저 3D 실행 상태" description="별도 프로그램 설치 없이 웹 브라우저 안에서 캐릭터 편집·저장·렌더를 모두 처리해요.">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-good/10 p-2"><strong className="block text-good">웹 실행</strong><span className="text-xs text-fg-3">기본 환경</span></div>
          <div className="rounded-xl bg-good/10 p-2"><strong className="block text-good">설치 불필요</strong><span className="text-xs text-fg-3">바로 사용</span></div>
          <div className={cn("rounded-xl p-2", workbench.webRuntime.offlineCapable ? "bg-good/10" : "bg-warn/10")}><strong className={cn("block", workbench.webRuntime.offlineCapable ? "text-good" : "text-warn")}>{workbench.webRuntime.offlineCapable ? "지원" : "일부 제한"}</strong><span className="text-xs text-fg-3">오프라인</span></div>
        </div>
        <ul className="space-y-1.5">
          {workbench.webRuntime.kernels.map((kernel) => (
            <li key={kernel.id} className="rounded-xl border border-line bg-panel/70 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0"><p className="truncate text-xs font-semibold text-fg">{kernel.label}</p><p className="truncate text-xs text-fg-3">{kernel.providerId} · {kernel.execution}</p></div>
                <span className={cn("rounded-full border px-1.5 py-0.5 text-xs font-bold", kernelTone(kernel.status))}>{KERNEL_STATUS_LABEL[kernel.status]}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-fg-3">{kernel.reasons.join(" ")}</p>
            </li>
          ))}
        </ul>
        {workbench.webRuntime.warnings.slice(0, 3).map((warning) => <p key={warning} className="rounded-lg border border-warn/35 bg-warn/10 p-2 text-xs text-warn">{warning}</p>)}
      </Section>
      <Section title={`캐릭터 문서 v3 · 수정 ${workbench.documentV3.revision}회`} description={`${workbench.documentV3.topology.family} · ${workbench.documentV3.topology.revision}`}>
        {workbench.hostRuntime.unsupported.length > 0 ? <p role="status" className="text-xs text-warn">
          {workbench.hostRuntime.unsupported.join(" · ")} · {t("studio.character.authoring.preservedUnsupported", "원본은 저장하지만 현재 호환 모델 화면에는 표시할 수 없어요.")}
        </p> : null}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs">
          <dt className="font-semibold text-fg-2">체형·얼굴 변형</dt><dd className="text-fg-3">{workbench.documentV3.deformation.layers.length}개</dd>
          <dt className="font-semibold text-fg-2">머리카락 가닥</dt><dd className="text-fg-3">{workbench.documentV3.groom.groups.reduce((sum, group) => sum + group.guides.length, 0)}가닥</dd>
          <dt className="font-semibold text-fg-2">표면 펜선</dt><dd className="text-fg-3">{workbench.documentV3.surfaceInk.layers.reduce((sum, layer) => sum + layer.strokes.length, 0)}획</dd>
          <dt className="font-semibold text-fg-2">입체 펜선</dt><dd className="text-fg-3">{workbench.documentV3.geometryStrokes.strokes.length}획</dd>
          <dt className="font-semibold text-fg-2">연결 레이어</dt><dd className="text-fg-3">{workbench.documentV3.linkedLayers.length}개</dd>
          <dt className="font-semibold text-fg-2">저장 상태</dt><dd className={workbench.authoring.persistenceStatus === "error" ? "text-bad" : "text-fg-3"}>{persistenceLabels[workbench.authoring.persistenceStatus]}</dd>
        </dl>
        {workbench.authoring.persistenceError ? <div className="space-y-2">
          <p role={workbench.authoring.hydrated ? "status" : "alert"} className={cn("text-[0.75rem]", workbench.authoring.hydrated ? "text-warn" : "text-bad")}>{workbench.authoring.persistenceError}</p>
          <button type="button" className={BUTTON} onClick={workbench.authoring.retryRestore}>
            <RefreshCw size={14} aria-hidden />{t("studio.character.workspace.retryRestore", "원본 복원 다시 시도")}
          </button>
        </div> : null}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={BUTTON} disabled={!workbench.authoring.hydrated || workbench.authoring.persistenceStatus === "saving"} onClick={() => void workbench.authoring.saveNow()}><Save size={14} aria-hidden />지금 저장</button>
          <button type="button" className={BUTTON} disabled={!workbench.authoring.hydrated} onClick={() => requestImport("document-v3")}><Upload size={14} aria-hidden />V3 불러오기</button>
          <button type="button" className={BUTTON} disabled={!workbench.authoring.hydrated} onClick={() => downloadText(workbench.authoring.exportJson(), `${workbench.modelId}-character-v3.json`)}><Download size={14} aria-hidden />V3 내보내기</button>
          <button type="button" className={BUTTON} disabled={!workbench.authoring.snapshot.canUndo} onClick={workbench.authoring.undo}>V3 실행 취소</button>
          <button type="button" className={BUTTON} disabled={!workbench.authoring.snapshot.canRedo} onClick={workbench.authoring.redo}>V3 다시 실행</button>
        </div>
      </Section>
      <Section title="브라우저 Worker 실동작 검증" description="문서 플래그가 아니라 실제 module Worker 또는 브라우저 fallback에서 리본 메시를 생성하고 반환 버퍼를 검증해요.">
        <button type="button" className={PRIMARY_BUTTON} disabled={runtimeTestStatus === "running"} onClick={() => void runRuntimeSelfTest()}><Cpu size={14} aria-hidden />{runtimeTestStatus === "running" ? "검증 중" : "3D 코어 검증"}</button>
        {runtimeTestMessage ? <p role="status" className={cn("rounded-lg border p-2 text-xs", runtimeTestStatus === "failed" ? "border-bad/40 bg-bad/10 text-bad" : runtimeTestStatus === "passed" ? "border-good/40 bg-good/10 text-good" : "border-line bg-panel text-fg-3")}>{runtimeTestMessage}</p> : null}
      </Section>
      <Section title="VRoid Hub · BOOTH 3D 이용권한 매트릭스" description="캐릭터·VRM 소재의 상업 웹툰 연재, 개작, 액션 연출 허용 범위를 즉시 검증해요.">
        <div data-testid="workbench-vrm-license-matrix" className="space-y-2">
          <label className="block space-y-1 text-xs font-semibold text-fg-2">
            <span>라이선스 프리셋</span>
            <select aria-label="VRM 라이선스 프리셋" value={vrmLicensePresetId} onChange={(event) => setVrmLicensePresetId(event.currentTarget.value as VrmUsageConditionMatrix["presetId"])} className={cn("min-h-10 w-full rounded-xl border border-line bg-panel px-2.5 text-xs text-fg", STUDIO_FOCUS_RING)}>
              {VRM_LICENSE_PRESETS.map((preset) => <option key={preset.presetId} value={preset.presetId}>{preset.koTitle}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {vrmLicenseBadges.map((badge) => (
              <span key={badge.id} className={cn("rounded-full border px-2 py-0.5 text-xs font-bold", badge.allowed ? "border-good/40 bg-good/10 text-good" : "border-warn/40 bg-warn/10 text-warn")}>
                {badge.koLabel}
              </span>
            ))}
          </div>
        </div>
      </Section>
    </div>
  );

  const panel = open ? (
    <>
      {!viewportOverlay ? <div aria-hidden className="fixed inset-0 z-[94] bg-scrim/25" onPointerDown={close} /> : null}
      <div ref={panelRef} role="dialog" aria-modal={!viewportOverlay} data-character-authoring-workbench="true" data-drawing={drawing ? "true" : undefined} data-groom-preview={compactGroomPreview ? "true" : undefined} data-studio-vrm-child-tool="true" data-studio-vrm-child-history={drawing || tab === "ink" ? "surface-ink" : undefined} aria-labelledby={titleId} aria-describedby={compactGroomPreview ? undefined : descriptionId} tabIndex={-1} className={cn("fixed right-2 z-[95] flex w-[min(31rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_24px_80px_oklch(0.04_0.01_70/0.65)] outline-none", viewportOverlay ? "bottom-2" : "inset-y-2", compactGroomPreview && "max-h-[40dvh]")}>
        <header className={cn("flex shrink-0 items-center gap-3 border-b border-line px-3", compactGroomPreview ? "py-1" : "py-2.5")}>
          {compactGroomPreview ? <h2 id={titleId} className="min-w-0 flex-1 text-sm font-bold text-fg">{t("studio.character.groom.preview", "헤어 미리보기")}</h2> : <div className="min-w-0 flex-1"><p className="text-xs font-bold tracking-wide text-accent">CHARACTER PLATFORM V3 · WEB FIRST</p><h2 id={titleId} className="truncate text-base font-bold text-fg">캐릭터 품질 워크벤치</h2><p data-testid="workbench-vroid-subroute" className="truncate text-xs text-fg-3">{activeSubRoute.koLabel} · <code>{activeSubRoute.vroidRoutePattern}</code></p><p id={descriptionId} className="sr-only">공식 캐릭터, 파츠 프리셋, Pose, 3D 펜선, 렌더 패스, 브라우저 저작 코어를 관리해요.</p></div>}
          {drawing ? <div className="flex shrink-0 gap-1">
            <button type="button" className={cn(ICON_BUTTON, "disabled:opacity-40")} disabled={!workbench.surfaceInk.canUndo}
              aria-label={bt("펜선 실행 취소", "Undo ink")} onClick={workbench.surfaceInk.undo}><Undo2 size={17} aria-hidden /></button>
            <button type="button" className={cn(ICON_BUTTON, "disabled:opacity-40")} disabled={!workbench.surfaceInk.canRedo}
              aria-label={bt("펜선 다시 실행", "Redo ink")} onClick={workbench.surfaceInk.redo}><Redo2 size={17} aria-hidden /></button>
          </div> : null}
          <button type="button" aria-label="캐릭터 품질 워크벤치 닫기" className={ICON_BUTTON} onClick={close}><X size={17} aria-hidden /></button>
        </header>
        {!viewportOverlay ? <nav aria-label="단계별 연관 이동 동선" data-testid="workbench-onward-bridge" className="flex flex-wrap items-center gap-1.5 border-b border-line bg-card/50 px-3 py-1.5 text-xs">
          <span className="font-bold text-fg-3">다음 동선:</span>
          {onwardBridges.map((bridge) => (
            <a key={bridge.id} href={bridge.href} className="inline-flex items-center rounded-full border border-line bg-panel px-2 py-0.5 font-semibold text-fg-2 hover:border-accent/60 hover:text-accent">
              {bridge.koLabel}
            </a>
          ))}
          <CharacterShaperCameraStyleSelect workbench disabled={Boolean(h.viewportCameraInteractionLocked || h.isCapturing)} />
          <CharacterShaperGazeSelect h={h} workbench />
        </nav> : null}
        {drawing ? <div className="flex flex-wrap items-center gap-3 p-3 [word-break:keep-all]">
          <p className="min-w-[12rem] flex-1 text-xs leading-relaxed text-fg-3">{workbench.surfaceInk.tool === "eraser"
            ? t("studio.character.ink.drawingHint.eraser", "지울 펜선 위를 문지르세요. 손을 떼면 한 번에 지워져요.")
            : t("studio.character.ink.drawingHint.pen", "캐릭터 표면에 그리세요. 그리기를 종료하면 펜선 도구로 돌아가요.")}<span role="status" className="block font-semibold text-accent empty:hidden">{workbench.surfaceInk.notice}</span></p>
          <CharacterSurfaceInkToolSwitch ink={workbench.surfaceInk} />
          <button type="button" className={PRIMARY_BUTTON} onClick={() => workbench.surfaceInk.setActive(false)}>그리기 종료</button>
        </div> : <>{!compactGroomPreview ? <div role="tablist" aria-label="캐릭터 품질 기능" className="grid grid-cols-4 gap-1 border-b border-line px-2 py-2">
          {TABS.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} id={`${tabIds}-${item.id}`} type="button" role="tab"
              aria-controls={`${tabIds}-panel`} tabIndex={tab === item.id ? 0 : -1}
              aria-selected={tab === item.id} onClick={() => setTab(item.id)}
              onKeyDown={(event) => {
                const index = TABS.findIndex((candidate) => candidate.id === item.id);
                const nextIndex = event.key === "ArrowRight" ? (index + 1) % TABS.length
                  : event.key === "ArrowLeft" ? (index + TABS.length - 1) % TABS.length
                    : event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : null;
                if (nextIndex === null) return;
                const next = TABS[nextIndex];
                if (!next) return;
                event.preventDefault();
                setTab(next.id);
                document.getElementById(`${tabIds}-${next.id}`)?.focus({ preventScroll: true });
              }} className={cn("flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold", STUDIO_FOCUS_RING, tab === item.id ? "bg-accent-soft text-accent" : "text-fg-3 hover:bg-raised hover:text-fg")}><Icon size={15} aria-hidden /><span className="truncate">{item.label}</span></button>;
          })}
        </div> : null}
        <div id={`${tabIds}-panel`} role={compactGroomPreview ? undefined : "tabpanel"} aria-labelledby={compactGroomPreview ? undefined : `${tabIds}-${tab}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {tab === "quality" ? qualityPanel : tab === "presets" ? presetsPanel : tab === "groom" ? <CharacterGroomPanel authoring={workbench.authoring} runtime={workbench.groom} previewPrefix={groomPreviewPrefix} compactPreview={compactGroomPreview} /> : tab === "pose" ? posePanel : tab === "ink" ? inkPanel : tab === "render" ? renderPanel : runtimePanel}
        </div></>}
        {workbench.renderExtras?.status === "building" ? <p role="status" className="border-t border-line px-3 py-2 text-xs text-fg-3">{t("studio.character.authoring.extrasBuilding", "캐릭터 질감과 윤곽선을 입히는 중이에요.")}</p> : null}
        {workbench.renderExtras?.warnings.length ? <p role="status" className="border-t border-line px-3 py-2 text-xs text-warn">{workbench.renderExtras.warnings.join(" · ")}</p> : null}
        {workbench.renderExtras?.error ? <div className="border-t border-line px-3 py-2"><p role="alert" className="text-xs text-bad">{workbench.renderExtras.error}</p><button type="button" className={BUTTON} onClick={workbench.renderExtras.retry}>{t("studio.character.authoring.retryExtras", "캐릭터 질감과 윤곽선 다시 적용")}</button></div> : null}
        {workbench.hostRuntime.pending ? <p role="status" className="border-t border-line px-3 py-2 text-xs text-fg-3">{t("studio.character.authoring.applying", "저작 문서를 캐릭터에 적용하는 중이에요.")}</p> : null}
        {workbench.hostRuntime.error ? <div className="border-t border-line px-3 py-2">
          <p role="alert" className="text-xs text-bad">{workbench.hostRuntime.error}</p>
          <button type="button" className={BUTTON} onClick={workbench.hostRuntime.retry}>{t("studio.character.authoring.retryApply", "캐릭터에 다시 적용")}</button>
        </div> : null}
        {fileError ? <p role="alert" className="border-t border-line px-3 py-2 text-xs text-bad">{fileError}</p> : null}
        {workbench.notice ? <p role="status" className="border-t border-line bg-card px-3 py-2 text-xs font-semibold text-accent">{workbench.notice}</p> : null}
        {!compactGroomPreview ? <footer data-testid="workbench-shaper-context-statusbar" className="flex min-h-6 flex-wrap items-center gap-2 border-t border-line bg-panel px-3 py-1 text-xs text-fg-2">
          {shaperContextStatusGuide.map((item) => (
            <span key={item.keycap} className="inline-flex items-center gap-1">
              <kbd className="rounded border border-line-strong bg-raised px-1 py-0.5 font-mono text-xs font-bold text-accent">{item.keycap}</kbd>
              <span>{item.actionKo}</span>
            </span>
          ))}
        </footer> : null}
        <input ref={fileInputRef} type="file" accept="application/json,.json" tabIndex={-1} aria-label="캐릭터 품질 데이터 파일 선택" className="sr-only" onChange={onFileChange} />
      </div>
    </>
  ) : null;

  const launcher = (
      <button ref={triggerRef} type="button" data-character-quality-trigger="true" aria-label="캐릭터 저작 도구" aria-haspopup="dialog" aria-expanded={open} title="캐릭터 품질 워크벤치" onClick={() => setOpen(true)} className={cn("inline-flex min-h-11 items-center justify-center gap-2 border border-accent/55 bg-panel/95 text-xs font-bold text-accent hover:bg-accent-soft", launcherRoot ? "size-11 rounded-xl" : "fixed bottom-20 right-4 z-[90] rounded-full px-4 shadow-lg", STUDIO_FOCUS_RING)}>
        <Gauge size={16} aria-hidden />
        <span className={launcherRoot ? "sr-only" : undefined}>저작 도구</span>
      </button>
  );
  return portalRoot ? <>{createPortal(launcher, launcherRoot ?? portalRoot)}{createPortal(panel, portalRoot)}</> : null;
}
