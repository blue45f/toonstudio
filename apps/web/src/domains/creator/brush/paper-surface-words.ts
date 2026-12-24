import type { StudioPaperSurfaceCatalogEntry } from "./studio-paper-surface-catalog";
import type { PaperGrainKind } from "./studio-paper-texture";

/** 종이 표면의 영어 짝 [이름, 짧은 이름, 설명]. 한국어는 종이 목록(studio-paper-surface-catalog.ts)에 있다. */
const PAPER_EN: Readonly<Record<PaperGrainKind, readonly [label: string, shortLabel: string, description: string]>> = {
  "cold-press": [
    "Cold press", "Cold press",
    "Gentle bumps and medium absorbency let pigment settle naturally. A good balance of clear brush marks and soft spread.",
  ],
  "hot-press": [
    "Hot press", "Hot press",
    "Pressed smooth, with little spread or grain and crisp edges. Good for fine lines and flat washes.",
  ],
  "rough": [
    "Rough watercolor", "Rough",
    "Deep bumps grab water and pigment, so blotches and grain stand out. Dry brushes break up naturally on the peaks.",
  ],
  "bristol": [
    "Bristol", "Bristol",
    "Hard and very smooth, with little drag. Lines stay clean, and the grain barely shows even after many passes.",
  ],
  "newsprint": [
    "Newsprint", "Newsprint",
    "A fine grain that soaks fast, so pencil dust and thin ink settle quickly. Feels muddier the more you rework it.",
  ],
  "kraft": [
    "Kraft", "Kraft",
    "A medium tooth that holds pencil and conté well. Tint the page to match and use light and dark media together.",
  ],
  "washi": [
    "Hanji", "Hanji",
    "Water and ink spread along its long fibers for soft, organic edges. The grain direction stays visible inside strokes.",
  ],
  "canvas": [
    "Canvas", "Canvas",
    "A coarse weave where thick paint catches on the peaks and skips the dips. Breaks and clumps show in a regular pattern.",
  ],
  "charcoal": [
    "Charcoal paper", "Charcoal",
    "A deep, uneven tooth that grips charcoal and conté for dark grains and white gaps, even with light pressure.",
  ],
  "pastel-board": [
    "Pastel paper", "Pastel",
    "An even, fairly strong tooth that holds many layers of pastel. More regular than charcoal paper and softer than sanded paper.",
  ],
  "cotton-rag": [
    "Cotton watercolor", "Cotton",
    "Soft cotton takes water evenly on a surface close to cold press. Layered or lifted washes leave natural marks.",
  ],
  "watercolor-block": [
    "Watercolor block", "Block",
    "Strong sizing keeps water on the surface for a while, so edges and flat washes are easier to control.",
  ],
  "linen-canvas": [
    "Linen canvas", "Linen",
    "A tighter, shallower weave than canvas. Paint still catches, but small marks break up less. Good for detail.",
  ],
  "marker-pad": [
    "Marker pad", "Marker",
    "The least absorbent and smoothest, so marker ink lies evenly and hardly spreads. The grain is barely visible.",
  ],
  "manga-paper": [
    "Comic paper", "Comic",
    "A grain too fine to catch a nib, with low absorbency, so lines start and end sharply. Slightly more grip than a marker pad.",
  ],
  "toned-tan": [
    "Toned sketch (tan)", "Tan",
    "A medium grain that catches pencil. With the suggested tan page, use the paper as the midtone and add darks and white highlights.",
  ],
  "toned-gray": [
    "Toned sketch (gray)", "Gray",
    "A little more even and neutral than tan. With the suggested gray page, it's easy to compare lights and darks.",
  ],
  "sanded-pastel": [
    "Sanded pastel", "Sanded",
    "A very strong, sandpaper-like tooth that takes the most layers. Even light pressure shows rough gaps and heavy grain.",
  ],
  "rice-paper": [
    "Xuan paper", "Xuan",
    "Thin long fibers pull water and ink quickly, so edges spread along the grain. Thinner than hanji and quicker to spread.",
  ],
  "mulberry": [
    "Mulberry (thick hanji)", "Mulberry",
    "Coarse mulberry fibers and deep dips hold lots of water for irregular ink blooms and heavy settling.",
  ],
  "vellum": [
    "Vellum", "Vellum",
    "A fine, even grain with light drag for pencil that keeps ink from spreading. Good for smooth lines with a soft dry texture.",
  ],
};

/** 종이의 보이는 글자만 화면 언어로 고른다. */
export function shownPaperSurface(
  { id, label, shortLabel, description }: StudioPaperSurfaceCatalogEntry,
  bt: (ko: string, en: string) => string,
): Pick<StudioPaperSurfaceCatalogEntry, "label" | "shortLabel" | "description"> {
  const [labelEn, shortEn, descriptionEn] = PAPER_EN[id];
  return { label: bt(label, labelEn), shortLabel: bt(shortLabel, shortEn), description: bt(description, descriptionEn) };
}
