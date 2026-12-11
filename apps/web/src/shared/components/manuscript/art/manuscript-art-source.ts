import { MANUSCRIPT_ART, MANUSCRIPT_ART_ROOT, type ManuscriptArtId, type ManuscriptArtOrientation } from "./manuscript-art-catalog.generated";

export type ManuscriptArtRequest = "wide" | "tall";

/** 요청한 방향을 그림이 가진 판형으로 맞춘다(방향이 하나뿐인 그림은 single). */
export function manuscriptArtOrientation(art: ManuscriptArtId, requested: ManuscriptArtRequest): ManuscriptArtOrientation {
  const { sizes } = MANUSCRIPT_ART[art];
  if (sizes[requested]) return requested;
  if (sizes.single) return "single";
  return sizes.wide ? "wide" : "tall";
}

/** 그림 파일 주소와 viewBox 크기. */
export function manuscriptArtFile(art: ManuscriptArtId, requested: ManuscriptArtRequest = "wide") {
  const orientation = manuscriptArtOrientation(art, requested);
  const size = MANUSCRIPT_ART[art].sizes[orientation] ?? [960, 720];
  const suffix = orientation === "single" ? "" : `-${orientation}`;
  return { src: `${MANUSCRIPT_ART_ROOT}/${art}${suffix}.svg`, width: size[0], height: size[1], orientation };
}
