/**
 * Environment checks, serialized deterministic bootstrap import window, and
 * global runtime lock helpers for the p5.brush standalone Worker adapter.
 */

export interface StudioP5BrushStandaloneEnvironment {
  readonly isDedicatedWorkerScope: () => boolean;
  readonly isOffscreenCanvas: (value: unknown) => boolean;
  readonly isWebGl2Context: (value: unknown) => boolean;
}

export interface StudioP5BrushStandaloneAdapterLoaderOptions {
  readonly importStandalone?: () => Promise<unknown>;
  readonly environment?: StudioP5BrushStandaloneEnvironment;
}

export const P5_BRUSH_REQUIRED_FUNCTION_EXPORTS = [
  "load",
  "render",
  "clear",
  "seed",
  "noiseSeed",
  "angleMode",
  "push",
  "pop",
  "translate",
  "box",
  "set",
  "noStroke",
  "noFill",
  "noHatch",
  "noMass",
  "noField",
  "noWash",
  "noClip",
  "fill",
  "fillBleed",
  "fillTexture",
  "wash",
  "listFields",
  "field",
  "refreshField",
  "spline",
  "hatch",
  "hatchStyle",
  "mass",
  "polygon",
] as const;

export const P5_BRUSH_COLOR_PATTERN =
  /^(?:#[0-9a-f]{3,8}|rgba?\([^)]{1,96}\)|[a-z]{1,48})$/iu;

const P5_BRUSH_BOOTSTRAP_SEED = 0x7055_b205;

let globalImportTail: Promise<void> = Promise.resolve();
let globalRuntimeTail: Promise<void> = Promise.resolve();

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function defaultIsDedicatedWorkerScope(): boolean {
  try {
    return typeof document === "undefined"
      && Object.getPrototypeOf(globalThis)?.constructor?.name
        === "DedicatedWorkerGlobalScope";
  } catch {
    return false;
  }
}

function globalConstructor(name: string): (new (...args: never[]) => object) | null {
  const candidate = (globalThis as unknown as Record<string, unknown>)[name];
  return typeof candidate === "function"
    ? candidate as new (...args: never[]) => object
    : null;
}

function defaultIsOffscreenCanvas(value: unknown): boolean {
  const Constructor = globalConstructor("OffscreenCanvas");
  return Constructor !== null && value instanceof Constructor;
}

function defaultIsWebGl2Context(value: unknown): boolean {
  const Constructor = globalConstructor("WebGL2RenderingContext");
  return Constructor !== null && value instanceof Constructor;
}

export const DEFAULT_P5_BRUSH_ENVIRONMENT: StudioP5BrushStandaloneEnvironment = Object.freeze({
  isDedicatedWorkerScope: defaultIsDedicatedWorkerScope,
  isOffscreenCanvas: defaultIsOffscreenCanvas,
  isWebGl2Context: defaultIsWebGl2Context,
});

function deterministicBootstrapRandom(): () => number {
  let state = P5_BRUSH_BOOTSTRAP_SEED >>> 0;
  return () => {
    state = (state + 0x6d2b_79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

/**
 * p5.brush initializes four module-global random/noise generators from
 * Math.random() while its standalone module is evaluated. Request seeding
 * happens later and cannot retroactively normalize any state derived during
 * that evaluation. Dedicated Workers therefore import the module under a
 * short, serialized deterministic entropy window, then restore the host
 * function before returning control to product code.
 */
export async function importWithDeterministicBootstrap(
  operation: () => Promise<unknown>,
): Promise<unknown> {
  let release: (() => void) | undefined;
  const previousImport = globalImportTail;
  globalImportTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previousImport;
  try {
    const previousRandom = Math.random;
    Math.random = deterministicBootstrapRandom();
    try {
      return await operation();
    } finally {
      Math.random = previousRandom;
    }
  } finally {
    release?.();
  }
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException("Procedural artistic render aborted.", "AbortError");
  }
}

export async function withGlobalRuntimeLock<T>(
  signal: AbortSignal,
  operation: () => Promise<T>,
): Promise<T> {
  let release: (() => void) | undefined;
  const previous = globalRuntimeTail;
  globalRuntimeTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    throwIfAborted(signal);
    return await operation();
  } finally {
    release?.();
  }
}
