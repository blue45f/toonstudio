/** 잉크 타이드 물건 그림. 설정·내 공간의 묶음 타일에 쓰는 장식이라 이름은 타일 글이 읽는다. */
export type ObjectArtName =
  | "bell" | "coins" | "drawer" | "glasses" | "keys" | "language"
  | "lifebuoy" | "mirror" | "sound" | "suitcase" | "theme" | "umbrella";

export function ObjectArt({ name }: { readonly name: ObjectArtName }) {
  return <img src={`/brand/ink-tide/objects/${name}.webp`} alt="" width={480} height={480} loading="lazy" decoding="async" />;
}
