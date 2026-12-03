import { useEffect, useRef, useState } from "react";
import { Object3D } from "three";

import { characterEyeHighlightLookKey, type CharacterEyeHighlightLookV3 } from "../../contracts/character-document-v3/character-eye-highlight";

import { CharacterEyeHighlightRuntime, type CharacterEyeHighlightRuntimeStatus } from "./character-eye-highlight-runtime";

import type { CharacterEyeHighlightRigSource } from "./character-eye-highlight-surfaces";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

function rigSource(h: StudioVrmPoserHost): CharacterEyeHighlightRigSource | null {
  const vrm: unknown = h.vrm;
  if (typeof vrm !== "object" || vrm === null) return null;
  const scene: unknown = Reflect.get(vrm, "scene");
  if (!(scene instanceof Object3D)) return null;
  return vrm as CharacterEyeHighlightRigSource;
}

/**
 * 눈 하이라이트(G10) 오버레이를 저작 문서의 `look.eyeHighlight` 에 맞춘다. 모델이 바뀌면 새로 만들고, 언마운트 ·
 * 모델 교체 때 장면 변경(오버레이 · 모델 하이라이트 숨김)을 모두 되돌린다.
 */
export function useCharacterEyeHighlightRuntime({ h, look, enabled = true }: {
  readonly h: StudioVrmPoserHost;
  readonly look: CharacterEyeHighlightLookV3 | undefined;
  readonly enabled?: boolean;
}): CharacterEyeHighlightRuntimeStatus | null {
  const source = enabled && h.status === "ready" ? rigSource(h) : null;
  const runtimeRef = useRef<CharacterEyeHighlightRuntime | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  const invalidateRef = useRef<() => void>(() => undefined);
  invalidateRef.current = () => {
    if (typeof h.invalidateViewport === "function") h.invalidateViewport();
    else h.texturePaintInvalidateRef?.current?.();
  };
  const [status, setStatus] = useState<CharacterEyeHighlightRuntimeStatus | null>(null);

  useEffect(() => {
    if (!source) {
      setStatus(null);
      return;
    }
    const runtime = new CharacterEyeHighlightRuntime(source, () => {
      setStatus(runtime.status);
      invalidateRef.current();
    });
    runtimeRef.current = runtime;
    runtime.update(lookRef.current);
    setStatus(runtime.status);
    invalidateRef.current();
    return () => {
      runtime.dispose();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
      invalidateRef.current();
    };
  }, [source]);

  const key = characterEyeHighlightLookKey(look);
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.update(lookRef.current);
    setStatus(runtime.status);
    invalidateRef.current();
  }, [key]);

  return status;
}
