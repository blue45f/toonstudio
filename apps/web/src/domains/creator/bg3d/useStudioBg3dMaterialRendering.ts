import { useEffect, useMemo, useState } from "react";
import type * as THREE from "three";
import type { StudioBg3dMaterialEditing } from "../contracts/studio-bg3d-material-editing";
import { loadStudioBg3dMaterialImages, type StudioBg3dMaterialImageResources } from "./studio-bg3d-material-images";
import type { StudioBg3dMaterialSources } from "./studio-bg3d-material-editing-plan";

const EMPTY_IMAGES: ReadonlyMap<string, THREE.Texture> = new Map();
export interface StudioBg3dMaterialRendering {
  readonly editing: StudioBg3dMaterialEditing | undefined;
  readonly sources: StudioBg3dMaterialSources;
  readonly attachmentHashes: ReadonlyMap<string, string>;
  readonly images: ReadonlyMap<string, THREE.Texture>;
  readonly status: "ready" | "pending" | "failed";
}
export function useStudioBg3dMaterialRendering(editing: StudioBg3dMaterialEditing | undefined,
  sources: StudioBg3dMaterialSources, attachmentHashes: ReadonlyMap<string, string>): StudioBg3dMaterialRendering {
  const hasImages = editing?.definitions.some((definition) => definition.image) === true;
  const [loaded, setLoaded] = useState<{ owner: StudioBg3dMaterialEditing | undefined; resources?: StudioBg3dMaterialImageResources; failed: boolean } | null>(null);
  useEffect(() => {
    if (!hasImages) return;
    let current = true;
    let owned: StudioBg3dMaterialImageResources | undefined;
    void loadStudioBg3dMaterialImages(editing).then((resources) => {
      owned = resources;
      if (!current) { resources.dispose(); return; }
      setLoaded({ owner: editing, resources, failed: false });
    }).catch(() => { if (current) setLoaded({ owner: editing, failed: true }); });
    return () => { current = false; owned?.dispose(); };
  }, [editing, hasImages]);
  const status = !hasImages ? "ready" : !loaded || loaded.owner !== editing ? "pending" : loaded.failed ? "failed" : "ready";
  const images = hasImages && loaded?.owner === editing ? loaded.resources?.textures ?? EMPTY_IMAGES : EMPTY_IMAGES;
  return useMemo(() => ({ editing, sources, attachmentHashes, images, status }), [editing, sources, attachmentHashes, images, status]);
}
