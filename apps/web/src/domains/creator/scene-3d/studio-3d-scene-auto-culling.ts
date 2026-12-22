/**
 * Studio 3D Architectural Scene Auto-Culling & Time-of-Day Atmosphere Swapper
 *
 * - Camera line-of-sight obstruction auto-culling (automatically hides ceilings and front walls blocking the camera)
 * - WebGPU Compute Hi-Z/Frustum + Rust WASM64 3D SAH Flat-BVH Indirect culling integration
 * - 5 Time-of-Day Atmosphere & Lighting presets (Noon Sun, Sunset Golden Hour, Blue Hour Dusk, Cyberpunk Neon Night, Eerie Mist)
 * - Dynamic architectural components (doors, windows open/close interpolation)
 */

import {
  StudioBg3dGpuVisibilityCuller,
  type StudioBg3dSceneBvhHandle,
  type StudioBg3dSceneBvhRaycastResult,
  type StudioBg3dVisibilityCullOptions,
  type StudioBg3dVisibilityCullResult,
  type StudioBg3dVisibilityObject,
} from "../bg3d/studio-bg3d-gpu-visibility-culler";
import { getReadyScene3dWasmKernel, type Scene3dWasmKernel } from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

export type TimeOfDayPreset =
  | "noon-clear-sky"
  | "golden-hour-sunset"
  | "blue-hour-dusk"
  | "cyberpunk-neon-night"
  | "eerie-fog-mist";

export type ArchitecturalComponentRole =
  | "ceiling"
  | "wall-front"
  | "wall-back"
  | "wall-left"
  | "wall-right"
  | "floor"
  | "door-dynamic"
  | "window-dynamic"
  | "pillar";

export interface ArchitecturalElement {
  readonly id: string;
  readonly role: ArchitecturalComponentRole;
  readonly boundingBox: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
  readonly normal: readonly [number, number, number]; // outward normal
  readonly isOpenable?: boolean;
  readonly openAngleDeg?: number; // 0 (closed) to 90 (fully open)
}

export interface AtmosphereLightingProfile {
  readonly sunAltitudeDeg: number;
  readonly sunAzimuthDeg: number;
  readonly sunColorHex: string;
  readonly sunIntensity: number;
  readonly ambientColorHex: string;
  readonly ambientIntensity: number;
  readonly skyHorizonColorHex: string;
  readonly shadowSoftness: number;
  readonly fogDensity: number;
}

export class Studio3DSceneAutoCulling {
  private timeOfDay: TimeOfDayPreset = "noon-clear-sky";
  private autoCullFrontObstructions = true;
  private elements: Map<string, ArchitecturalElement> = new Map();
  private readonly visibilityCuller = new StudioBg3dGpuVisibilityCuller();
  private cachedBvh: StudioBg3dSceneBvhHandle | null = null;
  private cachedBvhKernel: Scene3dWasmKernel | null = null;

  constructor(initialTimeOfDay: TimeOfDayPreset = "noon-clear-sky") {
    this.timeOfDay = initialTimeOfDay;
  }

  public getTimeOfDay(): TimeOfDayPreset {
    return this.timeOfDay;
  }

  public setTimeOfDay(preset: TimeOfDayPreset): void {
    this.timeOfDay = preset;
  }

  public isAutoCullEnabled(): boolean {
    return this.autoCullFrontObstructions;
  }

  public setAutoCull(enabled: boolean): void {
    this.autoCullFrontObstructions = enabled;
  }

  public registerElement(element: ArchitecturalElement): void {
    this.elements.set(element.id, element);
    this.cachedBvh = null;
  }

  public unregisterElement(id: string): void {
    this.elements.delete(id);
    this.cachedBvh = null;
  }

  public getElements(): readonly ArchitecturalElement[] {
    return Array.from(this.elements.values());
  }

