import { Grid3X3, SlidersHorizontal, Sun } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { STUDIO_VRM_INSPECTION_VIEWS } from "../../vrm/studio-vrm-inspection-framing";
import { CAMERA_PRESETS } from "../../vrm/studio-vrm-poser-catalogs";

import { CharacterDetailViewButton, CharacterFaceAngles } from "./CharacterDetailView";
import type { CharacterDetailView } from "./useCharacterDetailView";
import { CharacterCameraLensControl } from "./CharacterCameraLensControl";
import { useCharacterFrontLight } from "./useCharacterFrontLight";
import {
  DEFAULT_CHARACTER_SHAPER_GAZE_OFFSET,
  useCharacterShaperSessionSettings,
} from "./character-sculpt-session-settings";
import { CHARACTER_SHAPER_CAMERA_PRESET_IDS } from "./character-sculpt-ui-model";

import type { CharacterSlotKind } from "./character-sculpt-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterShaperGazeMode } from "./character-sculpt-session-settings";
import type { CharacterShaperViewportHudProps } from "./character-sculpt-ui-contract";
import type { CameraControlStyle } from "./character-viewport-input-guide";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const GAZE_GRID_CELLS: readonly {
  readonly id: string;
  readonly labelKo: string;
  readonly yawDeg: number;
  readonly pitchDeg: number;
}[] = Object.freeze([
  { id: "nw", labelKo: "좌상", yawDeg: -18, pitchDeg: 14 },
  { id: "n", labelKo: "상", yawDeg: 0, pitchDeg: 14 },
  { id: "ne", labelKo: "우상", yawDeg: 18, pitchDeg: 14 },
  { id: "w", labelKo: "좌", yawDeg: -18, pitchDeg: 0 },
  { id: "c", labelKo: "정면", yawDeg: 0, pitchDeg: 0 },
  { id: "e", labelKo: "우", yawDeg: 18, pitchDeg: 0 },
  { id: "sw", labelKo: "좌하", yawDeg: -18, pitchDeg: -14 },
  { id: "s", labelKo: "하", yawDeg: 0, pitchDeg: -14 },
  { id: "se", labelKo: "우하", yawDeg: 18, pitchDeg: -14 },
]);

function isCharacterShaperGazeMode(value: string): value is CharacterShaperGazeMode {
  return value === "cam" || value === "fix" || value === "light" || value === "world";
}

// 부위를 바꿔도 작업 중인 카메라는 고정하고, 해당 부위의 확대 버튼을 첫 칸에 둔다.
const FACE_VIEWS = ["closeup", "threeQuarter", "front", "bust", "fullBody"] as const;
const SECONDARY_VIEWS: readonly string[] = ["threeQuarter", "bust"];
const GROOM_VIEWS: readonly string[] = ["hairFront", "hairProfile", "hairBack"];
const SLOT_CAMERA_PRESETS: Partial<Record<CharacterSlotKind, readonly string[]>> = {
  "face-shape": FACE_VIEWS,
  eyes: FACE_VIEWS,
  irises: FACE_VIEWS,
  nose: FACE_VIEWS,
  mouth: FACE_VIEWS,
  ears: FACE_VIEWS,
  expression: FACE_VIEWS,
  hair: [...GROOM_VIEWS, "bust", "fullBody"],
  "hand-pose": ["inspectLeftHand", "inspectRightHand", "fullBody"],
};

