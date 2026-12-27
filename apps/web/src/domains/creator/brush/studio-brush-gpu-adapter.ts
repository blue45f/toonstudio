export interface StudioBrushGpuAdapterProbeInfo {
  readonly isFallbackAdapter?: boolean | null;
}

export function isNonFallbackStudioBrushGpuAdapter(
  adapterInfo: StudioBrushGpuAdapterProbeInfo | null | undefined,
): boolean {
  return (
    adapterInfo !== null &&
    adapterInfo !== undefined &&
    adapterInfo.isFallbackAdapter === false
  );
}
