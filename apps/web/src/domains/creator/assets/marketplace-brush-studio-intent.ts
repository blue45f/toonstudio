/** Keep explicit marketplace brush-resume intent separate from the lazy editor. */
export function hasMarketplaceBrushStudioIntent(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has("marketAuthoring")
    || params.has("marketResource")
    || params.get("assetKind") === "brush";
}
