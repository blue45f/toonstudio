import { useState } from "react";

import { resolveArtBandSrc } from "./art-band-sources";

/**
 * 카드 아트 밴드 — 가로형 카드 상단에 16:9 가로 원고·아틀리에 일러스트를 표시한다.
 */
export function ArtBand({
  art,
  glyph,
  className = "",
}: {
  /** 일러스트 키 — LANDSCAPE_ART_MAP의 16:9 가로 일러스트로 매핑된다. */
  art: string;
  /** 제목 첫 글자처럼 카드 정체성을 겹쳐 읽히게 하는 큰 글리프(장식). */
  glyph?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span aria-hidden="true" className={`relative block overflow-hidden bg-raised ${className}`}>
      {!failed ? (
        <img
          src={resolveArtBandSrc(art)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
      <span className="absolute inset-0 bg-gradient-to-t from-scrim/45 via-scrim/5 to-transparent" />
      {glyph ? (
        <span className="absolute -right-2 -top-7 select-none text-[4.5rem] font-bold leading-none text-on-scrim/25">
          {glyph}
        </span>
      ) : null}
    </span>
  );
}
