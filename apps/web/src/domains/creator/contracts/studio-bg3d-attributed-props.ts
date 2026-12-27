/** 배포본의 해시와 원본 작업을 한 쌍으로 기록한다. 사용자 모델을 파일명으로 식별하지 않는다. */
const license = Object.freeze({
  origin: "ai-generated-free-plan",
  author: "blue45f",
  generator: "varco-3d",
  provider: "VARCO 3D",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  attributionRequired: true,
  commercialUse: true,
  externalResources: 0,
} as const);

function attributedModel(input: {
  readonly id: string;
  readonly title: string;
  readonly byteSize: number;
  readonly sha256: `sha256:${string}`;
  readonly taskId: string;
  readonly sourceHash: `sha256:${string}`;
  readonly skinned?: boolean;
  readonly removedFragment?: true;
  /** VARCO 시안을 참고해 따로 모델링한 경우 sourceHash는 직접 만든 비압축 GLB의 해시다. */
  readonly authoredFromReference?: true;
}) {
  const { id, title, sha256, byteSize, taskId, sourceHash, skinned } = input;
  const changes = input.authoredFromReference ? "시안 참고 · 툰스튜디오에서 구조·치수·재질 직접 제작" : (skinned ? "축척·의상 관절 가중치·재질·텍스처 보정" : "축척·재질·텍스처 보정")
    + (input.removedFragment ? "·분리된 조각 제거" : "");
  const changesEn = input.authoredFromReference
    ? "Geometry, proportions and finishes modeled independently in ToonStudio."
    : (skinned
    ? "Adjusted scale, garment skinning, materials and texture size, optimized for the web."
    : "Adjusted scale, materials and texture size, optimized for the web.")
    + (input.removedFragment ? " Removed a detached mesh fragment." : "");
  return Object.freeze({
    id, title, sha256, byteSize, changesEn,
    provenance: Object.freeze({
      ...license,
      ...(input.authoredFromReference && {
        origin: "original-procedural-with-cc-by-reference" as const, generator: "toonstudio-procedural" as const,
      }),
      providerTaskId: taskId, sourceUrl: `https://3d.varco.ai/myAssets/${taskId}`, sourceGlbSha256: sourceHash,
      attribution: `${title} · ${license.author} · ${license.provider} · ${license.license} · ${changes}`,
      blenderVersion: "4.3.2",
    } as const),
  } as const);
}

export const POTTERY_WHEEL = Object.freeze({
  id: "pottery-wheel",
  title: "Mini Electric Pottery Wheel",
  sha256: "sha256:567fc5ae83dc08aaa7ccfec124db03289fe785f4fe819f59f7db5e2888a96cc2",
  byteSize: 4055152,
  changesEn: "Modified housing, wheelhead, scale, materials and UVs.",
  provenance: Object.freeze({
    ...license,
    providerTaskId: "1a1f3adf-5c56-4102-a36b-8186aef17a3d",
    sourceUrl: "https://3d.varco.ai/myAssets/1a1f3adf-5c56-4102-a36b-8186aef17a3d",
    sourceGlbSha256: "sha256:450cfc5a4ea2324faef0dfbfa468d97e07746f2cd66da58e78c9c730dfbae160",
    attribution: "Mini Electric Pottery Wheel · blue45f · VARCO 3D · CC BY 4.0 · 본체·회전판·축척·재질·UV 보정",
    blenderVersion: "5.3.0",
  } as const),
} as const);

export const CERAMIC_SHELVES = attributedModel({
  id: "ceramic-workshop", title: "Ceramic Studio Shelves", byteSize: 2451948,
  sha256: "sha256:94ce2f0c3edc41de3b05c7df5c9e46e20852aa7e0ee32dd5c599afda21b79caf",
  taskId: "5f032db4-06d4-457e-bdde-ba3ff5281569",
  sourceHash: "sha256:94d14ec37315c320390db1a1765c80a7c755c1c009f1f811008e6b27bb3c2980",
});

