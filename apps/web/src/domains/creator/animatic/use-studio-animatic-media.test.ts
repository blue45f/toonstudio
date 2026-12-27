// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ANIMATIC_WORKSPACE_LIMITS, createStudioAnimaticWorkspace } from "./studio-animatic-workspace";
import type { StudioAnimaticWorkspaceRepository } from "./studio-animatic-workspace-persistence";
import { decodeStudioAnimaticAudio, useStudioAnimaticMedia } from "./use-studio-animatic-media";

function pngHeaderBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubAudioGlobals(options: { durationSec: number; sampleRate: number; channels: number; length: number }) {
  const decodeAudioData = vi.fn(async () => ({
    duration: options.durationSec,
    numberOfChannels: options.channels,
    length: options.length,
    getChannelData: () => new Float32Array(0),
  }));
  const close = vi.fn(async () => undefined);
  class MockAudio {
    preload = "";
    duration = options.durationSec;
    onloadedmetadata: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      queueMicrotask(() => this.onloadedmetadata?.());
    }
    removeAttribute() {}
    load() {}
  }
  class MockAudioContext {
    sampleRate = options.sampleRate;
    decodeAudioData = decodeAudioData;
    close = close;
  }
  vi.stubGlobal("Audio", MockAudio);
  vi.stubGlobal("AudioContext", MockAudioContext);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:audio-test");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  return { decodeAudioData, close };
}

describe("useStudioAnimaticMedia remaining decoded-memory budget", () => {
  it("rejects audio before decodeAudioData when remaining budget is exhausted or too small for duration * sampleRate", async () => {
    const { decodeAudioData } = stubAudioGlobals({ durationSec: 10, sampleRate: 48_000, channels: 1, length: 480_000 });
    await expect(decodeStudioAnimaticAudio(new Blob([Uint8Array.of(1, 2, 3)]), 0)).rejects.toThrow("256MB");
    await expect(decodeStudioAnimaticAudio(new Blob([Uint8Array.of(1, 2, 3)]), 1_000)).rejects.toThrow("256MB");
    expect(decodeAudioData).not.toHaveBeenCalled();
  });

  it("rejects multichannel audio that exceeds remainingBytes after decodeAudioData", async () => {
    const { decodeAudioData } = stubAudioGlobals({ durationSec: 1, sampleRate: 48_000, channels: 8, length: 48_000 });
    await expect(decodeStudioAnimaticAudio(new Blob([Uint8Array.of(1, 2, 3)]), 1_000_000)).rejects.toThrow("256MB");
    expect(decodeAudioData).toHaveBeenCalledOnce();
  });

  it("passes remaining decoded byte budget after PNGs so oversized audio rejects before decoding", async () => {
    const { decodeAudioData } = stubAudioGlobals({ durationSec: 100, sampleRate: 48_000, channels: 2, length: 4_800_000 });
    const pngBytes = pngHeaderBytes(8_000, 8_000);
    const closeBitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 8_000, height: 8_000, close: closeBitmap })));

    const pngHash = `sha256:${"a".repeat(64)}` as const;
    const audioHash = `sha256:${"b".repeat(64)}` as const;
    const base = createStudioAnimaticWorkspace([{ id: "page-1", canvasH: 1280 }], "ep-1");
    const workspace = {
      ...base,
      artwork: [{ pageId: "page-1", asset: { hash: pngHash, bytes: pngBytes.byteLength, mime: "image/png" }, width: 8_000, height: 8_000, documentWidth: 720, documentHeight: 1280 }],
      audio: [{ id: "a1", name: "ost", asset: { hash: audioHash, bytes: 100, mime: "audio/wav" }, durationMs: 100_000, startMs: 0, trimStartMs: 0, trimEndMs: 100_000, volume: 1, muted: false, waveform: [0.5] }],
    };
    const repository = {
      getAsset: vi.fn(async (ref: { hash: string }) => (ref.hash === pngHash ? pngBytes : Uint8Array.of(1, 2, 3, 4))),
    } as unknown as StudioAnimaticWorkspaceRepository;

    const { result } = renderHook(() => useStudioAnimaticMedia(workspace, repository));
    await waitFor(() => expect(result.current.busy).toBe(false));

    expect(ANIMATIC_WORKSPACE_LIMITS.assetBytes - 8_000 * 8_000 * 4).toBeLessThan(100 * 48_000 * 4);
    expect(result.current.error).toContain("256MB");
    expect(decodeAudioData).not.toHaveBeenCalled();
    expect(closeBitmap).toHaveBeenCalled();
  });
});