/** 단일 44px 컴팩트 카메라 필 바 — 모바일에서는 프리셋·정면광·세부 카메라 1줄로 3D 뷰포트를 지키고, 보조 4종은 1탭으로 펼친다. */
export function CharacterShaperCameraControls({ h, compact, slot, frontLight, detail, onCompactExtrasOpenChange }: Pick<CharacterShaperViewportHudProps, "h" | "compact"> & {
  readonly slot?: CharacterSlotKind;
  readonly detail?: CharacterDetailView;
  readonly frontLight?: ReturnType<typeof useCharacterFrontLight>;
  readonly onCompactExtrasOpenChange?: (open: boolean) => void;
}) {
  const bt = useBilingual("CharacterShaperCameraControls");
  const extrasId = useId();
  const handHintId = useId();
  const localLight = useCharacterFrontLight(h);
  const { locked: frontLightLocked, toggle: handleToggleFrontLight } = frontLight ?? localLight;
  const [compactExtrasOpen, setCompactExtrasOpen] = useState(false);
  useLayoutEffect(() => {
    onCompactExtrasOpenChange?.(compactExtrasOpen);
    return () => onCompactExtrasOpenChange?.(false);
  }, [compactExtrasOpen, onCompactExtrasOpenChange]);
  const baseCameraId = typeof h.activeCameraId === "string" ? h.activeCameraId : "front";
  const activeCameraId = detail?.presetId ?? baseCameraId;
  const cameraLocked = Boolean(h.viewportCameraInteractionLocked || h.isCapturing || h.isSharingPose || h.isThumbnailCapturing);
  const groomPreview = detail?.groomPreview;
  const compactDetail = detail?.compactDetail;
  const disabled = cameraLocked || h.status !== "ready" || Boolean(detail?.locked && (detail.presetId || compactDetail));
  const outfit = detail?.outfitViews;
  // 손끝 버튼을 넣고 뺄 때 복귀 버튼의 자리에 다른 제어가 밀려 들어오지 않게 한다.
  const detailFirst = Boolean(outfit || detail?.region === "hand");
  const slotPresets = groomPreview ? GROOM_VIEWS : outfit ?? (slot ? SLOT_CAMERA_PRESETS[slot] : undefined);
  const faceComparison = Boolean(!groomPreview && detail?.presetId && (detail.region === "face" || detail.region === "hair"));
  const hairFirst = detail?.inspectingStageCharacter && detail.region === "hair";
  const faceAngles = faceComparison && detail ? <CharacterFaceAngles view={detail} /> : null;
  const row = useRef<HTMLDivElement>(null);
  const quick = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // 시트가 열렸을 때와 닫혔을 때 가로로 움직이는 줄이 달라 두 곳 모두 부위 버튼부터 보여 준다.
    if (!slotPresets) return;
    if (row.current) row.current.scrollLeft = 0;
    if (quick.current) quick.current.scrollLeft = 0;
  }, [slotPresets, faceComparison]);
  const quickIds = outfit ? [...outfit, "fullBody"] : slotPresets ?? CHARACTER_SHAPER_CAMERA_PRESET_IDS;
  // 헤어는 조절할 세 방향을 우선하되, 전신 구도로 복귀한 직후에는 그 선택도 표시한다.
  const secondaryView = (id: string) => {
    if (compactDetail) return false;
    if (slot === "hair") {
      if (id === "hairProfile") return !faceComparison && activeCameraId === "fullBody";
      if (id === "fullBody") return faceComparison || activeCameraId !== "fullBody";
      return id === "bust";
    }
    if (faceComparison) return true;
    if (id === "front") return SECONDARY_VIEWS.includes(activeCameraId);
    return SECONDARY_VIEWS.includes(id) && id !== activeCameraId;
  };
  const presets = quickIds
    .filter(id => !faceComparison || id !== "closeup")
    .map((id) => CAMERA_PRESETS.find((preset) => preset.id === id) ?? null)
    .filter((preset): preset is (typeof CAMERA_PRESETS)[number] => preset !== null);
  const selectClass = cn(
    "min-h-11 shrink-0 rounded-xl border border-line/70 bg-card px-2.5 text-xs font-semibold text-fg",
    "disabled:cursor-not-allowed disabled:opacity-40",
    STUDIO_FOCUS_RING,
  );
  // 좁은 화면에서 접히는 사선·상반신과 손끝 검사 중 숨은 전신도 같은 카메라 명령으로 연결한다.
  const inspectionViews = [
    ...STUDIO_VRM_INSPECTION_VIEWS,
    ...CAMERA_PRESETS.filter(({ id }) => {
      if (compact && slot === "hair" && id === "hairProfile") return true;
      if (!CHARACTER_SHAPER_CAMERA_PRESET_IDS.includes(id)) return false;
      return !quickIds.includes(id) || (compact && (secondaryView(id) || SECONDARY_VIEWS.includes(id)))
        || (detail?.handDetail && id === "fullBody");
    }),
  ];
  const pickCamera = (id: string) => {
    if (detail?.handlePreset(id)) return;
    if (id === baseCameraId) h.handleViewReset();
    else h.setActiveCameraId(id);
  };
  const handHint = (id: string) => {
    if (!detail?.handSide || (id !== "inspectLeftHand" && id !== "inspectRightHand")) return undefined;
    if (detail.handSide === "both") return id === "inspectLeftHand"
      ? bt("왼손을 확대해요. 포즈는 양손에 적용돼요.", "View the left hand. Poses apply to both hands.")
      : bt("오른손을 확대해요. 포즈는 양손에 적용돼요.", "View the right hand. Poses apply to both hands.");
    return id === "inspectLeftHand" ? bt("왼손을 확대하고 편집해요.", "View and edit the left hand.")
      : bt("오른손을 확대하고 편집해요.", "View and edit the right hand.");
  };
  const cameraLabel = (preset: { id: string; label: string }) => {
    switch (preset.id) {
      case "hairFront": return bt("헤어 정면", "Hair front");
      case "hairProfile": return bt("헤어 측면", "Hair profile");
      case "hairBack": return bt("헤어 후면", "Hair back");
      case "inspectLeftHand": return bt("왼손 확대", "Left hand");
      case "inspectRightHand": return bt("오른손 확대", "Right hand");
      case "inspectTorso": return bt("상의·겉옷 앞면 확대", "Zoom in on the front of the top or jacket");
      case "inspectTorsoBack": return bt("상의·겉옷 뒷면 확대", "Zoom in on the back of the top or jacket");
      case "inspectLowerBody": return bt("하의 확대", "Zoom in on bottoms");
      case "inspectFeet": return bt("신발 확대", "Zoom in on shoes");
      default: return preset.label;
    }
  };
  const compactLabel = (id: string) => {
    switch (id) {
      case "inspectLeftHand": return bt("왼손", "Left");
      case "inspectRightHand": return bt("오른손", "Right");
      case "inspectTorso": return bt("앞면", "Front");
      case "inspectTorsoBack": return bt("뒷면", "Back");
      case "inspectLowerBody": return bt("하의", "Bottoms");
      case "inspectFeet": return bt("신발", "Shoes");
      case "hairFront": return bt("정면", "Front");
      case "hairProfile": return bt("측면", "Side");
      case "hairBack": return bt("후면", "Back");
      default: return bt("전신", "Full");
    }
  };
  const inspectionSelect = (
    <select
      aria-label="부위·방향 확대 검사"
      title={bt("부위와 방향을 골라 확대해요. 회전 방법은 카메라 조작 설정에서 확인하세요.", "Choose a detail view. See Camera controls for rotation shortcuts.")}
      disabled={disabled}
      value={inspectionViews.some((view) => view.id === activeCameraId) ? activeCameraId : ""}
      onChange={(event) => pickCamera(event.currentTarget.value)}
      className={cn(selectClass, compact ? "max-w-full md:max-w-[10.5rem]" : "max-w-[10.5rem]")}
    >
      <option value="" disabled>{compact ? bt("다른 구도", "More views") : bt("부위·방향 확대 검사", "Inspect details")}</option>
      {inspectionViews.map((view) => <option key={view.id} value={view.id}>{view.label}</option>)}
    </select>
  );
  const primaryRow = (
    <div
      ref={row}
      data-character-shaper-camera-pill-bar="true"
      data-groom-camera={groomPreview || undefined}
      data-detail-camera={compactDetail || undefined}
      className={cn(
        "pointer-events-auto flex min-h-11 items-center gap-1.5",
        compact
          ? "w-full min-w-0 flex-wrap gap-y-1.5"
          : "absolute left-2 top-2 z-20 max-w-[calc(100%-4rem)] flex-wrap rounded-2xl border border-line/70 bg-panel/90 px-2 py-1 shadow-sm",
      )}
    >
      {detailFirst && detail ? <CharacterDetailViewButton view={detail} /> : null}
      <div
        ref={quick}
        role="group"
        aria-label="카메라 프리셋"
        data-hair-comparison={faceComparison && slot === "hair" ? (compactExtrasOpen ? "both" : activeCameraId === "closeup" ? "face" : "hair") : undefined}
        className={cn(
          "flex w-full min-w-0 flex-nowrap items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:w-auto",
          faceComparison ? "md:flex-1" : "md:flex-initial md:flex-wrap md:overflow-visible",
        )}
      >
        {!hairFirst && faceAngles}
        {presets.map((preset) => (
          <button
            key={preset.id}
            data-camera-secondary={secondaryView(preset.id) || undefined}
            data-grip-full-body={detail?.handDetail && preset.id === "fullBody" ? true : undefined}
            type="button"
            aria-pressed={preset.id === activeCameraId}
            aria-label={compact && preset.id !== "fullBody" ? cameraLabel(preset) : undefined}
            aria-describedby={handHint(preset.id) ? `${handHintId}-${preset.id}` : undefined}
            disabled={disabled}
            title={handHint(preset.id) ?? (outfit ? cameraLabel(preset) : `카메라: ${preset.label}`)}
            onClick={() => pickCamera(preset.id)}
            className={cn(
              "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none",
              STUDIO_FOCUS_RING,
              preset.id === activeCameraId
                ? "bg-scrim text-on-scrim ring-1 ring-inset ring-accent disabled:text-on-scrim"
                : "text-fg-2 hover:bg-raised hover:text-fg",
              "disabled:cursor-not-allowed",
            )}
          >
            {compactDetail || (compact && preset.id.startsWith("hair")) ? compactLabel(preset.id) : cameraLabel(preset)}
          </button>
        ))}
        {detail?.handDetail && (
          <button
            type="button"
            data-character-grip-angle=""
            aria-label={bt("엄지 쪽에서 손끝 보기", "View fingers from the thumb side")}
            title={bt("엄지 쪽에서 손끝 보기", "View fingers from the thumb side")}
            aria-pressed={detail.angle === "grip"}
            disabled={disabled}
            onClick={detail.toggleGripAngle}
            className={cn(
              "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full border px-2 text-xs font-semibold",
              STUDIO_FOCUS_RING,
              detail.angle === "grip" ? "border-accent bg-scrim text-on-scrim" : "border-line bg-card text-fg hover:bg-raised",
            )}
          >
            {bt("손끝", "Grip")}
          </button>
        )}
        {hairFirst && faceAngles}
      </div>
      {presets.map(({ id }) => {
        const hint = handHint(id);
        return hint ? <span key={id} hidden id={`${handHintId}-${id}`}>{hint}</span> : null;
      })}
      {!detailFirst && detail ? <CharacterDetailViewButton view={detail} /> : null}
      <button
        type="button"
        data-testid="shaper-front-light-toggle"
        aria-pressed={frontLightLocked}
        aria-label="정면 조명 고정"
        title="조명을 정면에 고정해 얼굴 그림자를 깔끔하게 정리해요."
        disabled={disabled}
        onClick={handleToggleFrontLight}
        className={cn(
          "inline-flex min-h-11 min-w-11 justify-center shrink-0 whitespace-nowrap items-center gap-1 rounded-full border px-2.5 text-xs font-semibold [word-break:keep-all]",
          "transition-[border-color,background-color,color] duration-150 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
          STUDIO_FOCUS_RING,
          frontLightLocked
            ? "border-accent bg-accent-soft text-accent"
            : "border-line/70 bg-card text-fg-2 hover:bg-raised hover:text-fg",
        )}
      >
        <Sun size={compact ? 17 : 13} aria-hidden />
        {!compactDetail && <span>정면광</span>}
      </button>
      {compact ? (
        <button
          type="button"
          data-testid="shaper-camera-extras-toggle"
          aria-expanded={compactExtrasOpen}
          aria-controls={extrasId}
          aria-label={compactExtrasOpen ? "세부 카메라 설정 접기" : "세부 카메라 설정 펼치기"}
          onClick={() => setCompactExtrasOpen((open) => !open)}
          className={cn(
            "inline-flex min-h-11 min-w-11 justify-center shrink-0 whitespace-nowrap items-center gap-1 rounded-full border px-2.5 text-xs font-semibold [word-break:keep-all] md:hidden",
            "transition-[border-color,background-color,color] duration-150 motion-reduce:transition-none",
            STUDIO_FOCUS_RING,
            compactExtrasOpen
              ? "border-accent bg-accent-soft text-accent"
              : "border-line/70 bg-card text-fg-2 hover:bg-raised hover:text-fg",
          )}
        >
          <SlidersHorizontal size={17} aria-hidden />
          {!compactDetail && <span>{bt("세부", "More")}</span>}
        </button>
      ) : null}
      {!compact ? <span aria-hidden className="hidden h-5 w-px shrink-0 bg-line/70 xl:block" /> : null}
      {!compact ? (
        <div data-character-camera-selects="true" className="flex flex-wrap items-center gap-1">
          {inspectionSelect}
          <CharacterCameraLensControl h={h} disabled={disabled || Boolean(detail?.presetId)} />
          <CharacterShaperCameraStyleSelect disabled={disabled} compactPill />
          <CharacterShaperGazeSelect h={h} compactPill />
        </div>
      ) : null}
    </div>
  );
  if (!compact) return primaryRow;
  return (
    <div
      data-character-shaper-camera-bar="true"
      className="relative z-20 flex min-h-11 min-w-0 shrink-0 flex-col justify-center border-b border-line bg-panel px-2 py-0.5 md:flex-row md:flex-wrap md:items-center md:gap-1.5"
    >
      {primaryRow}
      <div
        id={extrasId}
        data-character-camera-selects="true"
        data-compact-extras-open={compactExtrasOpen ? "true" : "false"}
        className={cn(
          compactExtrasOpen ? "grid grid-cols-2 gap-1.5 pt-1.5 md:flex md:flex-wrap md:items-center md:gap-1 md:pt-0" : "hidden md:flex md:flex-wrap md:items-center md:gap-1",
        )}
      >
        {inspectionSelect}
        <CharacterCameraLensControl h={h} disabled={disabled || Boolean(detail?.presetId)} />
        <CharacterShaperCameraStyleSelect disabled={disabled} compactPill />
        <CharacterShaperGazeSelect h={h} compactPill />
      </div>
    </div>
  );
}

