/** 화면에 보이는 얼굴 카드만 사진을 요청한다. 모델과 재질별 사진은 지연 로드한 렌더러가 보관한다. */
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";

import { ExpressionActor } from "./character-expression-actor";
import { resolveCharacterFaceRenderPlan, type CharacterFaceRenderRequest } from "./character-face-render-plan";
import { useCharacterFaceRenderSource, useCharacterFaceRenderStyleRevision } from "./character-face-render-source";
import { useCharacterElementVisible } from "./useCharacterElementVisible";

import type { CharacterSlotEntry } from "./character-sculpt-contract";

interface CharacterFaceThumbnail {
  readonly url: string | null;
  readonly fallbackReason: string | null;
}

interface RenderedFace extends CharacterFaceThumbnail {
  readonly requestKey: string;
  readonly styleRevision: number;
}

const NO_THUMBNAIL: CharacterFaceThumbnail = Object.freeze({ url: null, fallbackReason: null });

function subscribeVisibility(listener: () => void) {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

const inactive = () => false;
const noSubscription = () => () => undefined;
const pageVisible = () => typeof document !== "undefined" && document.visibilityState !== "hidden";

/** 사진이 준비되기 전이나 모델이 지원하지 않는 카드에는 도해를 표시한다. */
export function useCharacterFaceThumbnail(entry: CharacterSlotEntry, targetRef: RefObject<Element | null>, enabled = true): CharacterFaceThumbnail {
  const actor = useContext(ExpressionActor);
  const current = useCharacterFaceRenderSource();
  // 모델 교체 시 이전 렌더 소스가 아직 남아 있거나 가시 범위를 확인할 수 없으면 도해만 유지한다.
  const source = entry.slot === "expression" && (!actor || current?.vrm !== actor.vrm
    || current?.profile.modelId !== actor.modelId || typeof IntersectionObserver === "undefined") ? null : current;
  const suspended = Boolean(source?.suspended);
  const styleRevision = useCharacterFaceRenderStyleRevision();
  const plan = useMemo(() => resolveCharacterFaceRenderPlan(entry, enabled ? source : null), [enabled, entry, source]);
  const request = plan.renderable ? plan.request : null;
  const inView = useCharacterElementVisible(targetRef, request !== null, "0px");
  const visible = useSyncExternalStore(inView ? subscribeVisibility : noSubscription, inView ? pageVisible : inactive, inactive);
  const key = request?.key;
  const [rendered, setRendered] = useState<RenderedFace | null>(null);
  const requestRef = useRef<CharacterFaceRenderRequest | null>(request);
  useEffect(() => { requestRef.current = request; }, [request]);

  useEffect(() => {
    const current = requestRef.current;
    if (!visible || !current || current.key !== key || typeof window.WebGL2RenderingContext === "undefined") {
      setRendered(null);
      return;
    }
    if (suspended) return;
    const controller = new AbortController();
    const { signal } = controller;
    void import("./character-sculpt-face-thumbnail")
      .then(async ({ renderCharacterFaceThumbnail }) => {
        if (signal.aborted) return;
        const result = await renderCharacterFaceThumbnail(current, signal);
        if (signal.aborted) return;
        if (result.status === "rendered") {
          setRendered({ requestKey: current.key, styleRevision, url: result.url, fallbackReason: null });
        } else if (result.status === "unsupported") {
          setRendered({ requestKey: current.key, styleRevision, url: null, fallbackReason: result.reason });
        }
      })
      .catch((error: unknown) => {
        if (!signal.aborted) console.warn("[character-shaper] 얼굴 카드 썸네일을 그리지 못해 도해를 유지해요.", error);
      });
    return () => controller.abort();
  }, [key, visible, styleRevision, suspended]);

  if (!plan.renderable) return plan.reason ? { url: null, fallbackReason: plan.reason } : NO_THUMBNAIL;
  if (!visible || !rendered || rendered.requestKey !== key || rendered.styleRevision !== styleRevision) return NO_THUMBNAIL;
  return { url: rendered.url, fallbackReason: rendered.fallbackReason };
}
