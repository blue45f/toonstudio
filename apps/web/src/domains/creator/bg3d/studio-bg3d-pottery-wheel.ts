import { POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import { defineEnvironment } from "./studio-bg3d-environment-definition";
import type { StudioStageVerifiedMcpAssetEntry } from "./studio-stage-mcp-prop-catalog";

const { id, title, sha256, byteSize, provenance } = POTTERY_WHEEL;
export const potteryWheel = defineEnvironment({
  id, kind: "prop", name: "탁상형 도예 물레", theme: "education",
  description: "청자색 본체와 흰 물받이, 동심원 홈이 있는 알루미늄 회전판을 갖춘 전동 물레",
  tags: ["도예", "물레", "도자기", "공방", "공예", "전동", "pottery", "wheel"],
  fileName: "pottery-wheel.glb",
  url: "/assets/3d/toonstudio-props/pottery-wheel.glb",
  thumbnailUrl: "/assets/3d/toonstudio-props/pottery-wheel.png",
  sha256, byteSize, bounds: [0.45776318, 0.27, 0.49794930],
  camera: { position: [0.55, 0.63, 0.91], target: [0, 0.13, 0], fovDegrees: 35 },
}, provenance);

const badge = `${provenance.license} · ${provenance.author}`;
export const stagePotteryWheel: StudioStageVerifiedMcpAssetEntry = Object.freeze({
  id, kind: "stage-prop", defaultHeightMeters: null, furnitureHeightMeters: potteryWheel.bounds[1],
  labelKo: potteryWheel.name, labelEn: title, badgeKo: badge, badgeEn: badge,
  summaryKo: potteryWheel.description, summaryEn: "Celadon electric pottery wheel with a grooved aluminum wheelhead",
  providerId: provenance.generator, varcoTaskId: provenance.providerTaskId,
  assetUrl: potteryWheel.url, thumbnailUrl: potteryWheel.thumbnailUrl,
  relativeDiskPath: `apps/web/public${potteryWheel.url}`,
  byteLength: byteSize, sha256: sha256.slice(7), triangles: 139576, glbforgeScore: 100,
  rightsLicenseTier: provenance.license, attribution: provenance.attribution,
  sourceUrl: provenance.sourceUrl, licenseUrl: provenance.licenseUrl,
  socketBinding: Object.freeze({
    slot: "deskSurface", labelKo: badge, labelEn: badge,
    localOffsetMeters: [0, 0, 0] as const, gripPitchDeg: 0,
  }),
});
