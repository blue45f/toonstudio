export const BRUSH_STUDIO_V5_SCHEMA_VERSION = 5 as const;

export type BrushStudioV5Quality = "draft" | "balanced" | "pro";
export type BrushStudioV5Severity = "error" | "warning" | "info";
export type BrushStudioV5MotionId =
  | "direct"
  | "adaptive-ema"
  | "spring"
  | "google-ink-modeler"
  | "brush-inertia"
  | "lazy-leash";
export type BrushStudioV5StrokeEngineId =
  | "native-webgpu"
  | "perfect-freehand"
  | "google-ink"
  | "libmypaint"
  | "hokusai"
  | "krita"
  | "inkwash"
  | "p5-brush";
export type BrushStudioV5GeometryId =
  | "centerline"
  | "pressure-outline"
  | "google-mesh"
  | "angled-ribbon"
  | "bristle-bundle"
  | "particle-stream"
  | "motif-path";
export type BrushStudioV5TipId =
  | "round-sdf"
  | "chisel-sdf"
  | "grain-stamp"
  | "dual-tip"
  | "bristle-fan"
  | "normal-map-tip"
  | "motif-atlas";
export type BrushStudioV5SurfaceId =
  | "smooth-film"
  | "kent-paper"
  | "watercolor-coldpress"
  | "printmaking-tooth"
  | "linen-canvas"
  | "porous-fiber"
  | "custom-scan";
export type BrushStudioV5MaterialId =
  | "clean-ink"
  | "marker"
  | "graphite"
  | "charcoal"
  | "wax"
  | "watercolor"
  | "living-ink"
  | "gouache"
  | "acrylic"
  | "oil"
  | "particle-paint"
  | "light";
export type BrushStudioV5PigmentId =
  | "rgb"
  | "spectral"
  | "open-km"
  | "pigment-painter-lut"
  | "mixbox"
  | "inkwash-density";
export type BrushStudioV5PhysicsId =
  | "dry-contact"
  | "paper-absorption"
  | "inkwash-flow"
  | "thin-film"
  | "bristle-dynamics"
  | "krita-color-smudge"
  | "pigment-reservoir"
  | "particle-ballistics"
  | "reaction-diffusion"
  | "height-relief";
export type BrushStudioV5PatternId =
  | "none"
  | "dot-tone"
  | "line-tone"
  | "cross-hatch"
  | "fabric-weave"
  | "brick"
  | "foliage"
  | "stitch"
  | "kaleido"
  | "flow-field"
  | "rainbow-flow";
export type BrushStudioV5FinishId =
  | "edge-bloom"
  | "wet-sheen"
  | "relief-lighting"
  | "neon-bloom"
  | "grain-boost"
  | "chroma-fringe";
export type BrushStudioV5PressureTarget =
  | "size"
  | "opacity"
  | "flow"
  | "pigment-load"
  | "wetness";
export type BrushStudioV5TiltTarget =
  | "none"
  | "contact-width"
  | "tip-angle"
  | "bristle-spread"
  | "pattern-rotation";
export type BrushStudioV5SpeedTarget =
  | "none"
  | "opacity"
  | "spacing"
  | "dryness"
  | "particle-tail";
export type BrushStudioV5DwellTarget =
  | "none"
  | "pooling"
  | "height"
  | "emission"
  | "reaction-growth";

export interface BrushStudioV5Option<Id extends string = string> {
  readonly id: Id;
  readonly label: string;
  readonly provider: string;
  readonly description: string;
  readonly cost: number;
  readonly realism: number;
  readonly tags: readonly string[];
}

export interface BrushStudioV5Tuning {
  readonly size: number;
  readonly flow: number;
  readonly grain: number;
  readonly wetness: number;
  readonly viscosity: number;
  readonly scatter: number;
  readonly relief: number;
  readonly patternScale: number;
  readonly stabilization: number;
}

export interface BrushStudioV5SensorMapping {
  readonly pressure: BrushStudioV5PressureTarget;
  readonly tilt: BrushStudioV5TiltTarget;
  readonly speed: BrushStudioV5SpeedTarget;
  readonly dwell: BrushStudioV5DwellTarget;
}

export interface BrushStudioV5Draft {
  readonly schemaVersion: typeof BRUSH_STUDIO_V5_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly quality: BrushStudioV5Quality;
  readonly motionId: BrushStudioV5MotionId;
  readonly strokeEngineId: BrushStudioV5StrokeEngineId;
  readonly geometryId: BrushStudioV5GeometryId;
  readonly tipId: BrushStudioV5TipId;
  readonly surfaceId: BrushStudioV5SurfaceId;
  readonly materialId: BrushStudioV5MaterialId;
  readonly pigmentId: BrushStudioV5PigmentId;
  readonly physicsIds: readonly BrushStudioV5PhysicsId[];
  readonly patternId: BrushStudioV5PatternId;
  readonly finishIds: readonly BrushStudioV5FinishId[];
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly tuning: BrushStudioV5Tuning;
  readonly sensorMapping: BrushStudioV5SensorMapping;
}

export interface BrushStudioV5Issue {
  readonly id: string;
  readonly severity: BrushStudioV5Severity;
  readonly title: string;
  readonly description: string;
}

export interface BrushStudioV5Analysis {
  readonly valid: boolean;
  readonly issues: readonly BrushStudioV5Issue[];
  readonly performanceScore: number;
  readonly realismScore: number;
  readonly uniquenessScore: number;
  readonly complexityScore: number;
  readonly selectedModuleCount: number;
  readonly executionPlan: readonly string[];
}

export interface BrushStudioV5Recipe {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly program: Omit<BrushStudioV5Draft, "id" | "name" | "seed">;
}