export const GALLERY_CURATOR = attributedModel({
  id: "gallery-runner", title: "Gallery Curator", byteSize: 2501212,
  sha256: "sha256:dafc9fc13136ae41e89f19a148b552c40f234b72cda9dcce464f1cbb5622a500",
  taskId: "ccdc61a4-53eb-4cca-b0e7-81c859f483f2",
  sourceHash: "sha256:50d769123f8e7572db31cb3703080ef1106a635510c3aa385f162e9a819463f9",
  skinned: true, removedFragment: true,
});

export const STAR_ATLAS_KEEPER = attributedModel({
  id: "heroine-scribe", title: "Star Atlas Keeper", byteSize: 2474948,
  sha256: "sha256:9ec03a2b810b388058896eab32951e1993ade48c34e08378c56324c0727693a4",
  taskId: "75388fd7-577a-464b-b319-3f0564fe953b",
  sourceHash: "sha256:8fa57cc31b48c77464c67795b32d19780c30f289705b8271ee27f0890a4743b3",
  skinned: true,
});

export const POTTERY_MENTOR = attributedModel({
  id: "pottery-mentor", title: "Pottery Teacher", byteSize: 2796668,
  sha256: "sha256:8d71634f049c1bb394fb565e8f85047bb0d1527ea493546c133ba2334ae755de",
  taskId: "22175b0c-3b53-401f-aba2-f623f0c66919",
  sourceHash: "sha256:13558e5f221a1d01da6ec09b7914f4a96a3577a326c537d9f2d5481837a05aee",
  skinned: true, removedFragment: true,
});

export const ARCHIVE_WINDOW = attributedModel({
  id: "moon-bookcase", title: "Observatory Bookshelves", byteSize: 1109136,
  sha256: "sha256:155dba4d40226139f1e7462066cf4550373f38dafdbdc10af01c9163a21d4aae",
  taskId: "c9e64783-7785-4b8c-90ea-01e122d1e165",
  sourceHash: "sha256:f250e35a4580166e30a7c435b80ddab652f70d962dbdee661620a86f360a1ae5",
  authoredFromReference: true,
});

export const CERAMIC_MARKET = attributedModel({
  id: "ceramic-market", title: "Weekend Pottery Stall", byteSize: 478792,
  sha256: "sha256:a638012140e55d8a7b1528bb53ffcb052033916ab5ebbd2ff83fe36e540db714",
  taskId: "8b076158-cebc-4289-a686-90bfd53b632a",
  sourceHash: "sha256:c55f3215f579af01f78f7dfff655e554af056a387a705ebe34cd94c3516ce165",
  authoredFromReference: true,
});

export const PHOTO_STOREFRONT = attributedModel({
  id: "city-photo-kiosk", title: "Twilight Photo Studio", byteSize: 359160,
  sha256: "sha256:d01dfb5db9633c2ee674a837ee02e19938c87eff6d36ece38fbf67d38c192563",
  taskId: "e378c2aa-0e20-48da-8ca1-d17d492e4caf",
  sourceHash: "sha256:0ed0f3c1bec891aa9f1e47bea79dcdc0e85439cd3b8e4ba5604059c9864984fa",
  authoredFromReference: true,
});

export const HANOK_TEAHOUSE = attributedModel({
  id: "teahouse-porch", title: "Hanok Tea Room", byteSize: 861412,
  sha256: "sha256:d4fe292c1372c47e3792a3158e797252434c5d27d5adf76f05dfc1ae44cee1ba",
  taskId: "2131a1a8-21e7-49a4-9d81-ffd970a8c867",
  sourceHash: "sha256:d05691a3d30496da37b455caae77e69be2befb7dacc32a4a0a8f981b606f82ba",
  authoredFromReference: true,
});

export type AttributedStageModel = typeof POTTERY_WHEEL | ReturnType<typeof attributedModel>;

export const OBSERVATORY_KEY = attributedModel({
  id: "eclipse-key", title: "Observatory Key", byteSize: 679512,
  sha256: "sha256:5f07ccc39c6356fbf415a3aec8665370fe8a3aab45a369d1acc981ab0ab0b1d1",
  taskId: "130d9b69-487a-4aa4-b748-8570d6aabd0c",
  sourceHash: "sha256:af0def3ff2230f2763f644ac3f8ba3f37b8cf96ca2c5bbfb2815de14715cce6f",
  authoredFromReference: true,
});

