/** 배포 파일과 원고의 출처를 대조하는 데 필요한 값만 둔다. */
export const POTTERY_WHEEL = Object.freeze({
  id: "pottery-wheel",
  title: "Mini Electric Pottery Wheel",
  sha256: "sha256:567fc5ae83dc08aaa7ccfec124db03289fe785f4fe819f59f7db5e2888a96cc2",
  byteSize: 4055152,
  provenance: Object.freeze({
    origin: "ai-generated-free-plan",
    author: "blue45f",
    generator: "varco-3d",
    provider: "VARCO 3D",
    providerTaskId: "1a1f3adf-5c56-4102-a36b-8186aef17a3d",
    sourceUrl: "https://3d.varco.ai/myAssets/1a1f3adf-5c56-4102-a36b-8186aef17a3d",
    sourceGlbSha256: "sha256:450cfc5a4ea2324faef0dfbfa468d97e07746f2cd66da58e78c9c730dfbae160",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    attributionRequired: true,
    attribution: "Mini Electric Pottery Wheel · blue45f · VARCO 3D · CC BY 4.0 · 본체·회전판·축척·재질·UV 보정",
    commercialUse: true,
    externalResources: 0,
    blenderVersion: "5.3.0",
  } as const),
} as const);

export function matchesAttributedPropRights(rights: {
  readonly status?: unknown;
  readonly commercialUse?: unknown;
  readonly licenseName?: unknown;
  readonly attributionRequired?: unknown;
  readonly attribution?: unknown;
}): boolean {
  return rights.status === "licensed" && rights.commercialUse === true
    && rights.licenseName === POTTERY_WHEEL.provenance.license && rights.attributionRequired === true
    && rights.attribution === POTTERY_WHEEL.provenance.attribution;
}
