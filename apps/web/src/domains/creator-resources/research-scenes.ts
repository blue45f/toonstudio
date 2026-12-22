import type { SceneId } from "@/shared/components/scene/scene-media";

import type { ResourceSearchProvider } from "./resource-search-config";

/** 자료 화면마다 까는 장면. 주소는 끝 빗금을 떼고 맞춘다. */
const PATH_SCENES: Readonly<Record<string, SceneId>> = {
  "/research": "museum",
  "/research/materials": "store",
  "/research/open-creation": "share",
  "/open-creation": "share",
  "/research/packs": "store",
  "/research/assets": "cabinet",
  "/creator-hub/references": "drawer",
  "/research/catalog": "shelf",
  "/research/catalog/notebook": "note",
  "/research/books": "kiosk",
  "/research/open-data": "museum",
  "/research/checklist": "check",
  "/publishing": "check",
  "/research/story": "puppets",
  "/story-lab": "puppets",
  "/about/data": "bars",
  "/insights/resources": "bars",
  "/now": "dusk",
  "/learn/recipes": "lesson",
};

/** 같은 제공처는 어느 주소로 들어와도 같은 장면을 쓴다. */
const PROVIDER_SCENES: Readonly<Record<ResourceSearchProvider, SceneId>> = {
  met: "drawer",
  kakao: "seek",
  bizinfo: "door",
  polyhaven: "figure",
  ambientcg: "dial",
  nasa: "moon",
  vam: "figure",
  rijksmuseum: "gallery",
  googlefonts: "types",
  gbif: "beast",
  musicbrainz: "record",
  internetarchive: "cinema",
  metweather: "sky",
  kheritage: "museum",
  neis: "lesson",
  tourapi: "map",
  korean: "letters",
  smithsonian: "museum",
  wikimedia: "bars",
  europeana: "gallery",
  dpla: "shelf",
};

export function researchScene(pathname: string): SceneId {
  return PATH_SCENES[pathname.replace(/\/$/u, "")] ?? "museum";
}

export function providerScene(provider: ResourceSearchProvider): SceneId {
  return PROVIDER_SCENES[provider];
}