export const PETAL_CUP = attributedModel({
  id: "cafe-handled-cup", title: "Blue Petal Cup", byteSize: 326192,
  sha256: "sha256:74304f86f453aab3aa67e791c1970e11581b48d3d34695d383c456ca1c2828c7",
  taskId: "9aa8a403-521c-4878-bf4a-d4d90490bd31",
  sourceHash: "sha256:512f39aca04f4aba9784ca5315c1905a5cdc30fc96dfe5ef2b92094ca10075b1",
  authoredFromReference: true,
});

export const FOLDING_CAMERA = attributedModel({
  id: "album-camera", title: "Brass Film Camera", byteSize: 658400,
  sha256: "sha256:15fb9c4b3bb1dd23ae5e8abdd21d7e44537c1db983cdd52fbe54be5c6a8ceebc",
  taskId: "f3f19de7-8155-47c2-bdf2-4cfbc91e3067",
  sourceHash: "sha256:718cfb473b15b40d2b89d050a1a2e433d679f95f260092275bd2f88a17bc1069",
  authoredFromReference: true,
});

export const MAGNOLIA_VASE = attributedModel({
  id: "clay-flower-vase", title: "Magnolia Celadon Vase", byteSize: 408524,
  sha256: "sha256:8fc40e01cb82ab36afb8b09fb72592882bd2ebf271cbe959ab101b59dedd87f7",
  taskId: "80d37a0b-2373-4548-8fb7-172ac300fb2c",
  sourceHash: "sha256:54030d3bde781d57a0386a74ccbee393e09cf4f25255055d9c93897c6378c13a",
  authoredFromReference: true,
});

export const LEATHER_SATCHEL = attributedModel({
  id: "ceramic-courier", title: "Workshop Satchel", byteSize: 796824,
  sha256: "sha256:21a586473843a06f428d223fcc379c683b24bd69b46e9fbb594de9864c0385c3",
  taskId: "8d3d3fbc-0856-46c9-80e0-c2afc42cec82",
  sourceHash: "sha256:1d8601c3f5341ec310714444bb89b29646f0caf99a8a574d3697449282c29695",
  authoredFromReference: true,
});

export const WORKSHOP_STOOL = attributedModel({
  id: "caster-wheel-bench", title: "Studio Stool", byteSize: 403712,
  sha256: "sha256:b527c7d685f7a7d90982988bfac4b2c859d0873d47644b3eeaaf48e89c167fb3",
  taskId: "ed9ef79b-4f5a-48fd-a00c-0dc388edd65a",
  sourceHash: "sha256:950b52281f714cda2c6a250ba806cb14d33b61394f7bfaf0b769e4b17079c755",
  authoredFromReference: true,
});

export const ATTRIBUTED_STAGE_MODELS: readonly AttributedStageModel[] = Object.freeze([
  POTTERY_WHEEL, POTTERY_MENTOR, GALLERY_CURATOR, STAR_ATLAS_KEEPER, CERAMIC_SHELVES,
  ARCHIVE_WINDOW, CERAMIC_MARKET, PHOTO_STOREFRONT, HANOK_TEAHOUSE,
  OBSERVATORY_KEY, PETAL_CUP, FOLDING_CAMERA,
  MAGNOLIA_VASE, LEATHER_SATCHEL, WORKSHOP_STOOL,
]);

export function findAttributedStageModel(hash: string): AttributedStageModel | undefined {
  return ATTRIBUTED_STAGE_MODELS.find(model => model.sha256 === hash);
}

export function matchesAttributedPropRights(rights: {
  readonly status?: unknown;
  readonly commercialUse?: unknown;
  readonly licenseName?: unknown;
  readonly attributionRequired?: unknown;
  readonly attribution?: unknown;
}, model?: AttributedStageModel): boolean {
  return rights.status === "licensed" && rights.commercialUse === true
    && rights.licenseName === license.license && rights.attributionRequired === true
    && (model
      ? rights.attribution === model.provenance.attribution
      : ATTRIBUTED_STAGE_MODELS.some(item => item.provenance.attribution === rights.attribution));
}
