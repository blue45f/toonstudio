import { useContext, useEffect, useId, useRef, useState } from "react";

import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { StudioNormalMapTransferContext } from "./studio-normal-map-transfer-context";

import type { El } from "../studio-element-model";
import type { StudioNormalMapTransfer, StudioNormalMapTransferImage } from "./studio-normal-map-transfer-context";
import type { StudioShadingLayerContext } from "./studio-shading-lineart-reference";
import type { ReactNode } from "react";

interface Props {
  readonly selected: Extract<El, { type: "image" }>;
  readonly shadingLayers?: StudioShadingLayerContext;
  readonly disabledReason?: string | null;
  readonly children: ReactNode;
}
type TransferScope = readonly (string | boolean | null | undefined)[];
function empty(scope: TransferScope) {
  return { scope, generation: Symbol("normal-map-transfer"), pending: null as StudioNormalMapTransfer | null };
}

/** 페이지가 같은 그림 ID를 쓰거나 A → B → A로 돌아와도 이전 변환 결과는 새 초안에 들어오지 않는다. */
export function StudioNormalMapTransferProvider({ selected, shadingLayers, disabledReason, children }: Props) {
  const lifecycle = useContext(StudioDocumentRuntimeContext);
  const owner = useId();
  const saved = selected.normalLighting;
  const references = saved ? [saved.sourceLayerId, saved.normalLayerId].flatMap((id) => {
    const element = shadingLayers?.elements.find((entry) => entry.id === id);
    return element?.type === "image" ? [element.id, element.src] : [null, null];
  }) : [];
  const scope: TransferScope = [
    owner, lifecycle?.documentKey, lifecycle?.instanceId, shadingLayers?.pageId,
    selected.id, selected.src, JSON.stringify(selected.normalLighting), ...references,
    shadingLayers?.masterEditMode, disabledReason, selected.locked,
    JSON.stringify(shadingLayers?.groups.map((group) => [group.id, group.locked])),
  ];
  const [stored, setStored] = useState(() => empty(scope));
  const state = stored.scope.length === scope.length && stored.scope.every((value, index) => value === scope[index]) ? stored : empty(scope);
  if (state !== stored) setStored(state);
  const current = useRef(state.generation);
  current.current = state.generation;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  function publish(generation: symbol, map: StudioNormalMapTransferImage): boolean {
    if (!alive.current || current.current !== generation) return false;
    setStored((previous) => previous.generation === generation
      ? { ...previous, pending: { id: Symbol("normal-map"), generation, map } }
      : previous);
    return true;
  }
  function consume(id: symbol): void {
    setStored((previous) => previous.pending?.id === id ? { ...previous, pending: null } : previous);
  }
  function invalidate(): void {
    if (!alive.current) return;
    const generation = Symbol("normal-map-transfer");
    current.current = generation;
    setStored((previous) => ({ ...previous, generation, pending: null }));
  }
  return <StudioNormalMapTransferContext.Provider value={{ generation: state.generation, pending: state.pending, publish, consume, invalidate }}>
    {children}
  </StudioNormalMapTransferContext.Provider>;
}
