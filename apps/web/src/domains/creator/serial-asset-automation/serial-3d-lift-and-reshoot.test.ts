import { describe, expect, it, vi } from "vitest";

import type { Bg3dVerifiedStoredRecord } from "../bg3d/bg3d-model-library";
import type {
  StudioLift3dLibraryPorts,
  StudioLift3dRightsDeclaration,
} from "../lift3d/studio-lift3d-library-handoff";
import { consumeBg3dCameraHandoff } from "../reverse-kit/reverse-perspective-estimator";
import type { SerialCutRgbaInput } from "./serial-asset-automation-types";
import {
  GLTF_BINARY_MAGIC,
  MAX_RESHOOT_FRAME_DIMENSION,
  SERIAL_3D_RESHOOT_PRESETS,
  convertSerialCutAssetTo3dAndReshoot,
  registerSerial3dBundleInBg3dLibrary,
  renderSerial3dReshootFrame,
} from "./serial-3d-lift-and-reshoot";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function createCharacterCutoutFixture(size = 64): SerialCutRgbaInput {
  const data = new Uint8ClampedArray(size * size * 4);
  const cx = size * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const headDx = (x - cx) / (size * 0.16);
      const headDy = (y - size * 0.24) / (size * 0.14);
      const inHead = headDx * headDx + headDy * headDy <= 1;
      const torsoDx = (x - cx) / (size * 0.22);
      const torsoDy = (y - size * 0.62) / (size * 0.3);
      const inTorso = torsoDx * torsoDx + torsoDy * torsoDy <= 1;
      if (!inHead && !inTorso) continue;
      const o = (y * size + x) * 4;
      data[o] = inHead ? 236 : 74;
      data[o + 1] = inHead ? 198 : 118;
      data[o + 2] = inHead ? 172 : 186;
      data[o + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

function countDistinctShadedLuminances(rgba: Uint8ClampedArray): number {
  const bins = new Set<number>();
  for (let i = 0; i < rgba.length; i += 4) {
    if ((rgba[i + 3] ?? 0) < 128) continue;
    const luma = Math.round(
      0.2126 * (rgba[i] ?? 0) + 0.7152 * (rgba[i + 1] ?? 0) + 0.0722 * (rgba[i + 2] ?? 0),
    );
    bins.add(luma);
  }
  return bins.size;
}

function countTransparentPixels(rgba: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if ((rgba[i] ?? 0) === 0) count += 1;
  }
  return count;
}

function mockStoredRecord(): Bg3dVerifiedStoredRecord {
  return {
    id: "mock-model-record",
  } as unknown as Bg3dVerifiedStoredRecord;
}

describe("연재 컷 Lift3D GLB 변환 · 6앵글 CPU 재촬영 엔진", () => {
  it("웹툰 연출 실전 6앵글 프리셋을 고유 ID 와 한글 라벨로 제공한다", () => {
    expect(SERIAL_3D_RESHOOT_PRESETS).toHaveLength(6);
    const ids = new Set(SERIAL_3D_RESHOOT_PRESETS.map((preset) => preset.id));
    expect(ids.size).toBe(6);
    for (const preset of SERIAL_3D_RESHOOT_PRESETS) {
      expect(preset.labelKo.trim().length).toBeGreaterThan(0);
    }
  });

  it("컷아웃 원화를 glTF 매직 GLB 와 6앵글 셀 음영·투명 배경 선화 프레임으로 변환한다", () => {
    const cutout = createCharacterCutoutFixture(64);
    const storage = createMemoryStorage();
    const estimate = {
      perspectiveKind: "two-point" as const,
      horizonYRatio: 0.46,
      pitchDeg: 8,
      angleId: "eye-level" as const,
      fovDegrees: 44,
      lensId: "standard" as const,
      confidence: 0.72,
    };

    const result = convertSerialCutAssetTo3dAndReshoot(cutout, {
      name: "주인공 기준 입체",
      subject: "character",
      liftResolution: 32,
      frameWidth: 96,
      frameHeight: 96,
      inkColorHex: "#1c1824",
      storage,
      perspectiveEstimate: estimate,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { bundle } = result;
    const header = new DataView(
      bundle.glbBytes.buffer,
      bundle.glbBytes.byteOffset,
      bundle.glbBytes.byteLength,
    );
    expect(header.getUint32(0, true)).toBe(GLTF_BINARY_MAGIC);
    expect(header.getUint32(4, true)).toBe(2);
    expect(bundle.metrics.groundY).toBe(0);
    expect(bundle.metrics.closed).toBe(true);
    expect(bundle.metrics.topologyErrorCount).toBe(0);
    expect(bundle.metrics.triangleCount).toBeGreaterThan(100);
    expect(bundle.frames).toHaveLength(6);

    for (const frame of bundle.frames) {
      expect(frame.width).toBe(96);
      expect(frame.height).toBe(96);
      expect(frame.shadedRgba.byteLength).toBe(96 * 96 * 4);
      expect(frame.lineartRgba.byteLength).toBe(96 * 96 * 4);
      expect(frame.coverageRatio).toBeGreaterThan(0.05);
      expect(frame.inkPixelCount).toBeGreaterThan(20);
      expect(countDistinctShadedLuminances(frame.shadedRgba)).toBeGreaterThanOrEqual(2);
      expect(countTransparentPixels(frame.lineartRgba)).toBeGreaterThan(96 * 96 * 0.25);
    }

    expect(bundle.cameraHandoff).not.toBeNull();
    expect(bundle.cameraHandoff?.href).toContain("/studio/bg3d?refCamera=");
    const consumed = consumeBg3dCameraHandoff(storage, bundle.cameraHandoff?.id);
    expect(consumed?.estimate).toEqual(estimate);

    const repeated = convertSerialCutAssetTo3dAndReshoot(cutout, {
      name: "주인공 기준 입체",
      subject: "character",
      liftResolution: 32,
      frameWidth: 96,
      frameHeight: 96,
      inkColorHex: "#1c1824",
    });
    expect(repeated.ok).toBe(true);
    if (!repeated.ok) return;
    expect(repeated.bundle.metrics.meshHash).toBe(bundle.metrics.meshHash);
    expect(repeated.bundle.glbBytes.byteLength).toBe(bundle.glbBytes.byteLength);
  });

  it("bg3d 등록 시 권리 선언 가드와 카메라 투시 핸드오프를 강제한다", async () => {
    const cutout = createCharacterCutoutFixture(64);
    const converted = convertSerialCutAssetTo3dAndReshoot(cutout, {
      name: "소품 테스트",
      subject: "prop",
      liftResolution: 28,
      frameWidth: 64,
      frameHeight: 64,
    });
    expect(converted.ok).toBe(true);
    if (!converted.ok) return;

    const saveVerifiedModel = vi.fn(async () => mockStoredRecord());
    const ports: StudioLift3dLibraryPorts = { saveVerifiedModel };

    const rejected = await registerSerial3dBundleInBg3dLibrary(
      converted.bundle,
      { status: "licensed", commercialUse: true } as unknown as StudioLift3dRightsDeclaration,
      { ports },
    );
    expect(rejected.ok).toBe(false);
    expect(saveVerifiedModel).not.toHaveBeenCalled();

    const unknownSaved = await registerSerial3dBundleInBg3dLibrary(
      converted.bundle,
      { status: "unknown", commercialUse: true },
      { ports },
    );
    expect(unknownSaved.ok).toBe(true);
    if (!unknownSaved.ok) return;
    expect(unknownSaved.rights).toEqual({ status: "unknown", commercialUse: false });
    expect(saveVerifiedModel).toHaveBeenCalledTimes(1);

    const storage = createMemoryStorage();
    const ownedSaved = await registerSerial3dBundleInBg3dLibrary(
      converted.bundle,
      { status: "owned", commercialUse: true },
      {
        ports,
        storage,
        perspectiveEstimate: {
          perspectiveKind: "one-point",
          horizonYRatio: 0.5,
          pitchDeg: 0,
          angleId: "eye-level",
          fovDegrees: 40,
          lensId: "standard",
          confidence: 0.6,
        },
      },
    );
    expect(ownedSaved.ok).toBe(true);
    if (!ownedSaved.ok) return;
    expect(ownedSaved.rights).toEqual({ status: "owned", commercialUse: true });
    expect(ownedSaved.cameraHandoff?.href).toContain("/studio/bg3d?refCamera=");
    expect(consumeBg3dCameraHandoff(storage, ownedSaved.cameraHandoff?.id)).not.toBeNull();

    const tampered = await registerSerial3dBundleInBg3dLibrary(
      { ...converted.bundle, glbBytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) },
      { status: "public-domain", commercialUse: true },
      { ports },
    );
    expect(tampered.ok).toBe(false);
  });

  it("프레임 해상도 상한을 검증하고 핸드오프 저장 실패 시 부분 성공과 경고를 반환한다", async () => {
    const cutout = createCharacterCutoutFixture(64);
    const oversizedConvert = convertSerialCutAssetTo3dAndReshoot(cutout, {
      name: "초과 테스트",
      frameWidth: MAX_RESHOOT_FRAME_DIMENSION + 1,
      frameHeight: 64,
    });
    expect(oversizedConvert.ok).toBe(false);
    if (!oversizedConvert.ok) {
      expect(oversizedConvert.code).toBe("invalid-frame-size");
    }

    expect(() =>
      renderSerial3dReshootFrame(
        {
          positions: new Float32Array(0),
          normals: new Float32Array(0),
          uvs: new Float32Array(0),
          indices: new Uint32Array(0),
          vertexCount: 0,
          triangleCount: 0,
        },
        { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
        SERIAL_3D_RESHOOT_PRESETS[0]!,
        { width: MAX_RESHOOT_FRAME_DIMENSION + 1, height: 64 },
      ),
    ).toThrow(/최대 2048px/);

    const failingStorage: Storage = {
      ...createMemoryStorage(),
      setItem() {
        throw new Error("Quota exceeded");
      },
    };
    const estimate = {
      perspectiveKind: "one-point" as const,
      horizonYRatio: 0.5,
      pitchDeg: 0,
      angleId: "eye-level" as const,
      fovDegrees: 40,
      lensId: "standard" as const,
      confidence: 0.6,
    };

    const convertedWithStorageError = convertSerialCutAssetTo3dAndReshoot(cutout, {
      name: "핸드오프 실패 테스트",
      subject: "prop",
      liftResolution: 24,
      frameWidth: 48,
      frameHeight: 48,
      storage: failingStorage,
      perspectiveEstimate: estimate,
    });
    expect(convertedWithStorageError.ok).toBe(true);
    if (!convertedWithStorageError.ok) return;
    expect(convertedWithStorageError.bundle.cameraHandoff).toBeNull();
    expect(convertedWithStorageError.bundle.warnings.some((w) => w.includes("Quota exceeded"))).toBe(true);

    const saveVerifiedModel = vi.fn(async () => mockStoredRecord());
    const partialSaved = await registerSerial3dBundleInBg3dLibrary(
      convertedWithStorageError.bundle,
      { status: "owned", commercialUse: true },
      {
        ports: { saveVerifiedModel },
        storage: failingStorage,
        perspectiveEstimate: estimate,
      },
    );
    expect(partialSaved.ok).toBe(true);
    if (!partialSaved.ok) return;
    expect(saveVerifiedModel).toHaveBeenCalledTimes(1);
    expect(partialSaved.record).toBeDefined();
    expect(partialSaved.cameraHandoff).toBeNull();
    expect(partialSaved.warning).toContain("라이브러리에 저장했지만");
  });
});
