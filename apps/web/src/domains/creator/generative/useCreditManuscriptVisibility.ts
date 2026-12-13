import { useState } from "react";

import type { GenerativeMediaRouteInput } from "./cloud-credit-media-adapter";

interface CreditInput extends Pick<GenerativeMediaRouteInput, "kind" | "prompt" | "negative" | "aspect" | "frames" | "strength"> {
  readonly mediaScope: string;
  readonly imageRevision?: number;
  readonly glb: File | null;
}

/** 공개 확인은 현재 원고와 지시문에만 유효하다. 바뀐 입력이 한 번이라도 노출되지 않도록 렌더 중에 판정한다. */
export function useCreditManuscriptVisibility(input: CreditInput | null) {
  const [confirmed, setConfirmed] = useState<CreditInput | null>(null);
  const published = confirmed !== null && input !== null
    && confirmed.mediaScope === input.mediaScope
    && confirmed.kind === input.kind
    && confirmed.aspect === input.aspect
    && confirmed.frames === input.frames
    && confirmed.strength === input.strength
    && confirmed.imageRevision === input.imageRevision
    && confirmed.glb === input.glb
    && confirmed.prompt === input.prompt
    && confirmed.negative === input.negative;
  if (confirmed && !published) setConfirmed(null);

  return {
    manuscriptVisibility: published ? "published" : "unpublished",
    onPublicationChange: input ? (checked: boolean) => setConfirmed(checked === true ? input : null) : undefined,
  } as const;
}
