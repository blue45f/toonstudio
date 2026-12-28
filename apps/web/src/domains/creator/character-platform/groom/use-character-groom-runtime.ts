import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Object3D, Scene } from "three";

import type { CharacterGroomThreeRuntime, CharacterGroomRenderOptions } from "./character-groom-three-runtime";
import { characterGroomHeadMatrix } from "./character-groom-head-matrix";
import { measureStudioVrmHeadFit } from "../../vrm/studio-vrm-head-measure";
import { isStudioVrmCustomPart } from "../../vrm/studio-vrm-authored-attachment";

import type { VRM } from "@pixiv/three-vrm";
import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterGroomDocument } from "./character-groom-document";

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

/** 검증 과정에서 다시 만들어진 가이드도 비교하되 이름과 편집 잠금은 화면에 영향을 주지 않는다. */
function sameGroomShape(previous: CharacterGroomDocument, next: CharacterGroomDocument): boolean {
  return previous === next || (previous.version === next.version && previous.topologyRevision === next.topologyRevision
    && previous.groups.length === next.groups.length && previous.groups.every((group, index) => {
      const candidate = next.groups[index];
      if (!candidate || group.groupId !== candidate.groupId || group.visible !== candidate.visible
        || group.scalpRegionId !== candidate.scalpRegionId || group.materialId !== candidate.materialId
        || group.guides.length !== candidate.guides.length) return false;
      if (group.profile !== candidate.profile && JSON.stringify(group.profile) !== JSON.stringify(candidate.profile)) return false;
      return group.guides === candidate.guides || group.guides.every((guide, i) => guide === candidate.guides[i]
        || JSON.stringify(guide) === JSON.stringify(candidate.guides[i]));
    }));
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
  const modelRevision = useMemo(() => JSON.stringify([document.model, document.topology]), [document.model, document.topology]);
  const modelRoot = model?.scene;
  const connection = useMemo(() => ({
    model, modelRoot, modelKey, modelRevision, head, normalizedHead,
    captureRef: h.captureRef, sceneGeneration: h.captureSceneGeneration,
  }), [model, modelRoot, modelKey, modelRevision, head, normalizedHead, h.captureRef, h.captureSceneGeneration]);
  // 새 가이드에만 최신 두상 실측이 필요하다. 검증으로 복제된 문서와 염색은 같은 실측을 재사용한다.
  const measure = useMemo(() => {
    const { model: vrm, normalizedHead: normalized } = connection;
    if (!vrm || !connection.head || !normalized) return undefined;
    let cached: { shape: string; fit: StudioVrmHeadFit } | undefined;
    return (recipe: CharacterDocumentV3["recipe"], deformation: CharacterDocumentV3["deformation"]) => {
      const shape = JSON.stringify([recipe, deformation]);
      if (!cached || cached.shape !== shape) {
        cached = { shape, fit: measureStudioVrmHeadFit(vrm, normalized, { skip: isStudioVrmCustomPart }).fit };
      }
      return cached.fit;
    };
  }, [connection]);
  const readGuideHeadFit = useMemo(() => measure ? () => measure(document.recipe, document.deformation) : undefined,
    [measure, document.recipe, document.deformation]);
  const [retryRevision, setRetryRevision] = useState(0);
  type RuntimeView = Omit<CharacterGroomRuntimeState, "retry" | "supported" | "reason">;
  const [rendered, setRendered] = useState<{
    readonly input: symbol; readonly groom: CharacterGroomDocument; readonly state: RuntimeView;
  } | null>(null);
  const previous = rendered?.groom;
  const groom = useMemo(() => previous && sameGroomShape(previous, document.groom)
    ? previous : document.groom, [previous, document.groom]);
  const anatomical = useMemo(() => groom.groups.some(group => group.visible
    && group.guides.some(guide => guide.coordinateSpace === "anatomical-head")), [groom]);
  const anchored = useMemo(() => groom.groups.some(group => group.visible
    && group.guides.some(guide => guide.points.some(point => point.surfaceAnchor))), [groom]);
  // 같은 가이드도 얼굴 형태나 모델 구성이 달라지면 새 두피에 다시 붙여야 한다.
  const binding = useMemo(() => anchored ? JSON.stringify([document.recipe, document.deformation]) : null,
    [anchored, document.recipe, document.deformation]);
  const appearance = useMemo(() => {
    const hairBase = document.look.colors.hairBase;
    const original = hairBase ? undefined : originalHairMaterial;
    const materials = new Set(groom.groups.filter(group => group.visible).map(group => group.materialId));
    const overrides = document.look.materialOverrides.filter(override => materials.has(override.materialId));
    return {
      key: JSON.stringify([hairBase, original?.baseColor, original?.rimColor, overrides]),
      color: hairBase ?? "#32251f", originalHairMaterial: original, materialOverrides: overrides,
    };
  }, [document.look.colors.hairBase, document.look.materialOverrides, groom, originalHairMaterial]);
  const runtimeRef = useRef<CharacterGroomThreeRuntime | null>(null);
  const invalidateRef = h.texturePaintInvalidateRef;
  const input = useMemo(() => ({ key: Symbol(), groom, binding, connection, enabled, retryRevision, invalidateRef }),
    [groom, binding, connection, enabled, retryRevision, invalidateRef]).key;
  const applied = useRef<{ input: symbol; key: string } | null>(null);
  const readAppearance = useEffectEvent(() => appearance);
  const readHeadMatrix = useEffectEvent(() => anatomical && head && normalizedHead && readGuideHeadFit
    ? characterGroomHeadMatrix(head, normalizedHead, readGuideHeadFit().frontSign) : undefined);
  const refreshColors = useEffectEvent(() => {
    const last = applied.current;
    if (!last || last.input !== input || last.key === appearance.key) return;
    try {
      if (runtimeRef.current?.recolor(appearance.color, {
        anatomicalToRawHead: readHeadMatrix(), originalHairMaterial: appearance.originalHairMaterial, materialOverrides: appearance.materialOverrides,
      })) {
        last.key = appearance.key;
        return;
      }
      // 투명도·외곽선 구조나 머리 축까지 달라졌다면 기존 전체 생성 경로로 돌아간다.
      applied.current = null;
      setRetryRevision(revision => revision + 1);
    } catch (error) {
      applied.current = null;
      setRendered({ input, groom, state: {
        status: "error", error: error instanceof Error ? error.message : "헤어 재질을 적용하지 못했어요.",
        guideCount: 0, triangleCount: 0, skippedGuideCount: 0,
      } });
    }
  });
  useEffect(() => {
    if (!connection.head || !enabled) return;
    return () => {
      applied.current = null;
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
    };
  }, [connection, enabled, invalidateRef]);
  useEffect(() => {
    if (!head || !enabled) return;
    const captureScene: unknown = connection.captureRef?.current?.scene;
    const scene = captureScene instanceof Scene ? captureScene : null;
    // 불러오는 동안 모델을 뗐다 다시 붙이면 마지막 요청만 머리에 메시를 올린다.
    let generation = 0;
    const clear = () => {
      generation++;
      applied.current = null;
      runtimeRef.current?.clear();
      setRendered({ input, groom, state: { status: "idle", error: null, guideCount: 0, triangleCount: 0, skippedGuideCount: 0 } });
    };
    const render = async () => {
      if (scene && modelRoot && scene.getObjectById(modelRoot.id) !== modelRoot) {
        clear();
        return;
      }
      const request = ++generation;
      applied.current = null;
      if (!groom.groups.some(group => group.visible && group.guides.length)) {
        runtimeRef.current?.clear();
        setRendered({ input, groom, state: {
          status: "ready", error: null, guideCount: 0, triangleCount: 0, skippedGuideCount: 0, notices: [], attachedGuideIds: [],
        } });
        return;
      }
      setRendered({ input, groom, state: { status: "building", error: null, guideCount: 0, triangleCount: 0, skippedGuideCount: 0 } });
      try {
        let runtime = runtimeRef.current;
        if (!runtime) {
          const { CharacterGroomThreeRuntime } = await import("./character-groom-three-runtime");
          if (request !== generation) return;
          runtime = new CharacterGroomThreeRuntime(head, () => invalidateRef?.current?.());
          runtimeRef.current = runtime;
        }
        const paint = readAppearance();
        const result = await runtime.update(groom, document.topology.revision, paint.color, {
          anatomicalToRawHead: readHeadMatrix(), originalHairMaterial: paint.originalHairMaterial,
          ...(scene ? { surface: { scene, modelKey } } : {}), materialOverrides: paint.materialOverrides,
          onSurfaceInvalidated: (guideId, notice) => {
            queueMicrotask(() => {
              if (request !== generation) return;
              setRendered((previous) => previous?.input !== input ? previous : {
                input, groom, state: {
                  ...previous.state, guideCount: Math.max(0, previous.state.guideCount - 1),
                  skippedGuideCount: previous.state.skippedGuideCount + 1,
                  attachedGuideIds: previous.state.attachedGuideIds?.filter((id) => id !== guideId),
                  notices: [...new Set([...(previous.state.notices ?? []), notice])],
                },
              });
            });
          },
        });
        if (request === generation && result.status === "ready") {
          setRendered({ input, groom, state: { ...result, status: "ready", error: null } });
          applied.current = { input, key: paint.key };
          // Worker를 기다리며 색을 여러 번 바꿔도 마지막 염색만 한 번 적용한다.
          refreshColors();
        }
      } catch (error: unknown) {
        if (request === generation) setRendered({ input, groom, state: {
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
      runtimeRef.current?.cancelPending();
      modelRoot?.removeEventListener("added", rebuild);
      modelRoot?.removeEventListener("removed", clear);
    };
  }, [groom, document.topology.revision, head, connection, modelRoot, invalidateRef, modelKey, enabled, input]);
  // 이미 준비된 장면은 다음 프레임이나 캡처에 이전 염색이 남지 않도록 바로 갱신한다.
  useLayoutEffect(() => { refreshColors(); }, [appearance.key]);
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
