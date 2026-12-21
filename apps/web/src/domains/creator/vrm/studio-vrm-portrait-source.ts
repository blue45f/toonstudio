/** 기본 URL로 연 인물과 원고에 첨부한 동일한 인물을 함께 확인한다. */
export const LUMI_PORTRAIT_SOURCE = Object.freeze({
  file: "sample.vrm",
  bytes: 10_776_032,
  sha256: "12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2",
});

export type StudioVrmPortraitSource = { readonly bundledUrl: string } | { readonly contentHash: string };