  /**
   * Resolves exact sun angle, colors, and shadows for the selected time-of-day.
   */
  public evaluateAtmosphereLighting(preset: TimeOfDayPreset = this.timeOfDay): AtmosphereLightingProfile {
    switch (preset) {
      case "noon-clear-sky":
        return {
          sunAltitudeDeg: 72,
          sunAzimuthDeg: 145,
          sunColorHex: "#fffbeb",
          sunIntensity: 1.3,
          ambientColorHex: "#93c5fd",
          ambientIntensity: 0.45,
          skyHorizonColorHex: "#60a5fa",
          shadowSoftness: 0.15,
          fogDensity: 0.002,
        };
      case "golden-hour-sunset":
        return {
          sunAltitudeDeg: 14,
          sunAzimuthDeg: 250,
          sunColorHex: "#ff7a00",
          sunIntensity: 1.6,
          ambientColorHex: "#831843",
          ambientIntensity: 0.35,
          skyHorizonColorHex: "#c026d3",
          shadowSoftness: 0.65,
          fogDensity: 0.008,
        };
      case "blue-hour-dusk":
        return {
          sunAltitudeDeg: -6,
          sunAzimuthDeg: 280,
          sunColorHex: "#3b82f6",
          sunIntensity: 0.3,
          ambientColorHex: "#1e1b4b",
          ambientIntensity: 0.5,
          skyHorizonColorHex: "#1e293b",
          shadowSoftness: 0.85,
          fogDensity: 0.015,
        };
      case "cyberpunk-neon-night":
        return {
          sunAltitudeDeg: -35,
          sunAzimuthDeg: 0,
          sunColorHex: "#06b6d4",
          sunIntensity: 0.2,
          ambientColorHex: "#4c0519",
          ambientIntensity: 0.6,
          skyHorizonColorHex: "#09090b",
          shadowSoftness: 0.4,
          fogDensity: 0.02,
        };
      case "eerie-fog-mist":
        return {
          sunAltitudeDeg: 25,
          sunAzimuthDeg: 90,
          sunColorHex: "#cbd5e1",
          sunIntensity: 0.5,
          ambientColorHex: "#475569",
          ambientIntensity: 0.8,
          skyHorizonColorHex: "#94a3b8",
          shadowSoftness: 0.95,
          fogDensity: 0.075,
        };
    }
  }

  private toVisibilityObjects(): StudioBg3dVisibilityObject[] {
    const out: StudioBg3dVisibilityObject[] = [];
    let index = 0;
    for (const el of this.elements.values()) {
      out.push({
        id: el.id,
        instanceId: index,
        boundsMin: el.boundingBox.min,
        boundsMax: el.boundingBox.max,
        normal: el.normal,
        archRole: el.role,
        materialGroupId: 0,
        indexCount: 36,
        instanceCount: 1,
        firstIndex: 0,
        baseVertex: 0,
        firstInstance: index,
      });
      index += 1;
    }
    return out;
  }

  private buildAllInclusiveViewProj(objects: readonly StudioBg3dVisibilityObject[]): Float32Array | null {
    let maxAbs = 1;
    for (const obj of objects) {
      for (let a = 0; a < 3; a += 1) {
        const lo = obj.boundsMin[a]!;
        const hi = obj.boundsMax[a]!;
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
        maxAbs = Math.max(maxAbs, Math.abs(lo), Math.abs(hi));
      }
    }
    const s = 0.5 / (maxAbs + 10);
    return new Float32Array([
      s, 0, 0, 0,
      0, s, 0, 0,
      0, 0, s, 0,
      0, 0, 0, 1,
    ]);
  }