const SESSION_SELECT = cn(
  "min-h-11 w-full min-w-0 max-w-full rounded-xl border border-line/70 bg-panel/90 px-2 text-xs text-fg disabled:opacity-40",
  STUDIO_FOCUS_RING,
);
const COMPACT_PILL_SELECT = cn(
  "min-h-11 min-w-0 max-w-full shrink-0 rounded-xl border border-line/70 bg-card px-2.5 text-xs font-medium text-fg disabled:opacity-40 md:w-auto md:max-w-[12.5rem]",
  STUDIO_FOCUS_RING,
);

export function CharacterShaperCameraStyleSelect({
  disabled = false,
  workbench = false,
  compactPill = false,
}: {
  readonly disabled?: boolean;
  readonly workbench?: boolean;
  readonly compactPill?: boolean;
}) {
  const bt = useBilingual("CharacterShaperCameraControls");
  const settings = useCharacterShaperSessionSettings();
  return (
    <label className={cn("min-w-0 max-w-full text-xs text-fg-3", compactPill && "shrink-0")}>
      <span className="sr-only">{bt("카메라 조작", "Camera controls")}</span>
      <select
        aria-label={workbench ? bt("3D 카메라 조작 스타일", "3D camera control style") : bt("카메라 조작 방식", "Camera control style")}
        title={settings?.primaryMouseOrbit ? bt(
          "기본 설정에서는 왼쪽 또는 오른쪽 버튼을 눌러 끌면 회전합니다. Alt+왼쪽도 회전하고 중간 버튼은 이동합니다. Blender는 중간 버튼, 3ds Max는 Alt+중간 버튼으로 회전합니다.",
          "Drag with the left or right mouse button to orbit. Alt+left also orbits. Middle-drag pans. Use middle-drag in Blender mode or Alt+middle in 3ds Max mode to orbit.",
        ) : bt(
          "오른쪽 또는 Alt+왼쪽 드래그로 회전하고 중간 버튼으로 이동합니다. Blender는 중간 버튼, 3ds Max는 Alt+중간 버튼으로 회전합니다.",
          "Right-drag or Alt+left-drag to orbit and middle-drag to pan. Use middle-drag in Blender mode or Alt+middle in 3ds Max mode to orbit.",
        )}
        data-testid={workbench ? "workbench-camera-style-select" : "shaper-camera-style-select"}
        disabled={disabled || !settings}
        value={settings?.cameraStyle ?? "unity"}
        onChange={(event) => settings?.setCameraStyle(event.currentTarget.value as CameraControlStyle)}
        className={compactPill ? cn(COMPACT_PILL_SELECT, "w-full") : SESSION_SELECT}
      >
        <option value="unity">{settings?.primaryMouseOrbit
          ? bt("기본 · 좌/우 드래그", "Default · left/right drag")
          : bt("기본 · 우클릭/Alt 회전", "Default · right/Alt orbit")}</option>
        <option value="blender">{bt("Blender · 중간 버튼 회전", "Blender · middle orbit")}</option>
        <option value="max">{bt("3ds Max · Alt+중간 회전", "3ds Max · Alt+middle")}</option>
      </select>
      {!settings && !compactPill ? (
        <span className="block">{bt("캐릭터 작업실에서만 조작 방식을 바꿀 수 있어요.", "Control styles are available in the character studio.")}</span>
      ) : null}
    </label>
  );
}

