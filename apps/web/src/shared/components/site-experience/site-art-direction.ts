import type { ExperienceLocale } from "./site-experience-model";

export type ArtworkKind = "world" | "process" | "materials";
export type ArtworkView = "art" | "values" | "composition";
export const DESTINATION_ART = {
  discover: "world", research: "materials", learn: "process", market: "materials",
  showcase: "world", community: "process", calendar: "world", library: "materials",
} as const satisfies Record<string, ArtworkKind>;
export const ART_VIEW_LABELS: Record<ExperienceLocale, Record<ArtworkView, string>> = {
  ko: { art: "작품", values: "명암", composition: "구도" },
  en: { art: "Artwork", values: "Values", composition: "Composition" },
};
export function artworkSources(image: ArtworkKind): string {
  return `/brand/atelier-${image}-640.webp 640w, /brand/atelier-${image}-960.webp 960w, /brand/atelier-${image}.webp 1536w`;
}

/** Only provide responsive candidates for our three explicitly owned brand images. */
export function artworkSourcesForPath(src: string): string | undefined {
  const image = (["world", "process", "materials"] as const).find((kind) => src === `/brand/atelier-${kind}.webp`);
  return image ? artworkSources(image) : undefined;
}
