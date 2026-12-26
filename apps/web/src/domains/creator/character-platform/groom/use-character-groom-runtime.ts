import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Object3D, Scene, type Matrix4 } from "three";

import type { CharacterGroomThreeRuntime, CharacterGroomRenderOptions } from "./character-groom-three-runtime";
import { characterGroomHeadMatrix } from "./character-groom-head-matrix";
import { measureStudioVrmHeadFit } from "../../vrm/studio-vrm-head-measure";
import { isStudioVrmCustomPart } from "../../vrm/studio-vrm-authored-attachment";

import type { VRM } from "@pixiv/three-vrm";
import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

export interface CharacterGroomRuntimeState {
  readonly supported: boolean;
  readonly reason: string | null;
  readonly status: "idle" | "building" | "ready" | "error";
  readonly error: string | null;
  readonly guideCount: number;
  readonly triangleCount: number;
  readonly skippedGuideCount: number;
  readonly notices?: readonly string[];
  readonly attachedGuideIds?: readonly string[];
  readonly readGuideHeadFit?: () => StudioVrmHeadFit;
  readonly retry: () => void;
}

function headBone(h: StudioVrmPoserHost): Object3D | null {
  const vrm: unknown = h.vrm;
  if (typeof vrm !== "object" || vrm === null) return null;
  const humanoid: unknown = Reflect.get(vrm, "humanoid");
  if (typeof humanoid !== "object" || humanoid === null) return null;
  const getter: unknown = Reflect.get(humanoid, "getRawBoneNode");
  if (typeof getter !== "function") return null;
  const head: unknown = Reflect.apply(getter, humanoid, ["head"]);
  return head instanceof Object3D ? head : null;
}

