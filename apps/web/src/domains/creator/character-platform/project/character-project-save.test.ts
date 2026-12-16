import { unzipSync } from "fflate";
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene } from "three";
import { describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { buildCharacterProjectFile } from "./character-project-save";
import { FIXTURE_MODEL_ID, fixtureDocument, fixturePngBytes } from "./character-project.test-fixture";

const raster = vi.hoisted(() => ({ read: vi.fn(), encode: vi.fn() }));
vi.mock("../../vrm/studio-vrm-raster-capture", () => ({
  captureStudioVrmRgba: raster.read,
  encodeStudioVrmCapturePngBlob: raster.encode,
}));

describe("캐릭터 프로젝트 썸네일", () => {
  it.each([true, false])("촬영 권한에 따라 정면 전신 사진만 선택적으로 저장한다 (%s)", async (allowed) => {
    const scene = new Scene();
    const root = new Group();
    root.add(new Mesh(new BoxGeometry(0.6, 1.8, 0.4)));
    scene.add(root);
    const camera = new PerspectiveCamera(8, 0.4);
    camera.position.set(0.3, -0.6, -0.2);
    const h = vrmPoserHostFixture({
      activeModelId: FIXTURE_MODEL_ID,
      libraryEntries: [{ id: FIXTURE_MODEL_ID, source: "sqlite-opfs", name: "루미" }],
      vrm: { scene: root, meta: { metaVersion: "1" } },
      captureRef: { current: { gl: {}, scene, camera } },
      acquireVrmCaptureOperation: vi.fn().mockReturnValue(allowed),
      releaseVrmCaptureOperation: vi.fn(),
      acquireVrmCaptureHelperLease: vi.fn().mockReturnValue(vi.fn()),
    });
    const png = fixturePngBytes();
    raster.read.mockReset().mockReturnValue(new Uint8ClampedArray(256 * 320 * 4).fill(255));
    raster.encode.mockReset().mockResolvedValue(new Blob([png.slice()]));
    const result = await buildCharacterProjectFile({
      h, document: fixtureDocument(), presets: [], projectId: "project-portrait", createdAt: "2026-12-01T00:00:00.000Z",
      dependencies: { readStoredModel: async () => null },
    });
    const files = unzipSync(result.bytes);
    expect(files["state/character-document-v3.json"]).toBeDefined();
    expect(h.acquireVrmCaptureOperation).toHaveBeenCalledExactlyOnceWith("export", "portrait");
    if (!allowed) {
      expect(raster.read).not.toHaveBeenCalled();
      expect(h.releaseVrmCaptureOperation).not.toHaveBeenCalled();
      expect(files["thumbnail.png"]).toBeUndefined();
      expect(result.notes.some((note) => note.code === "thumbnail-skipped")).toBe(true);
      return;
    }
    expect(h.releaseVrmCaptureOperation).toHaveBeenCalledExactlyOnceWith("export");
    expect(raster.read).toHaveBeenCalledOnce();
    const portrait: PerspectiveCamera = raster.read.mock.calls[0]![2];
    expect(portrait).not.toBe(camera);
    expect(portrait.position.z).toBeGreaterThan(1);
    expect(files["thumbnail.png"]).toEqual(png);
  });
});
