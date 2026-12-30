import { DEFAULT_AVATAR_FORGE_STATE, type AvatarForgeFaceParams } from "./studio-vrm-avatar-forge";

export const FACE_SHAPE_PRESETS: ReadonlyArray<{
  readonly id: "balanced" | "soft-round" | "oval" | "sharp" | "soft-volume" | "chibi";
  readonly face: AvatarForgeFaceParams;
}> = [
  {
    id: "balanced",
    face: { ...DEFAULT_AVATAR_FORGE_STATE.face },
  },
  {
    id: "soft-round",
    face: { headWidth: 1.1, headHeight: 0.96, headDepth: 1.02, cheekVolume: 0.72, chinLength: 0.94 },
  },
  {
    id: "oval",
    face: { headWidth: 0.98, headHeight: 1.08, headDepth: 1, cheekVolume: 0.42, chinLength: 1.05 },
  },
  {
    id: "sharp",
    face: { headWidth: 0.91, headHeight: 1.05, headDepth: 1.02, cheekVolume: 0.18, chinLength: 1.1 },
  },
  {
    id: "soft-volume",
    face: { headWidth: 1.04, headHeight: 1.02, headDepth: 0.96, cheekVolume: 0.66, chinLength: 0.98 },
  },
  {
    id: "chibi",
    face: { headWidth: 1.14, headHeight: 0.93, headDepth: 1.06, cheekVolume: 0.8, chinLength: 0.9 },
  },
] as const;

export type StudioFaceShape = (typeof FACE_SHAPE_PRESETS)[number]["id"];