  /**
   * Evaluates component visibility based on camera position and view target.
   * Auto-hides ceilings or walls positioned between camera and target.
   * Uses the ready Rust WASM64 kernel when available, otherwise runs the deterministic TS path.
   */
  public evaluateComponentVisibility(
    cameraPos: readonly [number, number, number],
    targetPos: readonly [number, number, number],
  ): Map<string, { readonly isVisible: boolean; readonly opacity: number }> {
    const readyKernel = getReadyScene3dWasmKernel();
    if (readyKernel && this.elements.size > 0) {
      const objects = this.toVisibilityObjects();
      const viewProj = this.buildAllInclusiveViewProj(objects);
      if (viewProj) {
        const cull = this.visibilityCuller.cullSync(objects, {
          viewProjectionMatrix: viewProj,
          cameraPosition: cameraPos,
          targetPosition: targetPos,
          autoCutaway: this.autoCullFrontObstructions,
          cutawayOpacity: 0.0,
          ndcDepthZeroToOne: false,
          requestedBackend: "wasm64-bvh",
          kernel: readyKernel,
        });
        if (cull.status === "ok") {
          const accelerated = new Map<string, { readonly isVisible: boolean; readonly opacity: number }>();
          for (const [id, entry] of cull.visibilityById.entries()) {
            accelerated.set(id, { isVisible: entry.isVisible, opacity: entry.opacity });
          }
          return accelerated;
        }
      }
    }

    const results = new Map<string, { isVisible: boolean; opacity: number }>();

    const camX = cameraPos[0];
    const camY = cameraPos[1];
    const camZ = cameraPos[2];

    const tarX = targetPos[0];
    const tarY = targetPos[1];
    const tarZ = targetPos[2];

    const viewDirX = tarX - camX;
    const viewDirZ = tarZ - camZ;

    for (const [id, el] of this.elements.entries()) {
      if (!this.autoCullFrontObstructions) {
        results.set(id, { isVisible: true, opacity: 1.0 });
        continue;
      }

      // If camera is above ceiling, cull ceiling so user can see inside
      if (el.role === "ceiling") {
        const ceilingY = (el.boundingBox.min[1] + el.boundingBox.max[1]) / 2;
        if (camY > ceilingY && tarY <= ceilingY) {
          results.set(id, { isVisible: false, opacity: 0.0 });
          continue;
        }
      }

      // Check wall facing direction vs view vector
      // A wall facing towards the camera from between camera and target obstructs the view
      const wallCenterX = (el.boundingBox.min[0] + el.boundingBox.max[0]) / 2;
      const wallCenterZ = (el.boundingBox.min[2] + el.boundingBox.max[2]) / 2;

      const toWallX = wallCenterX - camX;
      const toWallZ = wallCenterZ - camZ;
      const dot = toWallX * viewDirX + toWallZ * viewDirZ;

      // Normal dot product with view vector
      const normalDot = el.normal[0] * viewDirX + el.normal[2] * viewDirZ;

      if (dot > 0 && normalDot > 0 && (el.role === "wall-front" || el.role === "wall-left" || el.role === "wall-right")) {
        // Wall is between camera and target and facing away from camera (back-culling the obstructing front wall)
        results.set(id, { isVisible: false, opacity: 0.0 });
      } else {
        results.set(id, { isVisible: true, opacity: 1.0 });
      }
    }

    return results;
  }

  /** 6평면 절두체 + 시선 가림벽 Cutaway + 4단 LOD + 20바이트 DrawIndexedIndirect 동기 컬링. */
  public evaluateFrustumVisibility(
    options: Omit<StudioBg3dVisibilityCullOptions, "device" | "requestedBackend" | "autoCutaway"> & {
      readonly autoCutaway?: boolean;
      readonly requestedBackend?: "wasm64-bvh" | "ts-reference" | "auto";
    },
  ): StudioBg3dVisibilityCullResult {
    return this.visibilityCuller.cullSync(this.toVisibilityObjects(), {
      ...options,
      autoCutaway: options.autoCutaway ?? this.autoCullFrontObstructions,
    });
  }

  /** WebGPU Compute Hi-Z/절두체 또는 WASM64 BVH 비동기 가시성 컬링. */
  public evaluateGpuVisibilityAsync(
    options: Omit<StudioBg3dVisibilityCullOptions, "autoCutaway"> & { readonly autoCutaway?: boolean },
  ): Promise<StudioBg3dVisibilityCullResult> {
    return this.visibilityCuller.cullAsync(this.toVisibilityObjects(), {
      ...options,
      autoCutaway: options.autoCutaway ?? this.autoCullFrontObstructions,
    });
  }

  /** 등록된 건축 요소에 대해 3D SAH Flat-BVH를 구축·캐시해 광선 교차 후보를 반환한다. */
  public raycastElementsBvh(
    rayOrigin: readonly [number, number, number],
    rayDir: readonly [number, number, number],
    options: {
      readonly tMin?: number;
      readonly tMax?: number;
      readonly maxHits?: number;
      readonly requestedBackend?: "wasm64-bvh" | "ts-reference" | "auto";
      readonly kernel?: Scene3dWasmKernel | null;
    } = {},
  ): StudioBg3dSceneBvhRaycastResult {
    const activeKernel = options.kernel ?? getReadyScene3dWasmKernel();
    const wantBackend = options.requestedBackend === "ts-reference"
      ? "ts-reference"
      : options.requestedBackend === "wasm64-bvh"
        ? "wasm64-bvh"
        : activeKernel ? "wasm64-bvh" : "ts-reference";
    if (!this.cachedBvh || this.cachedBvh.backend !== wantBackend || this.cachedBvhKernel !== activeKernel) {
      this.cachedBvh = this.visibilityCuller.buildSceneBvh(this.toVisibilityObjects(), {
        requestedBackend: wantBackend,
        kernel: activeKernel,
      });
      this.cachedBvhKernel = activeKernel;
    }
    return this.visibilityCuller.raycastSceneBvh(this.cachedBvh, rayOrigin, rayDir, {
      tMin: options.tMin,
      tMax: options.tMax,
      maxHits: options.maxHits,
      kernel: activeKernel,
    });
  }
}