export function useCharacterGroomRuntime({ h, document, modelKey, originalHairMaterial, enabled = true }: {
  readonly h: StudioVrmPoserHost;
  readonly document: CharacterDocumentV3;
  readonly modelKey: string;
  readonly originalHairMaterial?: CharacterGroomRenderOptions["originalHairMaterial"];
  readonly enabled?: boolean;
}): CharacterGroomRuntimeState {
  const head = h.status === "ready" ? headBone(h) : null;
  const model: VRM | null = h.vrm ?? null;
  const normalizedHead = model?.humanoid?.getNormalizedBoneNode?.("head") ?? null;
  // 새 가이드를 만드는 순간에만 현재 모델의 두상을 재고 같은 모델에서는 재사용한다.
  const readGuideHeadFit = useMemo(() => {
    if (!model || !head || !normalizedHead) return undefined;
    let fit: StudioVrmHeadFit | undefined;
    return () => fit ??= measureStudioVrmHeadFit(model, normalizedHead, { skip: isStudioVrmCustomPart }).fit;
  }, [model, head, normalizedHead]);
  const [retryRevision, setRetryRevision] = useState(0);
  // 피부나 옷의 외곽선만 조절하는 동안에는 머리카락 메시와 두피 연결을 그대로 둔다.
  const materialOverrides = useMemo(() => document.look.materialOverrides.some((override) =>
    document.groom.groups.some((group) => group.materialId === override.materialId))
    ? document.look.materialOverrides : undefined, [document.groom, document.look.materialOverrides]);
  const input = useMemo(() => ({
    groom: document.groom, topologyRevision: document.topology.revision,
    color: document.look.colors.hairBase, originalHairMaterial, materialOverrides,
    head, modelKey, enabled, retryRevision, sceneGeneration: h.captureSceneGeneration, model: h.vrm,
  }), [document.groom, document.topology.revision, document.look.colors.hairBase, materialOverrides,
    head, modelKey, enabled, retryRevision, h.captureSceneGeneration, h.vrm, originalHairMaterial]);
  type RuntimeView = Omit<CharacterGroomRuntimeState, "retry" | "supported" | "reason">;
  const [rendered, setRendered] = useState<{ readonly input: typeof input; readonly state: RuntimeView } | null>(null);
  const runtimeRef = useRef<CharacterGroomThreeRuntime | null>(null);
  const invalidateRef = h.texturePaintInvalidateRef;
  useEffect(() => {
    if (!head || !enabled) return;
    return () => {
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
    };
  }, [head, enabled, invalidateRef]);
  useEffect(() => {
    if (!head || !enabled) return;
    const captureScene: unknown = h.captureRef?.current?.scene;
    const scene = captureScene instanceof Scene ? captureScene : null;
    const modelRoot = h.vrm?.scene;
    // 불러오는 동안 모델을 뗐다 다시 붙이면 마지막 요청만 머리에 메시를 올린다.
    let generation = 0;
    const clear = () => {
      generation++;
      runtimeRef.current?.clear();
      setRendered({ input, state: { status: "idle", error: null, guideCount: 0, triangleCount: 0, skippedGuideCount: 0 } });
    };
    const render = async () => {
      if (scene && modelRoot && scene.getObjectById(modelRoot.id) !== modelRoot) {
        clear();
        return;
      }
      const request = ++generation;
      if (!document.groom.groups.some(group => group.visible && group.guides.length)) {
        runtimeRef.current?.clear();
        setRendered({ input, state: {
          status: "ready", error: null, guideCount: 0, triangleCount: 0, skippedGuideCount: 0, notices: [], attachedGuideIds: [],
        } });
        return;
      }
      setRendered({ input, state: { status: "building", error: null, guideCount: 0, triangleCount: 0, skippedGuideCount: 0 } });
      try {
        let runtime = runtimeRef.current;
        if (!runtime) {
          const { CharacterGroomThreeRuntime } = await import("./character-groom-three-runtime");
          if (request !== generation) return;
          runtime = new CharacterGroomThreeRuntime(head, () => invalidateRef?.current?.());
          runtimeRef.current = runtime;
        }
        let anatomicalToRawHead: Matrix4 | undefined;
        if (normalizedHead && readGuideHeadFit && document.groom.groups.some((group) => group.guides.some((guide) => guide.coordinateSpace === "anatomical-head"))) {
          anatomicalToRawHead = characterGroomHeadMatrix(head, normalizedHead, readGuideHeadFit().frontSign);
        }
        const result = await runtime.update(document.groom, document.topology.revision, document.look.colors.hairBase ?? "#32251f", {
          anatomicalToRawHead, originalHairMaterial: document.look.colors.hairBase ? undefined : originalHairMaterial,
          ...(scene ? { surface: { scene, modelKey } } : {}), materialOverrides,
          onSurfaceInvalidated: (guideId, notice) => {
            queueMicrotask(() => {
              if (request !== generation) return;
              setRendered((previous) => previous?.input !== input ? previous : {
                input, state: {
                  ...previous.state, guideCount: Math.max(0, previous.state.guideCount - 1),
                  skippedGuideCount: previous.state.skippedGuideCount + 1,
                  attachedGuideIds: previous.state.attachedGuideIds?.filter((id) => id !== guideId),
                  notices: [...new Set([...(previous.state.notices ?? []), notice])],
                },
              });
            });
          },
        });
        if (request === generation && result.status === "ready") setRendered({ input, state: { ...result, status: "ready", error: null } });
      } catch (error: unknown) {
        if (request === generation) setRendered({ input, state: {
          status: "error", error: error instanceof Error ? error.message : "헤어 메시를 생성하지 못했어요.",
          guideCount: 0, triangleCount: 0, skippedGuideCount: 0,
        } });
      }
    };
    const rebuild = () => { void render(); };
    modelRoot?.addEventListener("added", rebuild);
    modelRoot?.addEventListener("removed", clear);
    rebuild();
    return () => {
      generation++;
      modelRoot?.removeEventListener("added", rebuild);
      modelRoot?.removeEventListener("removed", clear);
    };
  }, [document.groom, document.look.colors.hairBase, materialOverrides, document.topology.revision,
    head, normalizedHead, readGuideHeadFit, h.captureRef, h.captureSceneGeneration, h.vrm, invalidateRef, modelKey, retryRevision, enabled, input, originalHairMaterial]);
  const retry = useCallback(() => setRetryRevision((revision) => revision + 1), []);
  return {
    ...(rendered?.input === input ? rendered.state : {
      status: enabled && head ? "building" as const : "idle" as const, error: null,
      guideCount: 0, triangleCount: 0, skippedGuideCount: 0,
    }), supported: head !== null,
    reason: head ? null : "실제 머리 본이 있는 VRM 모델에서 헤어를 편집할 수 있어요.",
    retry, readGuideHeadFit,
  };
}
