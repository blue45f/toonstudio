import type { NormalLightingSettings } from "@toonstudio/contracts/studio-normal-lighting";

export type { StudioNormalLightingDocument, StudioNormalLightingAttachment } from "@toonstudio/contracts/studio-normal-lighting";
export { isNormalLightingSettings, isStudioNormalLightingDocument, assertStudioNormalLightingElement } from "@toonstudio/contracts/studio-normal-lighting";

export interface StudioNormalLightingCommitAttachment {
  readonly settings: NormalLightingSettings;
  readonly normalSrc: string | null;
  readonly sourceSrc: string;
  readonly expectedSource: { readonly id: string; readonly src: string } | null;
  readonly expectedNormal: { readonly id: string; readonly src: string } | null;
}
