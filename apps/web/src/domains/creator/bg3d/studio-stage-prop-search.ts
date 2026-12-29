import { STUDIO_ARCADE_CABINET, STUDIO_CAMPFIRE } from "./studio-catalog-prop-surface";
import { findStudioBg3dEssentialAsset, resolveStudioBg3dRefinedV8PropCounterpart, type StudioBg3dEssentialAssetEntry } from "./studio-bg3d-essential-pose-prop-catalog";
import { STUDIO_STAGE_QUICK_PROP_CATALOG, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";

type FileIdentity = readonly [byteLength: number, sha256: string];

// 실제 파일의 바닥 외접 반경과 높이를 쓴다. 같은 형상의 원본·정밀형은 실측값을 공유한다.
// 공중 소품은 최초 위치에서 바닥 아래로 내려가지 않도록 아랫면까지의 높이를 따로 둔다.
type PropBounds = readonly [radiusMeters: number, heightMeters: number, liftMeters?: number];
// 인물 옆에 놓는 네 가구는 기존 카드와 실측 배치 정보를 그대로 쓴다.
const files: readonly (readonly [id: string, bounds: PropBounds, original: FileIdentity, refined?: FileIdentity, refinedBounds?: PropBounds])[] = [
  ["original-3d-blackboard", [0.96, 2.059], [250864, "a816e61c7037f5d9243e7bf45640e183a5582af205530ea9c918b61077bcc66e"],
    [2305120, "0141e551853bd3338aaef6993533bc653a5c21e057f703d270fc9b0cfafc030d"]],
  ["original-3d-chair", [0.3, 0.96524], [230228, "21f0e8770735bc502c67b246bea6239545f864ec9a6886575888518eb3c310a4"],
    [893008, "2936c9f4d805612cc45b0b223c5a1f4a9733941f750310b1dda62bc8c4b5c466"], [0.3, 0.96578]],
  ["original-3d-desk", [0.68, 0.75361], [174580, "dd62458384eb5265b440bd61455527644016e835d9103ac8ada1dfb16dc92359"],
    [575508, "9e576a5ddf3e728445fa971f71456e0a495132768e7855e5e93f2483673d42d0"]],
  ["original-3d-round-table", [0.74, 0.75125], [145004, "b47bcd5b756c43872841249d0b40c7f3ba575ca408693cc6f832cc151acd3d56"]],
  ["original-3d-sofa", [1.01, 0.89957], [622584, "473e24e1bcd0b0dfb41e0db3ace41b51d24863f2f9bdd4b4d1e36a8e0035e7ed"],
    [1147256, "a7960fed9faf9aee48784d3a32bd600114d183a945ebe8b65e4157c752645acb"]],
  ["original-3d-adaptive-power-wheelchair", [0.63, 1.04031], [518864, "7b3b0fea2f3db4fe494fb85875e812a8624f21f616a980566f5d9e49608f69b2"]],
  ["original-3d-arcade-game-cabinet", [0.6, 1.835], [STUDIO_ARCADE_CABINET.byteLength, STUDIO_ARCADE_CABINET.sha256]],
  ["original-3d-bathtub", [0.47, 0.63046], [270628, "e81760111949a3bd112ad86273d86defd836173e3cb58ab68a7f77418854b8ab"]],
  ["original-3d-bonsai-tree", [0.14, 0.26004], [729424, "c620eb13c1c26b7c9fb3968877dbe87181a7088f69ce118ad550c814f5a14043"]],
  ["original-3d-campfire", [0.52, 0.49164], [STUDIO_CAMPFIRE.byteLength, STUDIO_CAMPFIRE.sha256]],
  ["original-3d-cyberpunk-hoverbike", [1.18, 0.6992, 0.129], [391888, "ed8348bb03a360c2aaa7b8ef024e3dc4c4049912826e604f6aa23a2e385bd080"]],
  ["original-3d-cyberpunk-motorcycle", [1.1, 0.907], [389248, "b16a1173acecdc0aee8502e878c22f5102043d5d7369ed39f23e33ecb1c2d5bb"]],
  ["original-3d-fireplace", [0.82, 1.335], [339152, "ba789566ab1538baabe71ed231922d2d0ed82a0bdfd1e2fc530b642b9f6e25c5"]],
  ["original-3d-grandfather-clock", [0.33, 1.98], [457964, "d90487081c82f309396e118dd8f36b22a95e9735e12d745cb299ef5d1a9157f9"]],
  ["original-3d-hanging-sign", [0.25, 0.469, 1.73], [331028, "c7b324301f4e53588b26ec899697c9630f79953cae9dc7bbc96da044d3fede97"],
    [1496384, "50e83093b080aa9e9150a7facbbc33d56419b0e9523f3d88163edbd39ed77660"]],
  ["original-3d-kitchen-stove", [0.45, 0.97054], [1419448, "4baa2c7a2fa5cc76e5db33a2e3f0eccb36c78744d93c2e11807dfe71d1469d24"]],
  ["original-3d-mailbox", [0.2, 1.04], [151660, "586b2a648aa840e923292085a204d0f14063640ce904c7f266dfbb6b349ed1ac"],
    [683028, "ba4467ee7baaf3ae0676ba68bb1efe1cbacc615de1cb9a91e65b48cf201300e7"]],
  ["original-3d-mech-turret", [0.52, 0.47323], [483564, "ea048d88b630f575dfa117ad051df7647d4618307c99538a71a5221e1a0a6ad4"]],
  ["original-3d-robot-pet", [0.23, 0.442], [323972, "dfe78e1cd18aa4b893c49cf69039b253907ce4500f8f5f62d6dea39eebca2b0e"],
    [452044, "139072f87d13cd431f5ffaf50e278bb92bbde850f946a6fee43bc68321c8edfa"]],
  ["original-3d-royal-throne", [0.77, 2.215], [366648, "4e6238efd4049e2072c29b0dff0c1abf68a093561e2b40a65df5815ec55a46ae"]],
  ["original-3d-scifi-drone-bot", [0.61, 0.627, 1.18], [374188, "ca3498de7414a1c3f06734bb592aee58e02db258549f1ad226d71f305cd8d90d"]],
  ["original-3d-steampunk-airship", [1.25, 1.27, 1.35], [391812, "227a383fd8bfe16bcdddb9b0dee575d9d76e16a54009f10470c8fc341cb89251"]],
  ["original-3d-street-food-cart", [0.6, 1.59973], [406908, "bf9e7a6c8d2ca9a1c485e8d30bf2093b8397c268434a1573322425bea7ff35c2"]],
  ["original-3d-street-lamp", [0.71, 3.34], [403532, "6cc67354c4fd0b9bba249a6e17a5bbae6d35748f8d32963f233fc4f9eb9b9ec8"]],
  ["original-3d-tea-set", [0.22, 0.15375], [1005524, "b4985242409103ae7ce3d8b396c086afa2c2dc746cb5f8f872fe3b6bcb7902a3"]],
  ["original-3d-traffic-light", [0.38, 2.76], [297892, "2bd83cc4dab2e0ec074d3ab3b68f7ea383f16b3b5c75c708bbd768be95c082f7"],
    [587072, "408b34f7a57fdcab57c0900bfd0ff3603ea4dd2f12c2d7056043c88ce48a7a14"]],
  ["original-3d-wishing-well", [0.86, 2.735], [469540, "164a2261fe50cb708bb7edcca5bf4c418653953be59df4ffc9ff9e421420bb65"]],
];

// 인물 편집에서 쓰는 약칭도 찾을 수 있게 한다. 저장하는 이름은 각 파일의 프리셋 이름이다.
const aliases = new Map<string, readonly [string, string]>([
  ["original-3d-arcade-game-cabinet", ["아케이드 게임기", "Arcade cabinet"]],
  ["original-3d-cyberpunk-hoverbike", ["SF 호버바이크", "Cyber hoverbike"]],
  ["original-3d-cyberpunk-motorcycle", ["사이버 바이크", "Cyberpunk motorcycle"]],
  ["original-3d-hanging-sign", ["매달린 간판", "Hanging sign"]],
  ["original-3d-mech-turret", ["메카 터렛", "Mech turret"]],
  ["original-3d-scifi-drone-bot", ["SF 탐사 드론", "Scifi drone"]],
  ["original-3d-steampunk-airship", ["스팀펑크 비행선", "Steampunk airship"]],
  ["original-3d-street-lamp", ["도시 네온 가로등", "Street lamp"]],
]);

function stageProp(original: StudioBg3dEssentialAssetEntry, asset: StudioBg3dEssentialAssetEntry,
  [byteLength, sha256]: FileIdentity, [radiusMeters, heightMeters, liftMeters]: PropBounds, paired: boolean): StudioStageActorCatalogEntry {
  const refined = asset !== original;
  const names = aliases.get(original.id);
  const mount = original.mount ?? "free";
  return {
    id: asset.id, essentialCatalogId: asset.id, kind: "stage-prop",
    labelKo: asset.labelKo, labelEn: asset.labelEn,
    summaryKo: names?.[0] ?? original.labelKo, summaryEn: names?.[1] ?? original.labelEn,
    badgeKo: refined ? "개선형" : paired ? "원본" : mount === "floor" ? "바닥에 놓기" : "자유 배치",
    badgeEn: refined ? "Refined" : paired ? "Original" : mount === "floor" ? "Place on floor" : "Free placement",
    assetUrl: asset.glbUrl, byteLength, sha256, rightsLicenseTier: asset.license, defaultHeightMeters: null, mount,
    besideCast: { radiusMeters, heightMeters, ...(liftMeters !== undefined && { liftMeters }) },
    // 원본의 대체 이미지가 다른 판본의 사진인 경우가 있어 해당 파일의 미리보기만 쓴다.
    ...(refined && asset.previewUrl ? { thumbnailUrl: asset.previewUrl } : {}),
  };
}

export const STAGE_SEARCH_PROPS: readonly StudioStageActorCatalogEntry[] = files.flatMap(([id, bounds, source, refinement, refinedBounds]) => {
  const original = findStudioBg3dEssentialAsset(id);
  if (original?.category !== "original-scene-prop-3d") return [];
  const refined = refinement && resolveStudioBg3dRefinedV8PropCounterpart(original);
  const entries = [stageProp(original, original, source, bounds, Boolean(refined))];
  if (refined && refinement) entries.push(stageProp(original, refined, refinement, refinedBounds ?? bounds, true));
  return entries;
});

// 검증된 장면은 첨부 해시로, 정적 요소 카드는 내장 경로로만 원본을 판별한다.
const displayProps = [...STAGE_SEARCH_PROPS, ...STUDIO_STAGE_QUICK_PROP_CATALOG]
  .filter(item => item.besideCast && item.rightsLicenseTier === "CC0-1.0");
const displayHashes = new Set(displayProps.map(item => "sha256:" + item.sha256));
const displayUrls = new Set<string>(displayProps.map(item => item.assetUrl));

export function canCombineStageProp(identity: { readonly hash: string } | { readonly url: string }) {
  return "hash" in identity ? displayHashes.has(identity.hash) : displayUrls.has(identity.url);
}

export function findStageCatalogProp(catalogId: string) {
  return STAGE_SEARCH_PROPS.find(entry => entry.id === catalogId)
    ?? STUDIO_STAGE_QUICK_PROP_CATALOG.find(entry => entry.besideCast && entry.essentialCatalogId === catalogId);
}
