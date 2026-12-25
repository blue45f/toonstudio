/**
 * Embind disposal scope and NURBS surface tessellation helpers for `studio-rhino3dm-nurbs.ts`.
 */

import {
  createStudioEditableMeshFromPolygons,
  type StudioEditableMesh,
  type StudioMeshVec3,
} from "../studio-editable-half-edge-mesh";

export type RhinoEmbindObject = {
  readonly constructor?: { readonly name?: string };
};

export type RhinoDisposalObserver = (
  object: RhinoEmbindObject,
  constructorName: string,
) => void;

let rhinoDisposalObserverForTests: RhinoDisposalObserver | null = null;

/** Test-only observer for proving that real Embind destructors ran. */
export function observeStudioRhino3dmDisposalsForTests(
  observer: RhinoDisposalObserver,
): () => void {
  const previous = rhinoDisposalObserverForTests;
  rhinoDisposalObserverForTests = observer;
  return () => {
    if (rhinoDisposalObserverForTests === observer) {
      rhinoDisposalObserverForTests = previous;
    }
  };
}

function findRhinoEmbindHandle(
  object: RhinoEmbindObject,
): { destroy: () => void; isDeleted: () => boolean } | null {
  // File3dm tables bind a domain `delete(id)` method that shadows Embind's
  // zero-argument destructor, and ModelComponent has its own isDeleted getter.
  // Only a prototype with both actual Embind handle methods is safe.
  let prototype: object | null = object;
  while (prototype) {
    const ownDelete = Object.getOwnPropertyDescriptor(prototype, "delete")?.value;
    const ownIsDeleted = Object.getOwnPropertyDescriptor(prototype, "isDeleted")?.value;
    if (typeof ownDelete === "function" && typeof ownIsDeleted === "function") {
      return { destroy: ownDelete as () => void, isDeleted: ownIsDeleted as () => boolean };
    }
    prototype = Object.getPrototypeOf(prototype) as object | null;
  }
  return null;
}

function disposeRhinoEmbindObject(candidate: unknown): void {
  if ((typeof candidate !== "object" && typeof candidate !== "function") || !candidate) {
    return;
  }
  const object = candidate as RhinoEmbindObject;
  const handle = findRhinoEmbindHandle(object);
  if (!handle) return;
  try {
    if (handle.isDeleted.call(object)) return;
    handle.destroy.call(object);
  } catch {
    // Cleanup must not hide the operation's result or original exception.
    return;
  }
  rhinoDisposalObserverForTests?.(
    object,
    object.constructor?.name ?? "unknown-rhino-embind-object",
  );
}

export class RhinoEmbindScope {
  readonly #owned: unknown[] = [];

  own<T>(object: T): T {
    if (object) this.#owned.push(object);
    return object;
  }

  dispose(): void {
    const disposed = new Set<unknown>();
    for (let i = this.#owned.length - 1; i >= 0; i -= 1) {
      const object = this.#owned[i];
      if (!object || disposed.has(object)) continue;
      disposed.add(object);
      disposeRhinoEmbindObject(object);
    }
    this.#owned.length = 0;
  }
}

function v(x: number, y: number, z: number): StudioMeshVec3 {
  return { x, y, z };
}

export function soupToMesh(positions: number[], faces: number[][]): StudioEditableMesh {
  const verts: StudioMeshVec3[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    verts.push(v(positions[i]!, positions[i + 1]!, positions[i + 2]!));
  }
  return createStudioEditableMeshFromPolygons(verts, faces);
}

export function asVec3(p: unknown): [number, number, number] {
  if (Array.isArray(p)) {
    return [Number(p[0] ?? 0), Number(p[1] ?? 0), Number(p[2] ?? 0)];
  }
  if (p && typeof p === "object") {
    const o = p as Record<string | number, number>;
    return [
      Number(o[0] ?? o.X ?? o.x ?? 0),
      Number(o[1] ?? o.Y ?? o.y ?? 0),
      Number(o[2] ?? o.Z ?? o.z ?? 0),
    ];
  }
  return [0, 0, 0];
}

export function rhinoPoint(
  [X, Y, Z]: readonly [number, number, number],
): { X: number; Y: number; Z: number } {
  return { X, Y, Z };
}

export function readRhinoInterval(interval: unknown): [number, number] | null {
  if (!interval || typeof interval !== "object") return null;
  const { T0, T1 } = interval as { T0?: unknown; T1?: unknown };
  return typeof T0 === "number" && Number.isFinite(T0) && typeof T1 === "number" && Number.isFinite(T1) && T0 < T1
    ? [T0, T1] : null;
}

export function domainOf(curve: { readonly domain?: unknown }): [number, number] {
  return readRhinoInterval(curve.domain) ?? [0, 1];
}

export function surfaceDomain(
  surface: { domain?: (dir: number) => unknown },
  dir: number,
  fallback: [number, number],
): [number, number] {
  try {
    return readRhinoInterval(surface.domain?.(dir)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function tessellateNurbsSurface(
  surface: {
    pointAt: (u: number, v: number) => unknown;
    normalAt?: (u: number, v: number) => unknown;
    degree?: (dir: number) => number;
    domain?: (dir: number) => unknown;
  },
  uCount: number,
  vCount: number,
  domainU: [number, number],
  domainV: [number, number],
): {
  mesh: StudioEditableMesh;
  normals: [number, number, number][];
  degreeU: number;
  degreeV: number;
} {
  const positions: number[] = [];
  const normals: [number, number, number][] = [];
  const faces: number[][] = [];
  const uN = Math.max(3, Math.trunc(uCount));
  const vN = Math.max(3, Math.trunc(vCount));
  let usedOpenNurbsPoint = 0;
  for (let ui = 0; ui <= uN; ui += 1) {
    for (let vi = 0; vi <= vN; vi += 1) {
      const u = domainU[0] + (domainU[1] - domainU[0]) * (ui / uN);
      const vv = domainV[0] + (domainV[1] - domainV[0]) * (vi / vN);
      const p = asVec3(surface.pointAt(u, vv));
      if (Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])) {
        usedOpenNurbsPoint += 1;
      }
      positions.push(p[0], p[1], p[2]);
      if (typeof surface.normalAt === "function") {
        try {
          normals.push(asVec3(surface.normalAt(u, vv)));
        } catch {
          normals.push([0, 1, 0]);
        }
      } else {
        normals.push([0, 1, 0]);
      }
    }
  }
  if (usedOpenNurbsPoint < (uN + 1) * (vN + 1) * 0.9) {
    throw new Error("NurbsSurface.pointAt produced insufficient openNURBS samples");
  }
  const stride = vN + 1;
  for (let ui = 0; ui < uN; ui += 1) {
    for (let vi = 0; vi < vN; vi += 1) {
      const i0 = ui * stride + vi;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      faces.push([i0, i2, i1], [i1, i2, i3]);
    }
  }
  const degreeU = typeof surface.degree === "function" ? Number(surface.degree(0) ?? 0) : 0;
  const degreeV = typeof surface.degree === "function" ? Number(surface.degree(1) ?? 0) : 0;
  return {
    mesh: soupToMesh(positions, faces),
    normals,
    degreeU,
    degreeV,
  };
}
