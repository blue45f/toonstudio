export interface StudioComicArtStyle {
  readonly id: string;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly prompt: string;
}
export declare const STUDIO_COMIC_ART_STYLES: readonly StudioComicArtStyle[];
export declare const DEFAULT_STUDIO_COMIC_ART_STYLE_ID: "webtoon-clean";
export declare function findStudioComicArtStyle(id: unknown): StudioComicArtStyle | null;
