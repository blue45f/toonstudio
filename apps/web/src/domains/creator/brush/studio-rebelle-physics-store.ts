/**
 * Rebelle 8 Physical Canvas Environment Preferences
 * - Paper gravity tilt vector (tiltXDeg, tiltYDeg, gravityStrength)
 * - Paper drying / re-wet state ("auto" | "dry" | "rewet")
 * - Interactive RealShader / Impasto light direction (azimuthDeg, elevationDeg)
 * - Metallic pigment foil reflectivity preset ("none" | "gold" | "silver" | "emerald" | "rose-gold")
 *
 * Pure zero-React module safe for both UI panels and Worker/renderer paths.
 */
export type StudioWetPaperDryingMode = "auto" | "dry" | "rewet";
export type StudioMetallicFoilId = "none" | "gold" | "silver" | "emerald" | "rose-gold";

export interface StudioMetallicFoilPreset {
  readonly id: Exclude<StudioMetallicFoilId, "none">;
  readonly label: string;
  readonly baseReflectance: readonly [number, number, number];
  readonly iridescenceTint: readonly [number, number, number];
  readonly flakeSparkle: number;
}

export const STUDIO_METALLIC_FOIL_PRESETS: Readonly<
  Record<Exclude<StudioMetallicFoilId, "none">, StudioMetallicFoilPreset>
> = Object.freeze({
  gold: { id: "gold", label: "금박 메탈릭 (24K Gold)", baseReflectance: [0.98, 0.79, 0.27], iridescenceTint: [1.0, 0.91, 0.56], flakeSparkle: 0.85 },
  silver: { id: "silver", label: "은박 메탈릭 (Sterling Silver)", baseReflectance: [0.93, 0.94, 0.96], iridescenceTint: [0.88, 0.95, 1.0], flakeSparkle: 0.9 },
  emerald: { id: "emerald", label: "에메랄드 운모 (Emerald Mica)", baseReflectance: [0.22, 0.78, 0.56], iridescenceTint: [0.58, 1.0, 0.82], flakeSparkle: 0.78 },
  "rose-gold": { id: "rose-gold", label: "로즈골드 박 (Rose Gold)", baseReflectance: [0.94, 0.68, 0.62], iridescenceTint: [1.0, 0.84, 0.78], flakeSparkle: 0.82 },
});

export const DEFAULT_REBELLE_LIGHT_AZIMUTH_DEG = -137 as const;
export const DEFAULT_REBELLE_LIGHT_ELEVATION_DEG = 35 as const;

export interface StudioRebelleEnvironmentState {
  readonly tiltXDeg: number;
  readonly tiltYDeg: number;
  readonly gravityStrength: number;
  readonly dryingMode: StudioWetPaperDryingMode;
  readonly wetPulseCount: number;
  readonly lightAzimuthDeg: number;
  readonly lightElevationDeg: number;
  readonly metallicPigment: StudioMetallicFoilId;
}

export const DEFAULT_STUDIO_REBELLE_ENVIRONMENT: StudioRebelleEnvironmentState = Object.freeze({
  tiltXDeg: 0,
  tiltYDeg: 0,
  gravityStrength: 0.5,
  dryingMode: "auto",
  wetPulseCount: 0,
  lightAzimuthDeg: DEFAULT_REBELLE_LIGHT_AZIMUTH_DEG,
  lightElevationDeg: DEFAULT_REBELLE_LIGHT_ELEVATION_DEG,
  metallicPigment: "none",
});

const METALLIC_VALUES = new Set<StudioMetallicFoilId>(["none", "gold", "silver", "emerald", "rose-gold"]);

function clampRange(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return val < min ? min : val > max ? max : val;
}

let currentEnv: StudioRebelleEnvironmentState = DEFAULT_STUDIO_REBELLE_ENVIRONMENT;
const envListeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of envListeners) listener();
}

export function getStudioRebelleEnvironment(): StudioRebelleEnvironmentState {
  return currentEnv;
}

