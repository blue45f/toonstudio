import type { CharacterShaperDuoSceneState } from "./character-sculpt-duo-scene";
import type { CharacterEyeHighlightLookV3 } from "../../contracts/character-document/character-eye-highlight";
import type { CharacterWardrobeChange } from "../application/character-garment-look-plan";
import type { WardrobeSlot } from "../../vrm/studio-vrm-wardrobe";
import type { CharacterGarmentLookV3 } from "../../contracts/character-document/character-garment-look";
import type { CharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink";
import type { CharacterAuthoringSessionEdit } from "../application/character-authoring-authority";
import type { CharacterGenreStarterPreset } from "./character-sculpt-custom-quality";
import type { StudioLtInsertLayers } from "../../lt-convert/studio-lt-raster-output";
/**
 * Character Shaper — UI/binding contract shared by the shell, the panels, and the host binding.
 *
 * Parallel owners implement against these shapes; do not widen them ad hoc. If a component needs
 * more host data, read it from `h` (the poser host) rather than adding a prop here.
 */

import type {
  CharacterApplyPlan,
  CharacterApplyStep,
  CharacterCapabilityProfile,
  CharacterHandSide,
  CharacterHostSnapshot,
  CharacterPresetModifiers,
  CharacterRecipe,
  CharacterSlotAvailability,
  CharacterSlotCatalog,
  CharacterSlotEntry,
  CharacterSlotKind,
} from "./character-sculpt-contract";
import type { PropInstance } from "../../vrm/studio-vrm-props";
import type { CharacterAccessoryEdit } from "./character-accessory-settings";
import type { CharacterRoleLook } from "./character-role-looks";
import type { CharacterOutputFraming } from "./character-sculpt-framing";
import type { CharacterProjectFileControl } from "./use-character-project-file";
import type { CharacterDocumentV2 } from "../document/character-document";
import type { CharacterPartPreset } from "../presets/character-part-preset";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { ReactNode } from "react";

/* -------------------------------------------------------------------------- */
/* Binding (implemented by useCharacterShaperBinding)                          */
/* -------------------------------------------------------------------------- */

export interface CharacterShaperHistoryState {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Labels of the last few committed steps, newest first (for the summary bar tooltip). */
  readonly recentLabels: readonly string[];
  /** 다음에 다시 실행할 명령 이름. 문서 미리보기 중에는 숨긴다. */
  readonly redoLabel?: string | null;
  readonly length: number;
}

export interface CharacterSlotCommitOptions extends CharacterPresetModifiers {
  /** 포즈와 같은 단계에서 되돌릴 작업실 시선. 원고에는 따로 기록하지 않는다. */
  readonly gazeEdit?: CharacterAuthoringSessionEdit;
}

export interface CharacterShaperCommitResult {
  readonly ok: boolean;
  readonly plan: CharacterApplyPlan;
  /** Set when `ok` is false: why the host refused (capture in progress, model missing, …). */
  readonly reason: string | null;
}

/** 여러 항목을 한 번에 커밋한 결과. 이 모델에서 못 쓰는 항목은 건너뛰고 이유를 남긴다. */
export interface CharacterShaperBatchCommitResult {
  readonly ok: boolean;
  readonly applied: readonly string[];
  readonly skipped: readonly { readonly entryId: string; readonly reason: string | null }[];
  readonly reason: string | null;
}

/** G12: 프리셋과 같은 커밋(실행 취소 한 단계)에 싣는 3D 펜선 변경. */
export interface CharacterPresetCommitInk {
  /** 적용 전 펜선 문서. 호스트 이력 바인딩의 실행 취소가 이 값으로 되돌린다. */
  readonly previous: CharacterSurfaceInkDocument;
  /** 적용 뒤 펜선 문서. */
  readonly next: CharacterSurfaceInkDocument;
  /** 호스트 이력 바인딩이 펜선을 쓰는 함수. 문서 권한 바인딩은 `next` 를 같은 문서 명령에 넣고 부르지 않는다. */
  readonly write: (document: CharacterSurfaceInkDocument) => boolean;
}

export interface CharacterPresetCommitOptions {
  readonly ink?: CharacterPresetCommitInk;
}

export interface CharacterExpressionWeightEdit {
  readonly kind: "expression-weight";
  readonly name: string;
  readonly value: number;
}

export type CharacterExpressionEdit = CharacterExpressionWeightEdit | {
  readonly kind: "expression-patch";
  readonly weights: Readonly<Record<string, number>>;
};

export type CharacterPoseEdit = number | "a-pose" | "t-pose" | "reset"
  | "mirror-arms" | "mirror-legs" | "mirror-all" | { readonly degrees: number };

export type CharacterShaperPrecisionStep = CharacterApplyStep | CharacterExpressionWeightEdit
  | { readonly kind: "pose-intensity"; readonly percent: number }
  | { readonly kind: "pose-turn"; readonly degrees: number };

export type CharacterHeadMixStep = Extract<CharacterApplyStep, { kind: "forge-face" | "semantic-morph" }>;

export interface CharacterShaperPrecisionGesture<T = CharacterShaperPrecisionStep> {
  readonly id: string;
  valid(): boolean;
  preview(step: T): boolean;
  commit(step?: T): void;
  cancel(): void;
}

export interface CharacterShaperBinding {
  /** 수동으로 조정한 손만 다음 전신 포즈에서 바꿀 수 있다. 선택 자체는 원고에 기록하지 않는다. */
  readonly poseHands?: {
    readonly choices: readonly { readonly side: "left" | "right"; readonly keep: boolean; readonly blocked: boolean }[];
    toggle(side: "left" | "right"): void;
  };
  readonly poseEditor?: {
    readonly percent: number;
    readonly available: boolean;
    readonly canTurn: boolean;
    readonly pinned: boolean;
    commit(value: CharacterPoseEdit, label: string): void;
    raiseHand?(side: "left" | "right", label: string): "applied" | "unchanged" | "held" | "locked" | "unavailable";
    takeMovedHand?(): "left" | "right" | null;
  };
  readonly precisionEditor?: {
    readonly owner: object;
    readonly canContinue: boolean;
    start(label: string): CharacterShaperPrecisionGesture | null;
  };
  readonly catalog: CharacterSlotCatalog;
  readonly profile: CharacterCapabilityProfile;
  readonly snapshot: CharacterHostSnapshot;
  readonly recipe: CharacterRecipe;
  /** Session baseline captured when the dialog opened (used by hold-to-compare and reset). */
  readonly baselineRecipe: CharacterRecipe;
  /** 같은 헤어 카드를 쓰더라도 길이·볼륨·부분 염색 등 확정된 정밀 설정이 달라질 수 있다. */
  readonly hairSettingsChanged?: boolean;
  readonly history: CharacterShaperHistoryState;
  /** Non-null while the host cannot accept mutations; the UI shows this instead of failing silently. */
  readonly busyReason: string | null;
  /**
   * 모델·캐릭터 전환을 막는 이유(프로젝트 파일 열기·저장 중). 렌더 문제처럼 오래 남을 수 있는 busyReason과 달리
   * 작업이 끝나면 풀린다. 요약 바 모델 선택처럼 busyReason으로는 잠그지 않는 전환 경로가 이 값을 본다.
   */
  readonly modelSwitchLockReason?: string | null;
  readonly handSide: CharacterHandSide;
  readonly compareActive: boolean;
  /** 현재 적용 대상에서 비교할 수 있는 손가락 회전이 달라졌는지 여부. */
  readonly canCompareFingers?: boolean;
  /** Candidate currently rendered only as a transient, non-document preview. */
  readonly previewEntryId?: string | null;
  evaluate(entry: CharacterSlotEntry): CharacterSlotAvailability;
  /** Build the plan without executing it (used for tooltips / inspector explanations). */
  plan(entry: CharacterSlotEntry): CharacterApplyPlan;
  commit(entry: CharacterSlotEntry, options?: CharacterSlotCommitOptions): CharacterShaperCommitResult;
  /** Apply one candidate without taking history, autosave, or document authority. */
  preview?(entry: CharacterSlotEntry): CharacterShaperCommitResult;
  /** Restore the exact host snapshot captured before the current preview. */
  cancelPreview?(): void;
  /** Promote the matching preview to one committed history transaction. */
  commitPreview?(entry: CharacterSlotEntry, options?: CharacterSlotCommitOptions): CharacterShaperCommitResult;
  /**
   * Apply a complete supported preset atomically; an unsupported field rejects the whole edit.
   * `options.ink` 가 있으면 펜선 변경도 같은 기록 단계로 적용한다(G12).
   */
  commitPreset(preset: CharacterPartPreset, document: CharacterDocumentV2, options?: CharacterPresetCommitOptions): { readonly ok: boolean; readonly reason: string | null };
  /** 서로 다른 슬롯의 항목 여러 개를 기록(실행 취소) 한 단계로 적용한다(얼굴 파츠 추천). */
  commitEntries?(entries: readonly CharacterSlotEntry[], label: string): CharacterShaperBatchCommitResult;
  /** Clear a slot back to "없음 / 원본" where the slot supports it. */
  clear(slot: CharacterSlotKind): CharacterShaperCommitResult | null;
  /** 착용한 소품 하나의 변경을 문서 이력 한 단계로 기록한다. */
  commitAccessory?(item: PropInstance, edit: CharacterAccessoryEdit, label: string): { readonly ok: boolean; readonly reason: string | null };
  /** Remove one entry from a multi slot (accessory). */
  remove(slot: CharacterSlotKind, entryId: string): CharacterShaperCommitResult | null;
  setHandSide(side: CharacterHandSide): void;
  undo(): void;
  redo(): void;
  /** Hold-to-compare: `true` temporarily shows the baseline, `false` restores the current state. */
  setCompareActive(active: boolean, scope?: "hand"): void;
  resetToBaseline(): void;
  /** Precision edits from the inspector; each call is one history step. */
  /** 장르의 외형과 화면 음영을 문서 권한자가 한 번에 실행한다. */
  readonly genreStarter?: {
    matches(starter: CharacterGenreStarterPreset): boolean;
    apply(starter: CharacterGenreStarterPreset, materialEdit?: CharacterAuthoringSessionEdit): void;
  };
  /** 착용과 조형을 모두 복원할 수 있는 원고에서만 배역을 바꾼다. */
  readonly roleLooks?: {
    readonly available: boolean;
    accessoryIssue(look: CharacterRoleLook): "clips-full" | "invalid" | undefined;
    matches(look: CharacterRoleLook): boolean;
    apply(look: CharacterRoleLook, label: string): boolean;
  };
  startBodyGesture?(): CharacterShaperPrecisionGesture<import("../../vrm/studio-vrm-avatar-forge").AvatarForgeState> | null;
  commitBodyShape?(forge: import("../../vrm/studio-vrm-avatar-forge").AvatarForgeState, label: string): void;
  commitFaceParams(face: Partial<CharacterHostSnapshot["forgeFace"]>, label: string): void;
  /** 두상 비율과 이목구비를 같은 문서에 한 단계로 적용한다. */
  commitHeadMix?(steps: readonly CharacterHeadMixStep[], label: string): boolean;
  commitSemanticMorphs(morphs: CharacterHostSnapshot["semanticMorphs"], label: string): void;
  commitHairParams(hair: Record<string, unknown>, label: string): void;
  /** 바뀐 채널을 한 번에 적용한다. null이면 표정 전체를 초기화한다. */
  commitExpression?(edit: CharacterExpressionEdit | null, label: string): void;
  commitColor(target: keyof CharacterRecipe["colors"], color: string | null): void;
  /** G09: 의상 부위별 색 · 무늬를 저작 문서 한 단계로 확정한다(문서 권한 모드). 없으면 편집기가 호스트를 바로 바꾼다. */
  commitWardrobeLayer?(slot: WardrobeSlot, edit: CharacterWardrobeChange, label: string): { readonly ok: boolean; readonly reason: string | null };
  commitGarmentLook?(garments: CharacterGarmentLookV3 | undefined, label: string): { readonly ok: boolean; readonly reason: string | null };
  /**
   * G10: 눈 하이라이트 설정을 실행 취소 한 단계로 확정한다. 호스트 이력 바인딩은 자기 기록에, V3 문서 바인딩은 저작 문서
   * `look.eyeHighlight` 에 쓴다. 현재 값은 `snapshot.eyeHighlight` 로 읽는다.
   */
  commitEyeHighlight?(look: CharacterEyeHighlightLookV3, label: string): { readonly ok: boolean; readonly reason: string | null };
  /**
   * Shaper-grade pure session twin (recommend / photo pose / mirror / save).
   * Optional so lightweight test harnesses stay small; production binding always provides these.
   */
  applyGradeRecommend?(image: {
    readonly width: number;
    readonly height: number;
    readonly rgba: Uint8ClampedArray;
  }): { readonly ok: boolean; readonly reason: string | null };
  applyGradePoseFromImage?(
    image: {
      readonly width: number;
      readonly height: number;
      readonly rgba: Uint8ClampedArray;
    },
    source?: "photo" | "camera",
  ): { readonly ok: boolean; readonly reason: string | null };
  mirrorGradePose?(): void;
  /** 팔만 반전: 호스트 팔 본과 grade twin 팔 각도를 함께 뒤집는다. */
  mirrorGradePoseArms?(): void;
  exportGradeSession?(): string;
  importGradeSession?(raw: string): boolean;
}


/* -------------------------------------------------------------------------- */
/* Shell state                                                                  */
/* -------------------------------------------------------------------------- */

type CharacterShaperReferenceMode = "reference" | "photo" | "webcam";
export type CharacterShaperDrawerMode = CharacterShaperReferenceMode | "generate" | null;

export interface CharacterShaperUiState {
  readonly activeSlot: CharacterSlotKind;
  readonly hoveredEntryId: string | null;
  readonly query: string;
  readonly tag: string | null;
  readonly drawer: CharacterShaperDrawerMode;
  readonly paintActive: boolean;
  readonly inspectorOpen: boolean;
  readonly advanced: boolean;
  readonly mobileSheet: "collapsed" | "half" | "full";
}

/* -------------------------------------------------------------------------- */
/* Component props (fixed names; each component lives in the file of its name) */
/* -------------------------------------------------------------------------- */

/**
 * Where the primary output goes. `canvas` inserts into the open Studio document (default);
 * `file` is for hosts without a document (the character landing), so PNG/PSD saving leads.
 */
export type CharacterShaperOutputTarget = "canvas" | "file";

/** 편집 중인 원고가 선택한 모델과 장면을 함께 저장할 수 있을 때만 배치 기능을 연결한다. */
export type CharacterOutputHost = StudioVrmPoserHost & {
  readonly propFileFailures?: ReturnType<typeof import("./linked-cut-attachment-receipts").createLinkedCutAttachmentReceipts>["propFileFailures"];
  readonly changeHandItem?: (side: "left" | "right", item: "pencil" | "smartphone" | null) =>
    "applied" | "unchanged" | "busy" | "blocked" | "unsupported";
  readonly fingerEditOwner?: object;
  readonly fixedRotationBones?: readonly string[];
  readonly updateFingerSpread?: (side: "left" | "right", degrees: number, finger: import("../../vrm/studio-vrm-finger-curl").StudioVrmFingerName) => void;
  readonly canUpdateFingerSpread?: (side: "left" | "right", finger: import("../../vrm/studio-vrm-finger-curl").StudioVrmFingerName) => boolean;
  readonly applyCharacterSavedPose?: import("./character-saved-pose").ApplyCharacterSavedPose;
  readonly openSavedPoseTools?: (query: string) => void;
  readonly variantRequests?: ReturnType<typeof import("./character-saved-appearance").createCharacterVariantRequests>;
  readonly recallAppearance?: import("./character-saved-appearance").RecallSavedAppearance;
  readonly appearanceSaving?: boolean;
  readonly castSetup?: {
    readonly owner?: object;
    readonly state: CharacterShaperDuoSceneState;
    readonly update: (state: CharacterShaperDuoSceneState) => void;
  };
  readonly returningToStage?: boolean;
  readonly stageEditFocus?: import("../../runtime-leaves/studio-character-stage-edit").CharacterStageReturn["focus"];
  readonly stageDestinations?: readonly { readonly id: string; readonly label: string }[];
  readonly handlePlaceInBackground?: (destination?: string) => boolean | void | Promise<boolean | void>;
};

export interface StudioCharacterShaperDialogProps {
  readonly assets?: import("./CharacterAssetLibraryControls").CharacterAssetLibraryActions;
  readonly onInsertLtLayers?: StudioLtInsertLayers;
  readonly h: CharacterOutputHost;
  readonly binding: CharacterShaperBinding;
  /** Render the legacy builder instead (고급 편집). The shell owns the toggle button. */
  readonly onOpenAdvanced?: () => void;
  readonly outputTarget?: CharacterShaperOutputTarget;
  /** 프로젝트 파일 저장·열기(셰이퍼 표면이 소유한다). 없으면 독에 버튼을 두지 않는다. */
  readonly projectFile?: CharacterProjectFileControl;
}

export interface CharacterShaperSummaryBarProps {
  readonly libraryToggle?: {
    readonly expanded: boolean;
    readonly panelId: string;
    readonly onToggle: () => void;
  };
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  readonly handDetail?: boolean;
  readonly advanced: boolean;
  readonly onToggleAdvanced: () => void;
  readonly onClose: () => void;
  readonly titleId: string;
  readonly descriptionId: string;
  readonly onStageActionRoot?: (node: HTMLDivElement | null) => void;
}

export interface CharacterShaperSlotRailProps {
  readonly binding: CharacterShaperBinding;
  readonly activeSlot: CharacterSlotKind;
  readonly onSelectSlot: (slot: CharacterSlotKind) => void;
  readonly orientation: "vertical" | "horizontal";
}

export interface CharacterShaperShelfProps {
  readonly compact?: boolean;
  /** 세로 휴대전화에서는 프리셋과 함께 의상 표시 선택을 바로 제공한다. */
  readonly phone?: boolean;
  /** Visual grid columns; keyboard up/down moves by the same count. Defaults to 2. */
  readonly columns?: 2 | 3;
  readonly binding: CharacterShaperBinding;
  readonly slot: CharacterSlotKind;
  readonly query: string;
  readonly tag: string | null;
  readonly onQueryChange: (query: string) => void;
  readonly onTagChange: (tag: string | null) => void;
  readonly onHoverEntry: (entryId: string | null) => void;
  readonly onCommitEntry: CharacterSlotCardProps["onCommit"];
}

export interface CharacterSlotCardProps {
  readonly temporarilyLocked?: boolean;
  /** 표시용 문구만 언어에 맞춰 바꾸고 선택·저장에는 원본 항목을 전달한다. */
  readonly display?: Pick<CharacterSlotEntry, "label" | "hint">;
  readonly handSide?: CharacterHandSide;
  readonly compact?: boolean;
  readonly entry: CharacterSlotEntry;
  readonly availability: CharacterSlotAvailability;
  readonly selected: boolean;
  readonly previewed?: boolean;
  readonly tabIndex: 0 | -1;
  readonly onCommit: (entry: CharacterSlotEntry, modifiers?: CharacterPresetModifiers) => void;
  readonly onHover: (entryId: string | null) => void;
  readonly onFocus: (entryId: string) => void;
  readonly onPreviewStart?: (entry: CharacterSlotEntry) => void;
  readonly onPreviewEnd?: (entryId: string) => void;
  readonly onKeyNavigate: (direction: "left" | "right" | "up" | "down" | "home" | "end") => void;
}

export interface CharacterShaperInspectorProps {
  readonly onApplied?: (message: string) => void;
  readonly onOpenCast?: (trigger: HTMLButtonElement) => void;
  readonly h: CharacterOutputHost;
  readonly binding: CharacterShaperBinding;
  readonly slot: CharacterSlotKind;
  readonly hoveredEntryId: string | null;
  readonly onClose?: () => void;
}

export interface CharacterShaperReferenceDrawerProps {
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  readonly mode: CharacterShaperReferenceMode;
  readonly onModeChange: (mode: CharacterShaperReferenceMode) => void;
  readonly onClose: () => void;
}

export interface CharacterShaperOutputDockProps {
  readonly stageActionRoot?: HTMLElement | null;
  readonly collapsedSettings?: boolean;
  readonly h: CharacterOutputHost;
  readonly binding: CharacterShaperBinding;
  readonly drawer: CharacterShaperDrawerMode;
  readonly onOpenDrawer: (mode: Exclude<CharacterShaperDrawerMode, null>) => void;
  readonly paintActive: boolean;
  readonly onTogglePaint: () => void;
  readonly compact: boolean;
  readonly framing?: CharacterOutputFraming;
  readonly onFramingChange?: (value: CharacterOutputFraming) => void;
  readonly outputTarget?: CharacterShaperOutputTarget;
  readonly projectFile?: CharacterProjectFileControl;
}

export interface CharacterShaperPaintHudProps {
  readonly h: StudioVrmPoserHost;
  readonly onExit: () => void;
}

export interface CharacterShaperViewportHudProps {
  readonly onInsertLtLayers?: StudioLtInsertLayers;
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  readonly compact: boolean;
  /** Touch layouts: reopen the gesture guide from the tool column. */
  readonly onShowGuide?: () => void;
}

export interface CharacterShaperMobileSheetProps {
  readonly state: CharacterShaperUiState["mobileSheet"];
  readonly onStateChange: (state: CharacterShaperUiState["mobileSheet"]) => void;
  readonly title: string;
  readonly header?: ReactNode;
  readonly children: ReactNode;
}
