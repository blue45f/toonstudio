import { studioWorldInteractions, type StudioVirtualSpaceWorldManifest } from "../studio-virtual-space-world-manifest";
import { CAMPUS_ZONES } from "../studio-virtual-space-campus-blueprint";
import type { StudioThreePropSpec } from "./studio-virtual-space-three-scene";

/** 실제 내려받은 실생성 바이너리만 연결한다. 402 응답 뒤 만든 합성 월드빌드 폴백은 이 목록에 넣지 않는다. */
export interface StudioThreeGeneratedAsset {
  readonly id: string;
  readonly provider: "tripo" | "meshy";
  readonly url: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly heightMeters: number;
  readonly rooms: readonly string[];
  readonly offset: readonly [number, number];
  readonly grounded?: true;
  readonly animated?: boolean;
}

export const STUDIO_THREE_GENERATED_ASSETS: readonly StudioThreeGeneratedAsset[] = Object.freeze([
  { id: "tripo-artist-easel", provider: "tripo", url: "/models/tripo3d-mcp/tripo_h31_mannequin_artist_easel_prop_kit.glb",
    byteLength: 1652776, sha256: "038e3bfba90407baea20b28252ffa97c4f28dfd7f654066773485d1d578f210c",
    heightMeters: 1.7, rooms: ["hq-ink-bay", "personal-atelier"], offset: [0.8, 0.3] },
  { id: "tripo-story-desk", provider: "tripo", url: "/models/tripo3d-mcp/tripo_h31_detective_office_desk_kit.glb",
    byteLength: 1551716, sha256: "55dc1ff9b660849dc4b7c88248e639a6fc3470fbd39a600c5010276e585e4895",
    heightMeters: 1.15, rooms: ["hq-story-room", "story-lab"], offset: [0.76, 0.3] },
  { id: "tripo-reference-shelf", provider: "tripo", url: "/models/tripo3d-mcp/tripo_h31_fantasy_alchemy_lab_shelf_kit.glb",
    byteLength: 1503340, sha256: "cbd2028c2e53a3d830e7a8c97c935c332f72d3d81721d10a0597a6b1d56b52de",
    heightMeters: 1.85, rooms: ["hq-reference-library", "review-gallery"], offset: [0.8, 0.28] },
  { id: "tripo-creator-arcade", provider: "tripo", url: "/models/tripo3d-mcp/tripo_h31_cyberpunk_arcade_cabinet_kit.glb",
    byteLength: 2021344, sha256: "55d421d44c5192a31528f62f8e4ec11f04479e5a1c9ea5ee775d920aac65dacd",
    heightMeters: 1.8, rooms: ["hq-lounge", "arcade"], offset: [0.78, 0.32] },
  // 디오라마와 함께 쓰므로 검수한 두 규격 중 같은 형상에 텍스처 용량이 작은 쪽을 쓴다.
  { id: "ts-bg3d-study-desk-meshy-v1-mobile", provider: "meshy", url: "/assets/3d/toonstudio-props/reviewed-v1/study-desk-mobile.glb",
    byteLength: 486740, sha256: "f7552df6f35c1878361deac0bc4e55df0bdd7764fe392ee2ee8dbd0dd0561cc9",
    heightMeters: 0.75, grounded: true, rooms: ["hq-color-lab", "personal-atelier"], offset: [0.09, 0.4] },
  { id: "ts-bg3d-reading-lamp-meshy-v1-mobile", provider: "meshy", url: "/assets/3d/toonstudio-props/reviewed-v1/reading-lamp-mobile.glb",
    byteLength: 535964, sha256: "48d84cf8ba80ade23a58e3a472c466ac1cf9241eb791431e6059a334ba193bf6",
    heightMeters: 1.65, grounded: true, rooms: ["hq-reference-library", "review-gallery"], offset: [0.76, 0.62] },
]);

export interface StudioThreeModelProp extends StudioThreePropSpec {
  readonly animated?: boolean;
}

/** 새 배경에 이미 그려진 가구의 충돌 사각형 내부다. 스폰·통로·도구·좌석을 새로 점유하지 않는다. */
const ENVIRONMENT_GENERATED_PLACEMENTS = [
  { roomId: "forest-atelier", assetId: "tripo-artist-easel", x: 410, y: 390 },
  { roomId: "orbital-observatory", assetId: "tripo-reference-shelf", x: 850, y: 385 },
  { roomId: "tidal-atelier", assetId: "ts-bg3d-reading-lamp-meshy-v1-mobile", x: 875, y: 355 },
] as const;

export function isStudioThreeCampusManifest(manifest?: StudioVirtualSpaceWorldManifest): boolean {
  return !manifest || CAMPUS_ZONES.every((zone) => manifest.rooms.some((room) => room.id === zone.roomId));
}

/** 캠퍼스 고정 좌표가 없는 월드에서도 실제 상호작용 위치에 제작 장비를 둔다. */
export function studioThreeManifestProps(manifest: StudioVirtualSpaceWorldManifest): readonly StudioThreeModelProp[] {
  return studioWorldInteractions(manifest).map((interaction) => ({
    id: `world-${interaction.id}`,
    url: interaction.action === "story" || interaction.action === "review"
      ? "/assets/3d/refined-v8/blackboard.glb"
      : interaction.action === "community" ? "/assets/3d/round_table.glb" : "/assets/3d/refined-v8/desk.glb",
    x: interaction.point.x, y: interaction.point.y,
    heightMeters: interaction.action === "story" || interaction.action === "review" ? 1.55 : 0.95,
  }));
}

/** 바닥에 맞춰 제작한 가구만 로더 기본 받침 5cm를 실제 바닥 윗면 높이로 교체한다. */
function roomFloorOffset(asset: StudioThreeGeneratedAsset, roomId: string) {
  if (!asset.grounded) return {};
  // 작업실은 교실 바닥, 전시실은 건물 받침, 다른 방은 공통 바닥 패널 위에 선다.
  const floor = roomId === "personal-atelier" ? 0.12 * 1.16 - 0.09
    : roomId === "review-gallery" ? 0.012 : 0.015 + 0.035 / 2;
  return { elevationMeters: floor - 0.05 };
}

/** 2D/3D에서 같은 방의 같은 위치를 가리키도록 활성 manifest의 방 사각형으로 배치한다. */
export function studioThreeGeneratedProps(manifest?: StudioVirtualSpaceWorldManifest): readonly StudioThreeModelProp[] {
  if (!manifest) return [];
  const props: StudioThreeModelProp[] = STUDIO_THREE_GENERATED_ASSETS.flatMap((asset) => {
    const room = manifest.rooms.find((candidate) => asset.rooms.includes(candidate.id));
    return room ? [{
      id: asset.id, url: asset.url, heightMeters: asset.heightMeters,
      x: room.x + room.width * asset.offset[0], y: room.y + room.height * asset.offset[1],
      ...roomFloorOffset(asset, room.id),
      ...(asset.animated ? { animated: true } : {}),
    }] : [];
  });
  for (const placement of ENVIRONMENT_GENERATED_PLACEMENTS) {
    if (!manifest.rooms.some((room) => room.id === placement.roomId)) continue;
    const asset = STUDIO_THREE_GENERATED_ASSETS.find((candidate) => candidate.id === placement.assetId);
    if (asset) props.push({ id: asset.id, url: asset.url, heightMeters: asset.heightMeters, x: placement.x, y: placement.y,
      ...roomFloorOffset(asset, placement.roomId) });
  }
  return props;
}
