import type { Object3D } from "three";

/** 같은 이름의 사용자 업로드에는 진열창 보정을 적용하지 않는다. */
export const STUDIO_VENDING_MACHINE = {
  assetUrl: "/assets/3d/vending_machine.glb",
  byteLength: 597_336,
  sha256: "c260eec10e331561a48dd49163d3d3f8f6e6a3235e485009b86e76a07f178a9e",
} as const;

export function prepareCatalogProductBay(
  root: Object3D,
  source: { readonly verifiedSha256?: string; readonly catalogAssetUrl?: string },
) {
  const matches = source.verifiedSha256 === undefined
    ? source.catalogAssetUrl === STUDIO_VENDING_MACHINE.assetUrl
    : source.verifiedSha256 === "sha256:" + STUDIO_VENDING_MACHINE.sha256;
  if (!matches) return;
  return import("./studio-vending-display").then(({ openProductBay }) => openProductBay(root));
}
