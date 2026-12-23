import { describe, expect, it, vi } from "vitest";

import { classifyStudioCapabilityTier } from "../studio-capability-tier";

import {
  FIELD_DEVICE_TIER_POLICIES,
  evaluateAssetAgainstDeviceTier,
  probeFieldDeviceGuard,
  probeModernWebApis,
  resolveFieldDeviceTierId,
  startLocalPsdFolderWatch,
  type FieldDeviceGuardGlobalsLike,
  type FileSystemChangeRecordLike,
} from "./studio-field-device-guard";
import { inspectBrowserDroppedAssetHeader } from "./studio-psd-handoff-convention";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

function makeFullLimits() {
  return {
    maxBufferSize: 1 * GIB,
    maxStorageBufferBindingSize: 512 * MIB,
    maxUniformBufferBindingSize: 65_536,
    maxComputeWorkgroupStorageSize: 32_768,
    maxComputeInvocationsPerWorkgroup: 256,
    maxTextureDimension2D: 16_384,
    maxTextureDimension3D: 2_048,
    maxStorageBuffersPerShaderStage: 8,
  };
}

function makeStandardLimits() {
  return {
    maxBufferSize: 512 * MIB,
    maxStorageBufferBindingSize: 256 * MIB,
    maxUniformBufferBindingSize: 65_536,
    maxComputeWorkgroupStorageSize: 16_384,
    maxComputeInvocationsPerWorkgroup: 256,
    maxTextureDimension2D: 8_192,
    maxTextureDimension3D: 2_048,
    maxStorageBuffersPerShaderStage: 8,
  };
}

function makePsdHeaderBytes(width = 1600, height = 20000): Uint8Array {
  const buf = new Uint8Array(26);
  const view = new DataView(buf.buffer);
  buf[0] = 0x38;
  buf[1] = 0x42;
  buf[2] = 0x50;
  buf[3] = 0x53;
  view.setUint16(4, 1, false);
  view.setUint16(12, 4, false);
  view.setUint32(14, height, false);
  view.setUint32(18, width, false);
  view.setUint16(22, 8, false);
  view.setUint16(24, 3, false);
  return buf;
}

