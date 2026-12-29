"use no memo";
import { useLayoutEffect, useRef, useState } from "react";
import { Box3, type Camera, type Matrix4, type Object3D, Vector3 } from "three";

import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { resolveStagePreviewCrop, stagePreviewCamera } from "./studio-stage-preview-crop";

interface Place {
  readonly position: readonly number[];
  readonly rotation: readonly number[];
  readonly scale: readonly number[];
  readonly parentId?: string | null;
  readonly visible?: boolean;
}

interface PreviewHost {
  readonly selectedIds: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds: ReadonlySet<string>;
  readonly primitiveById: ReadonlyMap<string, Place>;
  readonly customModelById: ReadonlyMap<string, Place & { readonly modelId: string }>;
  readonly readyCloneIds: ReadonlySet<string>;
  readonly primitiveObjectsRef: { readonly current: ReadonlyMap<string, Object3D> };
  readonly modalDialogRef: { readonly current: HTMLElement | null };
  readonly modalAssetSessionRef: { readonly current: { readonly epoch: number } | null };
  readonly captureInFlightRef: { readonly current: boolean };
  readonly captureRef: { readonly current: { readonly camera: Camera | null } };
}

// 궤도 조작기가 정지한 구도를 한 번 더 계산할 때의 반올림 오차는 이동으로 취급하지 않는다.
function stillCamera(current: Matrix4, initial: Matrix4) {
  return current.elements.every((value, index) => Math.abs(value - initial.elements[index]) <= 1e-9);
}

function selection(h: PreviewHost) {
  if (h.selectedIds.size !== 1) return null;
  const id = h.selectedIds.values().next().value;
  if (!id || !h.effectivelyVisibleLayerIds.has(id)) return null;
  const model = h.customModelById.get(id);
  const item = model ?? h.primitiveById.get(id);
  if (!item || item.visible === false || (model && !h.readyCloneIds.has(id))) return null;
  // 색과 재질을 바꿔도 같은 위치를 살펴본다. 이동·배역 교체 후에는 이전 영역을 재사용하지 않는다.
  return { id, stamp: JSON.stringify([id, model?.modelId, item.parentId, item.position, item.rotation, item.scale]) };
}

type PreviewTarget = NonNullable<ReturnType<typeof selection>>;
interface Inspection {
  readonly stamp: string;
  readonly session: PreviewHost["modalAssetSessionRef"]["current"];
  readonly render?: (camera: Camera) => Camera | null;
}

/** 꼭짓점은 열 때 한 번만 읽고, 표시용 사본만 확대한다. 카메라 이력과 출력용 어댑터는 건드리지 않는다. */
export function useStageSelectionPreview(h: PreviewHost, enabled: boolean) {
  const target = enabled ? selection(h) : null;
  const { modalDialogRef } = h;
  const [request, setRequest] = useState<Inspection | null>(null);
  const current = useRef<Inspection | null>(null);
  const shown = request && target?.stamp === request.stamp && request.session === h.modalAssetSessionRef.current
    ? request : null;

  useLayoutEffect(() => {
    if (request && !shown) setRequest(null);
    current.current = shown;
    if (!shown) return;
    function exit(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // 하위 편집기와 메뉴가 먼저 닫힌다. 일반 입력에서는 문서 캡처가 편집기 전체를 닫기 전에 처리한다.
      const scope = event.target instanceof Element && event.target.closest(
        '[role="dialog"],[role="alertdialog"],[role="menu"],[aria-modal="true"],[data-studio-escape-scope="true"]',
      );
      if (scope && scope !== modalDialogRef.current) return;
      event.stopPropagation();
      if (event.isComposing) return;
      event.preventDefault();
      setRequest(null);
    }
    window.addEventListener("keydown", exit, true);
    return () => {
      current.current = null;
      window.removeEventListener("keydown", exit, true);
    };
  }, [request, shown, modalDialogRef]);

  function inspect({ id, stamp }: PreviewTarget): Inspection {
    const session = h.modalAssetSessionRef.current;
    const camera = h.captureRef.current.camera;
    const root = h.primitiveObjectsRef.current.get(id);
    const measured = root && camera && !h.captureInFlightRef.current
      ? readStudioBg3dObjectWorldBounds(root, { visibleOnly: true }) : null;
    if (!measured || !camera || !root) return { stamp, session };
    const bounds = new Box3(new Vector3(...measured.min), new Vector3(...measured.max));
    const initial = resolveStagePreviewCrop(camera, bounds);
    if (!initial) return { stamp, session };

    const world = camera.matrixWorld.clone();
    const projection = camera.projectionMatrix.clone();
    const placement = root.matrixWorld.clone();
    let crop = initial;
    const view: Inspection = {
      stamp, session,
      render(source) {
        if (current.current !== view || h.captureInFlightRef.current) return null;
        if (h.modalAssetSessionRef.current !== session || source !== camera || !stillCamera(source.matrixWorld, world)
          || h.primitiveObjectsRef.current.get(id) !== root || !root.matrixWorld.equals(placement)) {
          setRequest(value => value === view ? null : value);
          return null;
        }
        if (!source.projectionMatrix.equals(projection)) {
          const adjusted = resolveStagePreviewCrop(source, bounds);
          if (!adjusted) {
            setRequest(value => value === view ? null : value);
            return null;
          }
          projection.copy(source.projectionMatrix);
          crop = adjusted;
        }
        return stagePreviewCamera(source, crop);
      },
    };
    return view;
  }

  return {
    available: Boolean(target),
    active: Boolean(shown?.render),
    unavailable: Boolean(shown && !shown.render),
    render: shown?.render,
    toggle() {
      setRequest(shown?.render || !target ? null : inspect(target));
    },
  };
}
