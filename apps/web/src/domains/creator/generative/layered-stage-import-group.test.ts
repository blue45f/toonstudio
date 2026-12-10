import { describe, expect, it, vi } from "vitest";
import { decodeLayeredPsdOrPsb, encodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";
import { createInitialWorkbenchState, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { addLayeredPsdGroup } from "./layered-stage-import-group";
import { retainedDocumentBytes } from "./layered-stage-document-memory";
import { exportWorkbenchToLayeredPsd } from "./layered-stage-storage-and-psd";

vi.mock("./layered-stage-storage-authority", () => ({
  WorkbenchStorageConflictError: class extends Error {}, captureLayeredStageStorageGuard: vi.fn(),
}));

function source() {
  return encodeLayeredPsdOrPsb({ format: "psd", canvasWidth: 2, canvasHeight: 1, layers: [{
    kind: "folder", id: "same-id", name: "원래 그룹", visible: true, opacity: 1, blendMode: "normal", children: [{
      kind: "raster", id: "image", name: "반투명 선", visible: true, opacity: 1, blendMode: "normal",
      x: 0, y: 0, width: 2, height: 1, rgba: new Uint8Array([200, 20, 30, 128, 0, 0, 0, 0]),
    }],
  }] });
}
function previous(): WorkbenchDocumentState {
  return { ...createInitialWorkbenchState(), title: "작업 중인 원고", canvasWidth: 1, canvasHeight: 1,
    activeLayerId: "same-id", layers: [{ kind: "raster", id: "same-id", parentId: null,
      name: "보존할 원본", stage: "background", visible: true, opacity: 1, blendMode: "normal",
      x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array([20, 30, 220, 255]), characterId: null, commercialRights: null }] };
}

describe("가져온 PSD 레이어 그룹", () => {
  it("기존 원고·원본 픽셀과 참조를 유지하고 같은 ID의 새 계층을 별도로 추가한다", () => {
    const old = previous(); const bytes = source(); const snapshot = bytes.slice();
    const result = addLayeredPsdGroup(old, bytes, "분리 결과.psd");
    expect(result.documentId).toBe(old.documentId);
    expect(result.title).toBe(old.title);
    expect(result.characters).toBe(old.characters);
    expect(result.layers.at(-1)).toBe(old.layers[0]);
    expect(result.layers).toHaveLength(4);
    expect(new Set(result.layers.map((layer) => layer.id)).size).toBe(4);
    expect(result.layers[1]?.parentId).toBe(result.layers[0]?.id);
    expect(result.layers[2]?.parentId).toBe(result.layers[1]?.id);
    expect(result.canvasWidth).toBe(2); expect(result.canvasHeight).toBe(1);
    expect(old.canvasWidth).toBe(1); expect(old.layers).toHaveLength(1);
    expect(bytes).toEqual(snapshot);
  });

  it("PSD 재출력·재열기에서 알파와 두 원본을 보존한다", () => {
    const result = addLayeredPsdGroup(previous(), source(), "분리 결과.psd");
    const decoded = decodeLayeredPsdOrPsb(exportWorkbenchToLayeredPsd(result));
    const rasters = decoded.layers.filter((layer) => layer.kind === "raster");
    expect(rasters.map((layer) => layer.name)).toEqual(["반투명 선", "보존할 원본"]);
    expect(rasters[0]?.rgba).toEqual(new Uint8Array([200, 20, 30, 128, 0, 0, 0, 0]));
    expect(rasters[1]?.rgba).toEqual(new Uint8Array([20, 30, 220, 255]));
  });

  it("가로·세로를 합친 캔버스가 한도를 넘으면 기존 원고를 바꾸지 않는다", () => {
    const old = { ...previous(), canvasWidth: 1, canvasHeight: 16_384 };
    const wide = encodeLayeredPsdOrPsb({ format: "psd", canvasWidth: 16_384, canvasHeight: 1,
      layers: [{ kind: "raster", id: "wide", name: "넓은 원고", visible: true, opacity: 1, blendMode: "normal",
        x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) }] });
    expect(() => addLayeredPsdGroup(old, wide, "큰 원고.psd")).toThrow(/픽셀/u);
    expect(old.layers).toHaveLength(1); expect(old.canvasWidth).toBe(1);
  });

  it("손상된 파일은 기존 레이어를 유지한 채 거부한다", () => {
    const old = previous();
    expect(() => addLayeredPsdGroup(old, new Uint8Array([1, 2, 3]), "잘못된.psd")).toThrow();
    expect(old.layers[0]?.id).toBe("same-id");
  });

  it("공유 픽셀을 중복 계산하지 않고 Undo의 다른 버퍼를 함께 센다", () => {
    const old = previous();
    const next = addLayeredPsdGroup(old, source(), "분리 결과.psd");
    expect(retainedDocumentBytes([old, old])).toBe(4);
    expect(retainedDocumentBytes([next, old])).toBe(12);
  });

  it("Undo와 큰 합성 이미지의 예산을 픽셀 디코드 전에 거부한다", () => {
    const bytes = source();
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    header.setUint32(14, 4096); header.setUint32(18, 4096);
    // 합성 데이터는 아직 작은 원본이다. 디코드까지 진행하면 손상 오류가 나지만 예산이 먼저 막아야 한다.
    expect(() => addLayeredPsdGroup(previous(), bytes, "큰 합성.psd", 70 * 1024 * 1024)).toThrow(/메모리/u);
  });
});
