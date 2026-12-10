import { Vector3 } from "three";
import { parseStudioBg3dSectionPlanes, type StudioBg3dSectionPlane, type StudioBg3dSectionVector } from "../contracts/studio-bg3d-section-planes";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

/** 절단면의 외부(-normal)에서 중심을 본다. FOV·투영·거리와 줌을 보존한다. */
export function studioBg3dSectionFrontView(view: StudioBg3dCameraSettings, plane: StudioBg3dSectionPlane): Partial<StudioBg3dCameraSettings> {
  const parsed = parseStudioBg3dSectionPlanes([plane])[0];
  if (!parsed) throw new TypeError("정면으로 볼 단면이 없어요.");
  const normal = new Vector3(...parsed.normal);
  const distance = Math.max(0.01, Math.hypot(...view.position.map((value, axis) => value - view.target[axis])));
  if (!Number.isFinite(distance)) throw new TypeError("현재 카메라 거리를 확인하지 못했어요.");
  const up = Math.abs(normal.y) > 0.999 ? new Vector3(0, 0, -1) : new Vector3(0, 1, 0);
  up.addScaledVector(normal, -up.dot(normal)).normalize();
  const position: [number, number, number] = [parsed.origin[0] - normal.x * distance, parsed.origin[1] - normal.y * distance, parsed.origin[2] - normal.z * distance];
  if (position.some(value => !Number.isFinite(value) || Math.abs(value) > 10000)) throw new TypeError("현재 거리에서는 정면 카메라가 장면 좌표 범위를 벗어나요. 먼저 단면에 가까이 이동해 주세요.");
  return { position, ...(view.twoPointLocked !== undefined ? { twoPointLocked: false } : {}),
    target: [...parsed.origin], up: [up.x, up.y, up.z], lensShift: [0, 0] };
}

export interface StudioBg3dSectionTransformSnapshot {
  readonly planes: readonly StudioBg3dSectionPlane[];
  readonly session: unknown;
  readonly shot: string | undefined;
}
interface TransformHost {
  available(): boolean;
  read(): StudioBg3dSectionTransformSnapshot | null;
  preview(planes: readonly StudioBg3dSectionPlane[] | null): void;
  dragging(value: boolean): void;
  commit(id: string, patch: Pick<StudioBg3dSectionPlane, "origin" | "normal">): string | null;
  report(message: string | null): void;
}
interface Gesture {
  readonly id: string;
  readonly snapshot: StudioBg3dSectionTransformSnapshot;
  readonly key: string;
  latest: StudioBg3dSectionPlane;
  invalid: boolean;
}

/** React props는 읽기 포트다. 실제 외부 카메라 컨트롤의 변경·복원은 한 소유자가 맡는다. */
export class StudioBg3dSectionOrbitLease {
  private owner: { controls: { enabled: boolean }; enabled: boolean } | null = null;
  acquire(controls: { enabled: boolean } | null | undefined): void {
    if (!controls || this.owner) return;
    this.owner = { controls, enabled: controls.enabled }; controls.enabled = false;
  }
  release(current: { enabled: boolean } | null | undefined, allowed: boolean): void {
    const owner = this.owner; this.owner = null;
    if (owner && current === owner.controls) owner.controls.enabled = owner.enabled && allowed;
  }
}

/** 드래그는 정본 밖의 한 미리보기이며 pointerup만 기존 명령 이력에 기록한다. */
export class StudioBg3dSectionTransformController {
  private gesture: Gesture | null = null;
  constructor(private readonly host: TransformHost) {}
  get dragging(): boolean { return this.gesture !== null; }
  available(): boolean { return this.host.available(); }
  private current(gesture: Gesture): boolean {
    const next = this.host.read();
    return this.host.available() && next !== null && next.session === gesture.snapshot.session && next.shot === gesture.snapshot.shot && JSON.stringify(next.planes) === gesture.key;
  }
  begin(id: string): boolean {
    this.cancel();
    const snapshot = this.host.read(), plane = snapshot?.planes.find((item) => item.id === id);
    if (!snapshot || !plane || !this.host.available()) return false;
    this.gesture = { id, snapshot, key: JSON.stringify(snapshot.planes), latest: plane, invalid: false };
    this.host.preview(snapshot.planes); this.host.dragging(true); this.host.report(null); return true;
  }
  update(origin: StudioBg3dSectionVector, normal: StudioBg3dSectionVector): boolean {
    const gesture = this.gesture; if (!gesture) return false;
    if (!this.current(gesture)) { this.cancel(); this.host.report("장면 또는 단면이 바뀌어 조작을 취소했어요."); return false; }
    try {
      const planes = parseStudioBg3dSectionPlanes(gesture.snapshot.planes.map((plane) => plane.id === gesture.id ? { ...plane, origin, normal } : plane));
      const next = planes.find((plane) => plane.id === gesture.id); if (!next) throw new Error("조작할 단면이 없어졌어요.");
      gesture.invalid = false;
      if (JSON.stringify(next) !== JSON.stringify(gesture.latest)) { gesture.latest = next; this.host.preview(planes); }
      return true;
    } catch (cause) {
      gesture.invalid = true; this.host.report(cause instanceof Error ? cause.message : "단면의 위치나 방향이 올바르지 않아요."); return false;
    }
  }
  finish(): boolean {
    const gesture = this.gesture; if (!gesture) return false;
    if (gesture.invalid || !this.current(gesture)) { this.cancel(); return false; }
    this.gesture = null; this.host.preview(null); this.host.dragging(false);
    const error = this.host.commit(gesture.id, { origin: gesture.latest.origin, normal: gesture.latest.normal });
    this.host.report(error); return error === null;
  }
  cancel(): void {
    if (!this.gesture) return;
    this.gesture = null; this.host.preview(null); this.host.dragging(false);
  }
}