export function CharacterShaperGazeSelect({
  h,
  workbench = false,
  compactPill = false,
}: {
  readonly h: StudioVrmPoserHost;
  readonly workbench?: boolean;
  readonly compactPill?: boolean;
}) {
  const bt = useBilingual("CharacterShaperCameraControls");
  const settings = useCharacterShaperSessionSettings();
  const [gridOpen, setGridOpen] = useState(false);
  const supported = Boolean(h.vrm?.lookAt);
  const locked = h.status !== "ready" || Boolean(h.webcamActive || h.isCapturing || h.isSharingPose || h.isThumbnailCapturing);
  const disabled = !settings || !supported || locked;
  const activeOffset = settings?.gazeOffset ?? DEFAULT_CHARACTER_SHAPER_GAZE_OFFSET;

  return (
    <div data-character-camera-gaze={compactPill ? "compact" : undefined}
      className={cn("relative min-w-0 max-w-full text-xs text-fg-3", compactPill ? "flex shrink-0 items-center gap-1" : "space-y-1")}>
      <select
        aria-label={workbench ? bt("안구 시선 모드", "Eye gaze mode") : bt("시선 추적 모드", "Gaze tracking mode")}
        data-testid={workbench ? "workbench-eyeball-tracking-select" : "shaper-eyeball-tracking-select"}
        disabled={disabled}
        value={settings?.gazeMode ?? "cam"}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (isCharacterShaperGazeMode(next)) settings?.setGazeMode(next);
        }}
        className={compactPill ? cn(COMPACT_PILL_SELECT, "flex-1 md:flex-none") : SESSION_SELECT}
      >
        <option value="cam">{compactPill ? bt("카메라", "Camera") : bt("시선: 카메라 응시", "Gaze: follow camera")}</option>
        <option value="fix">{compactPill ? bt("정면", "Front") : bt("시선: 정면 고정 (F10)", "Gaze: fixed forward (F10)")}</option>
        <option value="light">{compactPill ? bt("조명", "Light") : bt("시선: 광원 하이라이트 추종", "Gaze: follow key light")}</option>
        <option value="world">{compactPill ? bt("지정", "Grid") : bt("시선: 월드 3×3 그리드 고정", "Gaze: world 3×3 grid")}</option>
      </select>

      <button
        type="button"
        data-testid="shaper-gaze-grid-toggle"
        aria-expanded={gridOpen}
        aria-label={bt("3×3 시선 방향 그리드", "3×3 gaze direction grid")}
        disabled={disabled}
        onClick={() => setGridOpen((open) => !open)}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-full border border-line/70 bg-card px-2.5 text-xs font-medium text-fg-2 hover:bg-raised disabled:opacity-40",
          gridOpen && "border-accent bg-accent-soft text-accent",
          STUDIO_FOCUS_RING,
        )}
      >
        <Grid3X3 size={14} aria-hidden />
        <span>3×3</span>
      </button>

      {gridOpen && !disabled ? (
        <div
          role="group"
          aria-label={bt("3×3 시선 방향 선택", "Select 3×3 gaze direction")}
          data-testid="shaper-gaze-3x3-grid"
          className="absolute right-0 top-full z-40 mt-1 grid w-40 grid-cols-3 gap-1 rounded-xl border border-line bg-panel p-1.5 shadow-lg"
        >
          {GAZE_GRID_CELLS.map((cell) => {
            const active =
              (settings?.gazeMode === "world" || settings?.gazeMode === "light")
              && activeOffset.yawDeg === cell.yawDeg
              && activeOffset.pitchDeg === cell.pitchDeg;
            return (
              <button
                key={cell.id}
                type="button"
                aria-pressed={active}
                aria-label={`시선 ${cell.labelKo}`}
                onClick={() => {
                  settings?.setGazeOffset({ yawDeg: cell.yawDeg, pitchDeg: cell.pitchDeg });
                  if (settings?.gazeMode !== "light") settings?.setGazeMode("world");
                }}
                className={cn(
                  "min-h-11 min-w-11 rounded-lg border text-xs font-semibold transition-colors",
                  STUDIO_FOCUS_RING,
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                {cell.labelKo}
              </button>
            );
          })}
        </div>
      ) : null}

      {workbench ? (
        <button
          type="button"
          data-testid="workbench-eyeball-gaze-lock"
          disabled={disabled}
          aria-pressed={settings?.gazeMode === "cam"}
          onClick={() => settings?.setGazeMode((mode) => (mode === "cam" ? "fix" : "cam"))}
          className="min-h-11 rounded-lg border border-line px-2 disabled:opacity-40"
        >
          {settings?.gazeMode === "fix" ? bt("F10 정면 고정", "F10 fixed forward") : bt("F10 카메라 응시", "F10 follow camera")}
        </button>
      ) : null}
      {!supported ? (
        <p className={compactPill ? "sr-only" : undefined}>{bt("이 모델에는 시선 따라보기(LookAt) 기능이 연결돼 있지 않아요.", "This model doesn't support automatic eye gaze tracking (LookAt).")}</p>
      ) : h.webcamActive ? (
        <p className={compactPill ? "sr-only" : undefined}>{bt("웹캠 추적 중에는 웹캠이 시선을 제어해요.", "Webcam tracking currently controls gaze.")}</p>
      ) : null}
    </div>
  );
}
