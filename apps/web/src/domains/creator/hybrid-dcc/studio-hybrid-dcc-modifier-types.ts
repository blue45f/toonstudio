export const STUDIO_HYBRID_DCC_MODIFIER_KINDS = [
  "mirror",
  "array",
  "boolean",
  "solidify",
  "bevel",
  "subdivision",
  "weld",
  "decimate",
  "simple-deform",
] as const;

export type StudioHybridDccModifierKind =
  (typeof STUDIO_HYBRID_DCC_MODIFIER_KINDS)[number];

export type StudioHybridDccModifierMoveDirection = "up" | "down";
export type StudioHybridDccModifierAxis = "x" | "y" | "z";
export type StudioHybridDccModifierBooleanOperation =
  | "union"
  | "difference"
  | "intersection";

interface StudioHybridDccModifierBase {
  readonly id: string;
  readonly enabled: boolean;
  readonly diagnostic?: string | null;
}

export interface StudioHybridDccMirrorModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "mirror";
  readonly axis: StudioHybridDccModifierAxis;
  readonly merge: boolean;
  readonly mergeThreshold: number;
  readonly bisect: boolean;
  readonly clip: boolean;
}

export interface StudioHybridDccArrayModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "array";
  readonly count: number;
  readonly offset: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly mode: "linear" | "radial";
  readonly radialAngleRad?: number;
  readonly realizeInstances: boolean;
  readonly useConstantOffset?: boolean;
  readonly useRelativeOffset?: boolean;
  readonly relativeOffset?: { readonly x: number; readonly y: number; readonly z: number };
}

export interface StudioHybridDccBooleanOperandOption {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface StudioHybridDccBooleanModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "boolean";
  readonly operation: StudioHybridDccModifierBooleanOperation;
  /** Engine adapters may expose a stable object id without leaking mesh payloads into this UI. */
  readonly operandId?: string | null;
  readonly operandOptions?: readonly StudioHybridDccBooleanOperandOption[];
}

export interface StudioHybridDccSolidifyModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "solidify";
  readonly thickness: number;
  readonly evenThickness: boolean;
  readonly rim: boolean;
  readonly offset?: number;
}

export interface StudioHybridDccBevelModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "bevel";
  readonly amount: number;
  readonly segments: number;
  readonly angleLimitRad: number;
  readonly weightInfluence: number;
}

export interface StudioHybridDccSubdivisionModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "subdivision";
  readonly levels: number;
  readonly smooth: boolean;
}

export interface StudioHybridDccWeldModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "weld";
  readonly quantum: number;
}

export interface StudioHybridDccDecimateModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "decimate";
  readonly ratio: number;
}

export type StudioHybridDccSimpleDeformMode = "twist" | "taper" | "stretch";

export interface StudioHybridDccSimpleDeformModifierView
  extends StudioHybridDccModifierBase {
  readonly kind: "simple-deform";
  readonly mode: StudioHybridDccSimpleDeformMode;
  readonly axis: StudioHybridDccModifierAxis;
  readonly angleRad: number;
  readonly factor: number;
}

export type StudioHybridDccModifierView =
  | StudioHybridDccMirrorModifierView
  | StudioHybridDccArrayModifierView
  | StudioHybridDccBooleanModifierView
  | StudioHybridDccSolidifyModifierView
  | StudioHybridDccBevelModifierView
  | StudioHybridDccSubdivisionModifierView
  | StudioHybridDccWeldModifierView
  | StudioHybridDccDecimateModifierView
  | StudioHybridDccSimpleDeformModifierView;

export interface StudioHybridDccModifierStackView {
  readonly modifiers: readonly StudioHybridDccModifierView[];
}

type StudioHybridDccEditableModifierFields<T> = T extends unknown
  ? Partial<Omit<T, "id" | "kind" | "enabled" | "diagnostic" | "operandOptions">>
  : never;

export type StudioHybridDccModifierPatch =
  StudioHybridDccEditableModifierFields<StudioHybridDccModifierView>;

export interface StudioHybridDccModifierInspectorProps {
  readonly stack: StudioHybridDccModifierStackView;
  readonly busy?: boolean;
  readonly error?: string | null;
  readonly className?: string;
  readonly onAdd: (kind: StudioHybridDccModifierKind) => void;
  readonly onToggle: (id: string) => void;
  readonly onMove: (id: string, direction: StudioHybridDccModifierMoveDirection) => void;
  readonly onRemove: (id: string) => void;
  readonly onPatch: (id: string, patch: StudioHybridDccModifierPatch) => void;
  readonly onApply: () => void;
}
