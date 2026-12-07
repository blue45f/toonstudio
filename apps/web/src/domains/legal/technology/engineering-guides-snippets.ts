export const ADOPTION_SNIPPET_WASM64 = `type WasmAddr = number | bigint;

export async function bootstrapUnifiedWasmRuntime(url: string) {
  const bytes = await fetch(url).then((r) => r.arrayBuffer());
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exports = instance.exports as Record<string, unknown>;
  const isMemory64 = typeof (exports.get_scratch_ptr as () => WasmAddr)() === "bigint";
  const toPtr = (offset: number): WasmAddr => (isMemory64 ? BigInt(offset) : offset);
  return { exports, isMemory64, toPtr };
}`;

export const ADOPTION_SNIPPET_TILE_BAKER = `export function commitSettledStrokeToTile(
  activeStrokes: StrokeRecord[],
  tileBaker: TileBitmapBaker,
  maxActiveTail = 16,
) {
  while (activeStrokes.length > maxActiveTail) {
    const settled = activeStrokes.shift()!;
    const dirtyTiles = tileBaker.intersectTiles256(settled.bounds);
    tileBaker.rasterizeIntoDirtyTiles(settled, dirtyTiles);
  }
}`;

export const ADOPTION_SNIPPET_OPFS_CRDT = `export async function persistTileAndBroadcastCrdt(
  opfsRoot: FileSystemDirectoryHandle,
  tileKey: string,
  rgbaBytes: Uint8Array,
  ydoc: Y.Doc,
) {
  const file = await opfsRoot.getFileHandle(tileKey, { create: true });
  const writable = await file.createWritable();
  await writable.write(rgbaBytes);
  await writable.close();
  ydoc.getMap<string>("tile-revisions").set(tileKey, crypto.randomUUID());
}`;

export const ADOPTION_SNIPPET_WEBGPU_FALLBACK = `export function compositeLayerWithFallback(
  gpuLane: WebGpuComputeLane | null,
  canvas2d: CanvasRenderingContext2D,
  frame: LayerFrame,
): "webgpu" | "canvas2d-fallback" {
  if (gpuLane && !gpuLane.isDeviceLost()) {
    if (gpuLane.tryDispatchCompute(frame)) return "webgpu";
  }
  canvas2d.drawImage(frame.fallbackSurface, frame.x, frame.y);
  return "canvas2d-fallback";
}`;

export const ADOPTION_SNIPPET_ROUTE_PRELOAD = `const preloadedRoutes = new Set<string>();

export function registerRoutePreloader(routeKey: string, loader: () => Promise<unknown>) {
  return () => {
    if (preloadedRoutes.has(routeKey)) return;
    preloadedRoutes.add(routeKey);
    void loader().catch(() => preloadedRoutes.delete(routeKey));
  };
}`;

export const ADOPTION_SNIPPET_RATCHET_GATE = `export function assertZeroNewBaselineDebt(
  currentViolations: readonly string[],
  ratchetBaseline: ReadonlySet<string>,
) {
  const added = currentViolations.filter((item) => !ratchetBaseline.has(item));
  if (added.length > 0) {
    throw new Error(\`New ratchet debt rejected (\${added.length}): \${added.join(", ")}\`);
  }
}`;
