import "./icon-artwork.css";

/** 한 묶음은 4열 4행이다. 24 × 24 크기의 SVG에는 해당 아이콘 한 칸만 보인다. */
const PRINTS = [
  ["navigation", "home make studio production all-menu market explore community learn write bg3d animation workspace-team brush settings audio"],
  ["creator", "comic panel branch motion draft import palette phone watch virtual-studio shaper pose studio-assets sheet publish growth"],
  ["discovery", "document research chart trophy chip materials support plug podium pick gallery case review sun game fortune"],
  ["utility", "profile bell help install info inbox archive trash history manual compass lecture screen list library rest"],
  ["paint", "eraser select fill bubble save export share transform hand pixel blend wetMix lightDark liquify dropper image"],
  ["selection", "selectRect selectCircle lasso lassoFill crop shapes rect oval text pin guides rotate fit references scene stageProp"],
  ["character", "face-shape eyes irises nose mouth ears hair body top bottom shoes accessory expression hand-pose camera orbit"],
  ["action", "preview expand collapse thumb undo redo adjustments focus flipX flipY duplicate scissors lock unlock magic ruler"],
] as const;

type Glyphs<T extends string> = T extends `${infer Glyph} ${infer More}` ? Glyph | Glyphs<More> : T;
export type ArtworkGlyph = Glyphs<typeof PRINTS[number][1]>;

const IMAGES = new Map(PRINTS.flatMap(([sheet, keys]) => keys.split(" ").map((key, i) => [
  key, { href: `/brand/ink-tide/icons/${sheet}.webp`, x: -24 * (i % 4), y: -24 * Math.floor(i / 4) },
] as const)));

/** 그림을 받은 뒤에만 대체 그림을 가린다. 원본의 투명한 여백도 보존한다. */
export function IconArtwork({ glyph }: { readonly glyph: string }) {
  const image = IMAGES.get(glyph);
  if (!image) return null;
  return <image key={image.href} data-icon-art={glyph} {...image} width={96} height={96} className="icon-artwork"
    onLoad={(event) => { event.currentTarget.dataset.ready = "true"; }}
    onError={(event) => { delete event.currentTarget.dataset.ready; }}
  />;
}