export function setStudioRebelleEnvironment(
  patch: Partial<Omit<StudioRebelleEnvironmentState, "wetPulseCount">>,
): StudioRebelleEnvironmentState {
  const next: StudioRebelleEnvironmentState = Object.freeze({
    tiltXDeg: Math.round(clampRange(patch.tiltXDeg, -60, 60, currentEnv.tiltXDeg)),
    tiltYDeg: Math.round(clampRange(patch.tiltYDeg, -60, 60, currentEnv.tiltYDeg)),
    gravityStrength: Number(clampRange(patch.gravityStrength, 0, 1, currentEnv.gravityStrength).toFixed(2)),
    dryingMode: patch.dryingMode === "auto" || patch.dryingMode === "dry" || patch.dryingMode === "rewet"
      ? patch.dryingMode
      : currentEnv.dryingMode,
    wetPulseCount: currentEnv.wetPulseCount,
    lightAzimuthDeg: Math.round(clampRange(patch.lightAzimuthDeg, -180, 180, currentEnv.lightAzimuthDeg)),
    lightElevationDeg: Math.round(clampRange(patch.lightElevationDeg, 15, 82, currentEnv.lightElevationDeg)),
    metallicPigment: patch.metallicPigment && METALLIC_VALUES.has(patch.metallicPigment)
      ? patch.metallicPigment
      : currentEnv.metallicPigment,
  });
  if (
    next.tiltXDeg === currentEnv.tiltXDeg
    && next.tiltYDeg === currentEnv.tiltYDeg
    && next.gravityStrength === currentEnv.gravityStrength
    && next.dryingMode === currentEnv.dryingMode
    && next.lightAzimuthDeg === currentEnv.lightAzimuthDeg
    && next.lightElevationDeg === currentEnv.lightElevationDeg
    && next.metallicPigment === currentEnv.metallicPigment
  ) {
    return currentEnv;
  }
  currentEnv = next;
  notifyListeners();
  return currentEnv;
}

export function triggerStudioWetPaperDryPulse(): StudioRebelleEnvironmentState {
  currentEnv = Object.freeze({
    ...currentEnv,
    dryingMode: "dry",
    wetPulseCount: currentEnv.wetPulseCount + 1,
  });
  notifyListeners();
  return currentEnv;
}

export function triggerStudioWetPaperRewetPulse(): StudioRebelleEnvironmentState {
  currentEnv = Object.freeze({
    ...currentEnv,
    dryingMode: "rewet",
    wetPulseCount: currentEnv.wetPulseCount + 1,
  });
  notifyListeners();
  return currentEnv;
}

export function subscribeStudioRebelleEnvironment(listener: () => void): () => void {
  envListeners.add(listener);
  return () => {
    envListeners.delete(listener);
  };
}

export function resetStudioRebelleEnvironmentForTests(): void {
  if (currentEnv === DEFAULT_STUDIO_REBELLE_ENVIRONMENT) return;
  currentEnv = DEFAULT_STUDIO_REBELLE_ENVIRONMENT;
  notifyListeners();
}

/**
 * Converts canvas tilt (deg) & gravity strength into bounded LBM body acceleration `(ax, ay)`.
 */
export function resolveWetPaperGravityAcceleration(
  env: Pick<StudioRebelleEnvironmentState, "tiltXDeg" | "tiltYDeg" | "gravityStrength"> = currentEnv,
): { readonly gravityAx: number; readonly gravityAy: number } {
  if ((env.tiltXDeg === 0 && env.tiltYDeg === 0) || env.gravityStrength <= 0) {
    return { gravityAx: 0, gravityAy: 0 };
  }
  const scale = 0.024 * clampRange(env.gravityStrength, 0, 1, 0.5);
  return {
    gravityAx: scale * Math.sin((env.tiltXDeg * Math.PI) / 180),
    gravityAy: scale * Math.sin((env.tiltYDeg * Math.PI) / 180),
  };
}

/**
 * Computes unit 3D light direction `[lx, ly, lz]` for image-space impasto/real-shader lighting.
 */
export function resolveRebelleLightVector(
  azimuthDeg: number = currentEnv.lightAzimuthDeg,
  elevationDeg: number = currentEnv.lightElevationDeg,
): readonly [number, number, number] {
  const azRad = (clampRange(azimuthDeg, -180, 180, DEFAULT_REBELLE_LIGHT_AZIMUTH_DEG) * Math.PI) / 180;
  const elRad = (clampRange(elevationDeg, 15, 82, DEFAULT_REBELLE_LIGHT_ELEVATION_DEG) * Math.PI) / 180;
  return [
    Math.cos(elRad) * Math.cos(azRad),
    Math.cos(elRad) * Math.sin(azRad),
    Math.sin(elRad),
  ] as const;
}