describe("studio-field-device-guard (실시간 기기 성능 적응형 티어 가드 · 6대 웹 API · 로컬 PSD 감시)", () => {
  it("full / standard / unsupported 스냅샷을 3단계 적응형 티어 정책으로 정확히 매핑한다", () => {
    const fullClass = classifyStudioCapabilityTier({
      webgpuAvailable: true,
      adapterAvailable: true,
      limits: makeFullLimits(),
      hardwareConcurrency: 12,
      deviceMemoryGb: 16,
    });
    expect(resolveFieldDeviceTierId(fullClass)).toBe("high-performance-pc");

    const stdClass = classifyStudioCapabilityTier({
      webgpuAvailable: true,
      adapterAvailable: true,
      limits: makeStandardLimits(),
      hardwareConcurrency: 6,
      deviceMemoryGb: 8,
    });
    expect(resolveFieldDeviceTierId(stdClass)).toBe("standard-desktop-tablet");

    const lowMemClass = classifyStudioCapabilityTier({
      webgpuAvailable: true,
      adapterAvailable: true,
      limits: makeStandardLimits(),
      hardwareConcurrency: 4,
      deviceMemoryGb: 2,
    });
    expect(resolveFieldDeviceTierId(lowMemClass)).toBe("mobile-low-memory-safe");

    const unsupportedClass = classifyStudioCapabilityTier({
      webgpuAvailable: false,
      adapterAvailable: false,
    });
    expect(resolveFieldDeviceTierId(unsupportedClass)).toBe("mobile-low-memory-safe");
  });

  it("6대 최신 웹 API(WASM64, OPFS, OffscreenCanvas, navigator.ink, FileSystemObserver, showDirectoryPicker)를 안전하게 탐지한다", async () => {
    const fullGlobals: FieldDeviceGuardGlobalsLike = {
      navigator: {
        gpu: {
          requestAdapter: async () => ({
            limits: makeFullLimits(),
            features: new Set(["timestamp-query", "shader-f16"]),
          }),
        },
        hardwareConcurrency: 12,
        deviceMemory: 16,
        storage: { getDirectory: async () => ({}) },
        ink: { requestPresenter: async () => ({}) },
      },
      WebAssembly: {
        Memory: class FakeWasm64Memory {
          constructor(desc: { readonly index?: string }) {
            if (desc.index !== "i64") throw new Error("expected i64");
          }
        },
      },
      OffscreenCanvas: class FakeOffscreenCanvas {},
      FileSystemObserver: class FakeObserver {
        observe = async () => {};
        disconnect = () => {};
      },
      showDirectoryPicker: async () => ({ name: "ep49" }),
    };

    const report = await probeFieldDeviceGuard(fullGlobals);
    expect(report.deviceTierId).toBe("high-performance-pc");
    expect(report.supportedApiCount).toBe(6);
    expect(report.folderWatchSupported).toBe(true);
    expect(report.webApis.map((a) => a.id)).toEqual([
      "wasm64",
      "opfs",
      "offscreenCanvas",
      "ink",
      "fileSystemObserver",
      "showDirectoryPicker",
    ]);

    // 빈 환경(SSR/Safari/Firefox 유사)에서도 throw 없이 안전하게 false 반환
    const emptyApis = probeModernWebApis({});
    expect(emptyApis.every((a) => a.supported === false)).toBe(true);
  });

  it("기기 티어별 파일 크기·3D 직로딩 가드 판정을 정확히 내린다", () => {
    const skpBytes = new TextEncoder().encode("SketchUp Model 22.0.354");
    const skp150MiB = inspectBrowserDroppedAssetHeader(skpBytes, "hall.skp", 150 * MIB);

    const pcVerdict = evaluateAssetAgainstDeviceTier(
      skp150MiB,
      FIELD_DEVICE_TIER_POLICIES["high-performance-pc"],
    );
    expect(pcVerdict.level).toBe("allow");

    const stdVerdict = evaluateAssetAgainstDeviceTier(
      skp150MiB,
      FIELD_DEVICE_TIER_POLICIES["standard-desktop-tablet"],
    );
    expect(stdVerdict.level).toBe("warn");
    expect(stdVerdict.headlineKo).toContain("128~192 MiB");

    const mobileVerdict = evaluateAssetAgainstDeviceTier(
      skp150MiB,
      FIELD_DEVICE_TIER_POLICIES["mobile-low-memory-safe"],
    );
    expect(mobileVerdict.level).toBe("block");
    expect(mobileVerdict.actionKo).toContain("PC에서 열어 주세요");
    // 배포하지 않은 명령이나 없는 분할 로드를 권하지 않는다.
    expect(JSON.stringify([FIELD_DEVICE_TIER_POLICIES, mobileVerdict])).not.toMatch(/toonstudio|컴패니언|스트리밍/u);
  });

  it("showDirectoryPicker + FileSystemObserver 지원 시 .psd 변경 이벤트를 받아 헤더 재검증을 트리거하고 미지원 시 폴백을 안내한다", async () => {
    const unsupported = await startLocalPsdFolderWatch({
      globals: {},
      onPsdChanged: () => {},
    });
    expect(unsupported.supported).toBe(false);
    if (!unsupported.supported) {
      expect(unsupported.reasonKo).toContain("드래그&드롭");
    }

    const observerState: {
      callback: ((records: readonly FileSystemChangeRecordLike[]) => void) | null;
    } = { callback: null };
    const disconnectSpy = vi.fn();
    const observeSpy = vi.fn(async () => {});
    const onPsdChanged = vi.fn();

    const mockGlobals: FieldDeviceGuardGlobalsLike = {
      showDirectoryPicker: async () => ({ name: "ep49_cuts" }),
      FileSystemObserver: class MockFsObserver {
        constructor(cb: (records: readonly FileSystemChangeRecordLike[]) => void) {
          observerState.callback = cb;
        }
        observe = observeSpy;
        disconnect = disconnectSpy;
      },
    };

    const handle = await startLocalPsdFolderWatch({
      globals: mockGlobals,
      onPsdChanged,
    });
    expect(handle.supported).toBe(true);
    if (!handle.supported) return;

    expect(handle.directoryName).toBe("ep49_cuts");
    expect(observeSpy).toHaveBeenCalledTimes(1);

    const psdBytes = makePsdHeaderBytes(1600, 24000);
    const fakeFile = {
      name: "CUT_003_ep49.psd",
      size: 42 * MIB,
      slice: () => ({
        arrayBuffer: async () => psdBytes.buffer,
      }),
    } as unknown as File;

    // 무관한 .txt 파일은 무시하고 .psd 변경만 콜백 전달
    observerState.callback?.([
      { type: "modified", relativePathComponents: ["notes.txt"], changedHandle: { name: "notes.txt" } },
      {
        type: "modified",
        relativePathComponents: ["CUT_003", "CUT_003_ep49.psd"],
        changedHandle: { name: "CUT_003_ep49.psd", getFile: async () => fakeFile },
      },
    ]);

    await vi.waitFor(() => {
      expect(onPsdChanged).toHaveBeenCalledTimes(1);
    });

    const event = onPsdChanged.mock.calls[0][0];
    expect(event.fileName).toBe("CUT_003_ep49.psd");
    expect(event.detectedCutId).toBe("CUT_003");
    expect(event.inspection?.validHeader).toBe(true);
    expect(event.inspection?.widthPx).toBe(1600);

    handle.stop();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });
});
