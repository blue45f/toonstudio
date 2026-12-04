import type { OPEN_DATA_PROVIDERS } from "./resource-search-config";

export type OpenDataProviderId = (typeof OPEN_DATA_PROVIDERS)[number];

export type OpenDataRightsTier =
  | "studio-cc0"
  | "open-public-check"
  | "reference-metadata";

export interface OpenDataRightsTierMeta {
  readonly tier: OpenDataRightsTier;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly commercialFastTrack: boolean;
  readonly toneClass: string;
}

const RIGHTS_TIER_BY_PROVIDER: Readonly<Record<OpenDataProviderId, OpenDataRightsTier>> = {
  ambientcg: "studio-cc0",
  smithsonian: "open-public-check",
  nasa: "open-public-check",
  kheritage: "open-public-check",
  wikimedia: "open-public-check",
  internetarchive: "open-public-check",
  vam: "reference-metadata",
  europeana: "reference-metadata",
  dpla: "reference-metadata",
  gbif: "reference-metadata",
  musicbrainz: "reference-metadata",
  tourapi: "reference-metadata",
  korean: "reference-metadata",
  neis: "reference-metadata",
};

const RIGHTS_TIER_META: Readonly<Record<OpenDataRightsTier, OpenDataRightsTierMeta>> = {
  "studio-cc0": {
    tier: "studio-cc0",
    badgeKo: "CC0 직접 반입 허용",
    badgeEn: "CC0 Studio Import OK",
    commercialFastTrack: true,
    toneClass: "border-good/35 bg-good/10 text-good",
  },
  "open-public-check": {
    tier: "open-public-check",
    badgeKo: "공공·개방 권리 확인",
    badgeEn: "Open / Public Domain Check",
    commercialFastTrack: true,
    toneClass: "border-cool/35 bg-cool/10 text-cool",
  },
  "reference-metadata": {
    tier: "reference-metadata",
    badgeKo: "레퍼런스·원문 권리 확인",
    badgeEn: "Reference · Verify Source Rights",
    commercialFastTrack: false,
    toneClass: "border-line bg-canvas text-fg-2",
  },
};

export function resolveOpenDataRightsTier(provider: OpenDataProviderId): OpenDataRightsTierMeta {
  const tier = RIGHTS_TIER_BY_PROVIDER[provider];
  return RIGHTS_TIER_META[tier];
}
