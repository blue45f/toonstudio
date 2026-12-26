import { useState } from "react";

import { STUDIO_3D_INLINE_INPUT_MAX_BYTES, type Studio3dGenerationMode } from "./studio-3d-generation-client";
import {
  studio3dPhotoPlan, studio3dSupportsMode, type Studio3dPhotoPreset, type Studio3dPhotoSurface,
} from "./studio-3d-provider-options";

const MAX_PHOTO_BYTES = 10_000_000;
const DIRECTIONS = ["front", "back", "left", "right"] as const;
const SINGLE = ["single"] as const;
export type Direction = (typeof DIRECTIONS)[number] | "single";
export type PhotoState = "checking" | "ready" | "format" | "size" | "name" | "read" | "multiple";
type Photo = { readonly file: File; readonly state: PhotoState };

async function inspectPhoto(file: File): Promise<PhotoState> {
  if (file.size < 1 || file.size > MAX_PHOTO_BYTES) return "size";
  if (!file.name.trim() || file.name.length > 180 || /[\\/\0]/u.test(file.name)) return "name";
  const type = file.type;
  if (type !== "image/png" && type !== "image/jpeg" && type !== "image/webp") return "format";
  const { matchesStudioAiReferenceImageSignature } = await import("./studio-ai-reference-images");
  return await matchesStudioAiReferenceImageSignature(file, type) ? "ready" : "format";
}

/** 한 장과 다각도 초안을 따로 보관한다. 비어 있는 방향은 건너뛰되 위치를 추정하거나 바꾸지 않는다. */
export function useStudio3dPhotoInput() {
  const [requested, setMode] = useState<Studio3dGenerationMode>("image-to-3d");
  const [surface, setSurface] = useState<Studio3dPhotoSurface>();
  const [preset, setPreset] = useState<Studio3dPhotoPreset>("webtoon");
  const [override, setOverride] = useState("");
  const [photos, setPhotos] = useState<Partial<Record<Direction, Photo>>>({});
  const multi = requested === "multiview-to-3d" && studio3dSupportsMode("varco-3d", requested, surface);
  const sides = multi ? DIRECTIONS : SINGLE;
  const entries = sides.flatMap(side => {
    const photo = photos[side];
    return photo ? [{ side, photo }] : [];
  });
  const bytes = entries.reduce((sum, { photo }) => sum + photo.file.size, 0);
  const issue = entries.find(({ photo }) => photo.state !== "ready" && photo.state !== "checking");
  const pending = entries.some(({ photo }) => photo.state === "checking");
  const missing = multi && (!photos.front || !photos.back);
  const plan = studio3dPhotoPlan(surface, preset, override);
  const ready = Boolean(plan.options && entries.length && !issue && !pending && !missing && bytes <= STUDIO_3D_INLINE_INPUT_MAX_BYTES);

  function update(side: Direction, photo: Photo, state: PhotoState) {
    // 연달아 교체한 사진이나 이미 지운 사진의 늦은 검사 결과는 반영하지 않는다.
    setPhotos(current => current[side] === photo ? { ...current, [side]: { ...photo, state } } : current);
  }
  function choose(side: Direction, files: FileList | null) {
    const file = files?.[0];
    if (!file || !files) return;
    const photo: Photo = { file, state: files.length === 1 ? "checking" : "multiple" };
    setPhotos(current => ({ ...current, [side]: photo }));
    if (photo.state === "checking") {
      void inspectPhoto(file).then(state => update(side, photo, state), () => update(side, photo, "read"));
    }
  }
  function swap(first: "front" | "left", second: "back" | "right") {
    setPhotos(current => {
      const a = current[first];
      const b = current[second];
      if (a?.state === "checking" || b?.state === "checking" || (!a && !b)) return current;
      const next = { ...current };
      if (a) next[second] = a;
      else delete next[second];
      if (b) next[first] = b;
      else delete next[first];
      return next;
    });
  }
  function remove(side: Direction) {
    setPhotos(current => {
      const next = { ...current };
      delete next[side];
      return next;
    });
  }

  return {
    surface, preset, override, photos, sides, entries, bytes, issue, pending, missing, multi, plan, ready,
    choose, remove, swap, update, setOverride, setMode,
    selectSurface(value: Studio3dPhotoSurface) {
      if (surface === value) return;
      setSurface(value);
      setPreset("webtoon");
      setOverride("");
    },
    selectPreset(value: Studio3dPhotoPreset) { setPreset(value); setOverride(""); },
  };
}
