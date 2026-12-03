/**
 * 호스트 이력 바인딩(`useCharacterShaperBinding`)의 눈 하이라이트(G10) 세션 값.
 *
 * 눈 하이라이트는 호스트 상태가 아니라 오버레이 설정이라 호스트 스냅숏에 넣지 않는다. 대신 확정 한 번을 기록 한
 * 단계로 남기고, 그 단계에 이전 · 다음 값을 되돌리는 링크를 묶는다(G12 펜선과 같은 방식). 모델이 바뀌면 값을 비운다.
 * 이 값은 스냅숏의 `eyeHighlight` 로 나가고, 워크벤치가 저작 문서 projection 의 `look.eyeHighlight` 로 옮겨 저장한다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  characterEyeHighlightLookKey,
  sanitizeCharacterEyeHighlightLook,
  type CharacterEyeHighlightLookV3,
} from "../contracts/character-document-v3/character-eye-highlight";

import type { CharacterHostSnapshot } from "./character-shaper-contract";
import type { CharacterShaperBinding } from "./character-shaper-ui-contract";
import type { CharacterShaperHistoryLink } from "./useCharacterShaperHistory";

export interface CharacterEyeHighlightSessionInput {
  readonly modelId: string | null;
  /** 눈 하이라이트를 뺀 바인딩 스냅숏. */
  readonly snapshot: CharacterHostSnapshot;
  readonly busyRef: { readonly current: string | null };
  /** 기록 한 단계를 남긴다(호스트 스냅숏은 호출자가 잡는다). */
  readonly record: (label: string, link: CharacterShaperHistoryLink) => void;
}

export interface CharacterEyeHighlightSession {
  /** 눈 하이라이트를 실은 스냅숏(값이 같으면 같은 객체). */
  readonly snapshot: CharacterHostSnapshot;
  readonly commit: NonNullable<CharacterShaperBinding["commitEyeHighlight"]>;
}

export function useCharacterEyeHighlightSession({ modelId, snapshot, busyRef, record }: CharacterEyeHighlightSessionInput): CharacterEyeHighlightSession {
  const [state, setState] = useState<{ readonly modelId: string | null; readonly look: CharacterEyeHighlightLookV3 | undefined }>({ modelId, look: undefined });
  const look = state.modelId === modelId ? state.look : undefined;
  const lookRef = useRef(look);
  lookRef.current = look;
  const recordRef = useRef(record);
  recordRef.current = record;
  const modelRef = useRef(modelId);
  modelRef.current = modelId;

  useEffect(() => {
    setState((current) => current.modelId === modelId ? current : { modelId, look: undefined });
  }, [modelId]);

  const write = useCallback((next: CharacterEyeHighlightLookV3 | undefined) => {
    lookRef.current = next;
    setState({ modelId: modelRef.current, look: next });
  }, []);

  const commit = useCallback<CharacterEyeHighlightSession["commit"]>((raw, label) => {
    const blocked = busyRef.current;
    if (blocked !== null) return { ok: false, reason: blocked };
    const next = sanitizeCharacterEyeHighlightLook(raw);
    if (!next) return { ok: false, reason: "눈 하이라이트 설정이 올바르지 않아요." };
    const previous = lookRef.current;
    if (characterEyeHighlightLookKey(previous) === characterEyeHighlightLookKey(next)) return { ok: true, reason: null };
    recordRef.current(label, Object.freeze({ undo: () => write(previous), redo: () => write(next) }));
    write(next);
    return { ok: true, reason: null };
  }, [busyRef, write]);

  const withLook = useMemo(() => look ? { ...snapshot, eyeHighlight: look } : snapshot, [snapshot, look]);
  return useMemo(() => ({ snapshot: withLook, commit }), [withLook, commit]);
}
