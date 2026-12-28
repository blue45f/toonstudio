/** 편집기 코드를 미리 받지 않고 마켓에서 브러시를 이어서 편집하려는 요청인지 확인한다. */
export function hasMarketplaceBrushStudioIntent(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has("marketAuthoring")
    || params.has("marketResource")
    || params.get("assetKind") === "brush";
}
