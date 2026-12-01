/**
 * 얼굴 파츠 카드 실제 렌더 썸네일(G11)의 카드 쪽 훅.
 *
 * 화면에 보이는(IntersectionObserver) 얼굴 카드만 렌더러를 지연 로드해 요청하고, 보이지 않게 되면 아직 시작하지 않은
 * 요청을 취소한다. 렌더 전 · 실패 · 지원하지 않는 모델에서는 도해를 그대로 두고, 새 렌더가 오기 전까지는 같은 모델의
 * 직전 이미지를 유지해 깜빡이지 않는다. three.js 렌더러(`character-face-thumbnail-renderer.ts`)는 여기서만 지연 로드한다.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

import { resolveCharacterFaceRenderPlan, type CharacterFaceRenderRequest } from "./character-face-render-plan";
import { useCharacterFaceRenderSource, useCharacterFaceRenderStyleRevision } from "./character-face-render-source";

import type { CharacterSlotEntry } from "./character-shaper-contract";

interface CharacterFaceThumbnail {
  /** 렌더가 준비됐으면 이미지 URL, 아니면 null(도해). */
  readonly url: string | null;
  /** 얼굴 카드인데 렌더하지 않는 이유(지원하지 않는 모델 · 소품 귀 등). 없으면 null. */
  readonly fallbackReason: string | null;
}

interface RenderedFace {
  readonly modelKey: string;
  readonly url: string | null;
  readonly reason: string | null;
}

const NO_THUMBNAIL: CharacterFaceThumbnail = Object.freeze({ url: null, fallbackReason: null });

function webglAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.WebGL2RenderingContext !== "undefined";
}

/** 요소가 화면(앞뒤 여유 포함)에 들어와 있는지. IntersectionObserver 가 없으면 보이는 것으로 본다. */
function useCharacterElementVisible(ref: RefObject<Element | null>, enabled: boolean): boolean {
  const [observed, setObserved] = useState(false);
  const supported = typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !supported || !node) return;
    const observer = new IntersectionObserver((entries) => {
      const latest = entries[entries.length - 1];
      if (latest) setObserved(latest.isIntersecting);
    }, { rootMargin: "160px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, ref, supported]);
  return enabled && (!supported || observed);
}

/**
 * 얼굴 카드(`entry`)의 실제 렌더. 얼굴 카드가 아니면 URL · 사유 모두 null 이다. `targetRef` 는 카드 미리보기 틀이다.
 */
export function useCharacterFaceThumbnail(entry: CharacterSlotEntry, targetRef: RefObject<Element | null>): CharacterFaceThumbnail {
  const source = useCharacterFaceRenderSource();
  const styleRevision = useCharacterFaceRenderStyleRevision();
  const plan = useMemo(() => resolveCharacterFaceRenderPlan(entry, source), [entry, source]);
  const request = plan.renderable ? plan.request : null;
  const visible = useCharacterElementVisible(targetRef, request !== null);
  const [rendered, setRendered] = useState<RenderedFace | null>(null);
  const requestRef = useRef<CharacterFaceRenderRequest | null>(request);
  useEffect(() => {
    requestRef.current = request;
  });
  const key = request?.key ?? null;

  useEffect(() => {
    const current = requestRef.current;
    if (!current || current.key !== key || !visible || !webglAvailable()) return;
    const controller = new AbortController();
    void import("./character-face-thumbnail-renderer")
      .then(({ renderCharacterFaceThumbnail }) => renderCharacterFaceThumbnail(current, controller.signal))
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.status === "rendered") setRendered({ modelKey: current.modelKey, url: result.url, reason: null });
        else if (result.status === "unsupported") setRendered({ modelKey: current.modelKey, url: null, reason: result.reason });
      })
      .catch((error: unknown) => {
        console.warn("[character-shaper] 얼굴 카드 썸네일을 그리지 못해 도해를 유지해요.", error);
      });
    return () => controller.abort();
  }, [key, visible, styleRevision]);

  if (!plan.renderable) return plan.reason ? { url: null, fallbackReason: plan.reason } : NO_THUMBNAIL;
  if (!rendered || rendered.modelKey !== plan.request.modelKey) return NO_THUMBNAIL;
  return { url: rendered.url, fallbackReason: rendered.reason };
}
