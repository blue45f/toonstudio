/** SKP 배치의 안정 식별자와 원본 속성. 이름·GUID가 중복돼도 트리 경로는 겹치지 않는다. */
import type { Object3D } from "three";

export const STUDIO_BG3D_SKP_NODE_SOURCE_KEY = "toonstudioSkpNodeSource";
const guardedObjects = new WeakSet<Object3D>();

export interface StudioBg3dSkpNodeSource {
  readonly version: 1;
  readonly path: string;
  readonly definitionName: string;
  readonly guid: string;
  readonly tag: string;
  readonly hidden: boolean;
  readonly properties: Readonly<Record<string, string>>;
}

export function isStudioBg3dSkpDataRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function stringMap(value: unknown): value is Record<string, string> {
  if (!isStudioBg3dSkpDataRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= 256 && entries.every(([key, entry]) =>
    key.length <= 256 && typeof entry === "string" && entry.length <= 16_384
    && key !== "__proto__" && key !== "constructor" && key !== "prototype");
}

export function parseStudioBg3dSkpNodeSource(value: unknown): StudioBg3dSkpNodeSource | null {
  if (!isStudioBg3dSkpDataRecord(value) || value.version !== 1
    || Object.keys(value).length !== 7
    || typeof value.path !== "string" || !/^0(?:\.[0-9]{1,6}){0,128}$/u.test(value.path)
    || typeof value.definitionName !== "string" || value.definitionName.length > 1024
    || typeof value.guid !== "string" || value.guid.length > 256
    || typeof value.tag !== "string" || value.tag.length > 1024
    || typeof value.hidden !== "boolean" || !stringMap(value.properties)) return null;
  return {
    version: 1, path: value.path, definitionName: value.definitionName,
    guid: value.guid, tag: value.tag, hidden: value.hidden,
    properties: Object.fromEntries(Object.entries(value.properties)),
  };
}

/** 캐시 또는 편집 클론을 만들 때 원본 숨김 상태를 복원한다. 재질·형상은 변경하지 않는다. */
export function restoreStudioBg3dSkpNodeVisibility(root: Object3D): void {
  let sourced = false;
  root.traverse((node) => {
    const source = parseStudioBg3dSkpNodeSource(node.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY]);
    if (source) { node.visible = !source.hidden; sourced = true; }
  });
  if (!sourced) return;
  // Three Raycaster는 visible을 검사하지 않는다. 숨긴 하위 메시가 앞쪽 hit를 차지하지 않게 한다.
  root.traverse((node) => {
    if (guardedObjects.has(node)) return;
    const raycast = node.raycast;
    node.raycast = function (this: Object3D, raycaster, intersections) {
      if (!this.visible) return;
      for (let ancestor: Object3D | null = this.parent; ancestor; ancestor = ancestor.parent) {
        if (!ancestor.visible) return;
      }
      raycast.call(this, raycaster, intersections);
    };
    guardedObjects.add(node);
  });
}
