import { describe, expect, it } from "vitest";

import { peekStudioRasterReplayErrorInfo } from "./studio-producer-error-i18n-live-raster-loader";

describe("peekStudioRasterReplayErrorInfo", () => {
  it("rejects prototype keys and unknown error codes before entering the lazy resolver", () => {
    expect(peekStudioRasterReplayErrorInfo({ name: "StudioRasterReplayRuntimeError", code: "toString" })).toBeNull();
    expect(peekStudioRasterReplayErrorInfo({ name: "StudioRasterReplayRuntimeError", code: "constructor" })).toBeNull();
    expect(peekStudioRasterReplayErrorInfo({ name: "StudioRasterReplayRuntimeError", code: "__proto__" })).toBeNull();
    expect(peekStudioRasterReplayErrorInfo({ name: "StudioRasterReplayRuntimeError", code: "not-a-real-code" })).toBeNull();
    expect(peekStudioRasterReplayErrorInfo({ name: "OtherError", code: "asset-download-failed" })).toBeNull();
  });

  it("accepts registered replay error codes and preserves params", () => {
    expect(
      peekStudioRasterReplayErrorInfo({
        name: "StudioRasterReplayRuntimeError",
        code: "asset-download-failed",
        params: { assetId: "asset-1" },
      }),
    ).toEqual({ code: "asset-download-failed", params: { assetId: "asset-1" } });
  });
});
