// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadBlob } from "../export/studio-export";
import { decodeStudioLift3dFile, type StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import { encodeStudioLift3dUncompressedPng } from "../lift3d/studio-lift3d-sample-presets";
import { readStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";
import { StudioReverseAssetKitPanel } from "./StudioReverseAssetKitPanel";
import {
  buildReverseProp, checkReversePropGrip, downloadReverseProp, prepareReverseProp, sendReverseProp, type PlaceReverseProp,
} from "./reverse-prop-lift";
import { buildConfirmedPanelImportRightsForDataUrl, extractPropWithSlimSam, type ExtractPropDeps } from "./slimsam-prop-extractor";
import { useApp } from "@/shared/lib/store";

vi.mock("../lift3d/studio-lift3d-image-decode", () => ({ decodeStudioLift3dFile: vi.fn() }));
vi.mock("../lift3d/StudioLift3dPreview", () => ({
  StudioLift3dPreview: ({ textureUrl }: { textureUrl: string }) => <output data-testid="texture">{textureUrl}</output>,
}));
vi.mock("../export/studio-export", () => ({ downloadBlob: vi.fn() }));

const width = 24;
const height = 24;
function png(pixels: Uint8ClampedArray, w = width, h = height) {
  const bytes = encodeStudioLift3dUncompressedPng(w, h, pixels);
  return { dataUrl: "data:image/png;base64," + btoa(Array.from(bytes, x => String.fromCharCode(x)).join("")), bytes };
}
function image(opaque = false) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const surface = opaque || (x >= 4 && x < 20 && y >= 3 && y < 21 && (y < 15 || x < 12));
      pixels.set([15, y * 8, 155, surface ? 255 : 0], (y * width + x) * 4);
    }
  }
  const { dataUrl, bytes } = png(pixels);
  const decoded: StudioLift3dDecodedFile = {
    source: { pixels, width, height }, fileName: "prop.png", naturalWidth: width, naturalHeight: height, bytes,
    texture: { bytes, mimeType: "image/png" }, mimeType: "image/png",
  };
  return { pixels, dataUrl, decoded, source: { sourceDataUrl: dataUrl, sourceFileName: "prop.png", confirmed: true, extracted: null } };
}
function handProp(hole = false, edges: "margin" | "card" | "pieces" = "margin") {
  const card = edges === "card";
  const width = card ? 54 : 64, height = card ? 100 : 112;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = card ? 0 : 6; y < (card ? height : 106); y++) {
    for (let x = card ? 0 : 5; x < (card ? width : 59); x++) {
      if (hole && x >= 25 && x <= 38 && y >= 44 && y <= 58) continue;
      pixels.set([x < 15 ? 10 : 219, 137, 78, 255], (y * width + x) * 4);
    }
  }
  if (edges === "pieces") {
    for (let y = 45; y < 49; y++) for (let x = 0; x < 3; x++) pixels.set([40, 100, 240, 255], 4 * (y * width + x));
  }
  const { dataUrl, bytes } = png(pixels, width, height);
  const decoded: StudioLift3dDecodedFile = {
    source: { pixels, width, height }, fileName: "card.png", naturalWidth: width, naturalHeight: height, bytes,
    texture: { bytes, mimeType: "image/png" }, mimeType: "image/png",
  };
  return { dataUrl, decoded };
}

function blobBytes(blob: Blob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
const next = () => screen.getByRole("button", { name: "장면에 놓기" });
const consent = () => screen.getByRole("checkbox", { name: /이용 허락을 받은/u });
const direct = () => screen.getByRole("button", { name: "투명 PNG로 바로 입체화" });
const originalGeneration = useApp.getState().authGeneration;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  useApp.setState({ authGeneration: originalGeneration });
});

describe("원고에서 뽑은 3D 소품", () => {
  it("여백 없는 카드는 전체 판을 선택할 때만 입체화하고, 권리 확인과 14cm 배치를 유지한다", async () => {
    const { dataUrl, decoded } = handProp(false, "card");
    const place = vi.fn<PlaceReverseProp>(async () => true);
    vi.mocked(decodeStudioLift3dFile).mockResolvedValue(decoded);
    render(<StudioReverseAssetKitPanel propsOnly initialSourceDataUrl={dataUrl} onPlaceProp={place} />);
    const plate = () => screen.findByRole("button", { name: "그림 전체를 얇은 판으로 만들기" });
    fireEvent.click(consent());
    fireEvent.click(direct());
    await plate();
    expect(screen.queryByTestId("texture")).toBeNull();
    expect(screen.queryByRole("button", { name: "장면에 놓기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(place).not.toHaveBeenCalled();
    fireEvent.click(direct());
    fireEvent.click(await plate());
    expect(screen.getByLabelText("두께")).toHaveProperty("value", "9");
    fireEvent.click(screen.getByRole("button", { name: "손 소품 14cm" }));
    await screen.findByText(/얇은 판 모양이에요/u, {}, { timeout: 5_000 });
    expect(screen.getByTestId("texture").textContent).toBe(dataUrl);
    expect(screen.queryByRole("button", { name: "가장 큰 부분만 쓰기" })).toBeNull();
    expect(screen.getByRole("button", { name: "GLB 파일 받기" })).toHaveProperty("disabled", true);
    fireEvent.click(next());
    await screen.findByText("장면에 놓았어요.");
    expect(place).toHaveBeenCalledOnce();
    expect(place.mock.calls[0]?.[1]).toEqual({ status: "unknown", commercialUse: false });
    expect(place.mock.calls[0]?.[3]).toBeCloseTo(0.14, 6);
    expect(decodeStudioLift3dFile).toHaveBeenCalledTimes(2);
  });

  it("분리된 조각을 뺀 미리보기와 파일·배치에 같은 PNG를 쓰고 원래 조각과 설정도 복원한다", async () => {
    const create = vi.fn((_blob: Blob) => "blob:main-piece");
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    });
    const { dataUrl, decoded } = handProp(false, "pieces");
    vi.mocked(decodeStudioLift3dFile).mockResolvedValue(decoded);
    const place = vi.fn<PlaceReverseProp>(async () => true);
    render(<StudioReverseAssetKitPanel propsOnly initialSourceDataUrl={dataUrl} onPlaceProp={place} />);
    fireEvent.click(consent());
    fireEvent.click(direct());
    const isolate = await screen.findByRole("button", { name: "가장 큰 부분만 쓰기" });
    fireEvent.click(screen.getByRole("button", { name: "손 소품 14cm" }));
    fireEvent.click(screen.getByRole("button", { name: "얇게" }));
    fireEvent.click(screen.getByRole("button", { name: "좌우 반전" }));
    fireEvent.click(screen.getByRole("button", { name: "장면 조명" }));
    await screen.findByText(/이 모양은 쥐기 어려워요/u, {}, { timeout: 5_000 });
    fireEvent.change(screen.getByLabelText("원화 이용 권리"), { target: { value: "owned" } });
    fireEvent.click(isolate);
    const download = screen.getByRole("button", { name: "GLB 파일 받기" });
    expect(next()).toHaveProperty("disabled", true);
    expect(download).toHaveProperty("disabled", true);
    await screen.findByText(/얇은 판 모양이에요/u, {}, { timeout: 5_000 });
    expect(screen.getByTestId("texture").textContent).toBe("blob:main-piece");
    const preview = create.mock.calls[0]?.[0];
    if (!preview) throw new Error("분리한 미리보기 누락");
    fireEvent.click(download);
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
    const saved = vi.mocked(downloadBlob).mock.calls[0]?.[0];
    if (!saved) throw new Error("저장한 GLB 누락");
    fireEvent.click(next());
    await screen.findByText("장면에 놓았어요.");
    const placed = place.mock.calls[0]?.[0];
    if (!placed) throw new Error("장면 배치 파일 누락");
    const bytes = await blobBytes(placed);
    const exported = await blobBytes(saved);
    expect(bytes.length).toBe(exported.length);
    expect(bytes.every((value, i) => value === exported[i])).toBe(true);
    const texture = await blobBytes(preview);
    const { binary } = readStudioVrmExportGlb(bytes);
    const offset = binary.length - Math.ceil(texture.length / 4) * 4;
    expect(binary.slice(offset, offset + texture.length)).toEqual(texture);
    fireEvent.click(screen.getByRole("button", { name: "모든 조각 다시 쓰기" }));
    expect(revoke).toHaveBeenCalledWith("blob:main-piece");
    expect((await screen.findByTestId("texture")).textContent).toBe(dataUrl);
    expect(screen.getByLabelText("높이")).toHaveProperty("value", "14");
    expect(screen.getByLabelText("두께")).toHaveProperty("value", "9");
    expect(screen.getByRole("button", { name: "좌우 반전" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "장면 조명" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("원화 이용 권리")).toHaveProperty("value", "owned");
    expect(decodeStudioLift3dFile).toHaveBeenCalledOnce();
  });

  it("40cm 기본값에서 손 소품 14cm를 고르면 완성 치수와 실제 장면에 건넨 GLB의 모양이 맞는다", async () => {
    const { dataUrl, decoded } = handProp();
    vi.mocked(decodeStudioLift3dFile).mockResolvedValue(decoded);
    const place = vi.fn<PlaceReverseProp>(async () => true);
    render(<StudioReverseAssetKitPanel propsOnly initialSourceDataUrl={dataUrl} onPlaceProp={place} />);
    fireEvent.click(consent());
    fireEvent.click(direct());
    await screen.findByText(/높이 9~25cm/u);
    const slider = screen.getByLabelText(/^높이/u);
    expect(slider).toHaveProperty("value", "40");
    fireEvent.click(screen.getByRole("button", { name: "손 소품 14cm" }));
    expect(slider).toHaveProperty("value", "14");
    expect(next()).toHaveProperty("disabled", true);
    await screen.findByText(/둥근 통 모양이에요/u, {}, { timeout: 5_000 });
    fireEvent.click(screen.getByRole("button", { name: "얇게" }));
    fireEvent.click(screen.getByRole("button", { name: "좌우 반전" }));
    expect(screen.queryByText(/둥근 통 모양이에요/u)).toBeNull();
    await screen.findByText(/얇은 판 모양이에요/u);
    const model = buildReverseProp(decoded, "그림 카드", {
      heightCm: 14, thicknessPercent: 9, flatBack: false, mirrorX: true,
    });
    expect(model.widthMeters).toBeCloseTo(0.14 * 53 / 99, 4);
    expect(model.depthMeters).toBeCloseTo(0.14 * 0.09, 3);
    const size = screen.getByText(/완성 크기/u).textContent;
    expect(size).toContain("높이 140 mm");
    expect(size).toContain("너비 " + Math.round(model.widthMeters * 10_000) / 10 + " mm");
    expect(size).toContain("두께 " + Math.round(model.depthMeters * 10_000) / 10 + " mm");
    fireEvent.click(next());
    await screen.findByText("장면에 놓았어요.");
    expect(place).toHaveBeenCalledOnce();
    const saved = place.mock.calls[0];
    if (!saved) throw new Error("배치한 원화 소품이 없어요.");
    expect(saved[3]).toBeCloseTo(0.14, 6);
    const { binary } = readStudioVrmExportGlb(await blobBytes(saved[0]));
    const { positions, normals, uvs, indices } = model.glb.buffers;
    const vertices = new Float32Array(binary.buffer, binary.byteOffset, positions.length);
    const indexOffset = binary.byteOffset + positions.byteLength + normals.byteLength + uvs.byteLength;
    const triangles = new Uint32Array(binary.buffer, indexOffset, indices.length);
    expect(vertices.every((value, i) => value === positions[i])).toBe(true);
    expect(triangles.every((value, i) => value === indices[i])).toBe(true);
    expect(decodeStudioLift3dFile).toHaveBeenCalledOnce();
  });

  it("같은 높이여도 구멍이 있으면 손 소품으로 권하지 않고 일반 배치는 허용한다", async () => {
    const { dataUrl, decoded } = handProp(true);
    vi.mocked(decodeStudioLift3dFile).mockResolvedValue(decoded);
    const place = vi.fn<PlaceReverseProp>(async () => true);
    render(<StudioReverseAssetKitPanel propsOnly initialSourceDataUrl={dataUrl} onPlaceProp={place} />);
    fireEvent.click(consent());
    fireEvent.click(direct());
    await screen.findByTestId("texture");
    fireEvent.click(screen.getByRole("button", { name: "얇게" }));
    fireEvent.click(screen.getByRole("button", { name: "손 소품 14cm" }));
    await screen.findByText(/이 모양은 쥐기 어려워요/u, {}, { timeout: 5_000 });
    expect(screen.queryByRole("button", { name: "가장 큰 부분만 쓰기" })).toBeNull();
    expect(next()).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: "기본 40cm" }));
    await screen.findByText(/높이 9~25cm/u);
    expect(screen.getByLabelText("두께")).toHaveProperty("value", "9");
    fireEvent.click(next());
    await screen.findByText("장면에 놓았어요.");
    expect(place.mock.calls[0]?.[3]).toBeCloseTo(0.4, 6);
    const cancelled = new AbortController();
    cancelled.abort();
    const model = buildReverseProp(decoded, "고리", { heightCm: 14, thicknessPercent: 9, flatBack: false });
    await expect(checkReversePropGrip(model, cancelled.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("배경이 투명한 원화는 추론 없이 한 번만 읽고 같은 메시와 높이를 파일과 배치에 쓴다", async () => {
    const { decoded, dataUrl } = image();
    vi.mocked(decodeStudioLift3dFile).mockResolvedValue(decoded);
    const segmentPoint = vi.fn();
    let finish!: (ok: boolean) => void;
    const place = vi.fn<PlaceReverseProp>(() => new Promise(resolve => { finish = resolve; }));
    const get = vi.fn(async () => null);
    render(<StudioReverseAssetKitPanel propsOnly initialSourceDataUrl={dataUrl} extractDeps={{ segmentPoint }} onPlaceProp={place}
      stampStore={{ get, set: vi.fn(), delete: vi.fn() }} />);
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByText("투명 PNG로 바로 입체화")).toBeNull();
    fireEvent.click(consent());
    fireEvent.click(direct());
    expect((await screen.findByTestId("texture")).textContent).toBe(dataUrl);
    fireEvent.change(screen.getByLabelText("높이"), { target: { value: "86" } });
    expect(next()).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "평평한 뒤" }));
    expect(screen.getByLabelText("두께")).toHaveProperty("value", "32");
    await waitFor(() => expect(next()).toHaveProperty("disabled", false));
    const mirror = screen.getByRole("button", { name: "좌우 반전" });
    const light = screen.getByRole("button", { name: "장면 조명" });
    expect(light.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(mirror);
    fireEvent.click(light);
    expect(next()).toHaveProperty("disabled", true);
    expect(screen.getByText(/장면의 빛에 따라/)).toBeTruthy();
    expect(mirror.getAttribute("aria-pressed")).toBe("true");
    expect(light.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(next()).toHaveProperty("disabled", false));
    const commercial = screen.getByLabelText("상업적 이용 가능");
    expect(commercial).toHaveProperty("disabled", true);
    const download = screen.getByRole("button", { name: "GLB 파일 받기" });
    expect(download).toHaveProperty("disabled", true);
    fireEvent.click(download);
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(screen.getByText(/확인 전에도 장면/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("원화 이용 권리"), { target: { value: "owned" } });
    fireEvent.click(commercial);
    fireEvent.click(screen.getByRole("button", { name: "GLB 파일 받기" }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    fireEvent.click(next());
    fireEvent.click(next());
    expect(place).toHaveBeenCalledTimes(1);
    const [file, rights, signal, meters] = place.mock.calls[0]!;
    expect(signal.aborted).toBe(false);
    expect(meters).toBeCloseTo(0.86, 5);
    expect(rights).toEqual({ status: "owned", commercialUse: true });
    const [blob, name] = vi.mocked(downloadBlob).mock.calls[0]!;
    expect(file.name).toBe(name);
    const bytes = await blobBytes(file);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe("glTF");
    const expected = buildReverseProp(decoded, "손잡이", {
      heightCm: 86, thicknessPercent: 32, flatBack: true, sceneLighting: true, mirrorX: true,
    });
    const material = expected.glb.material;
    expect(material.extensions).toBeUndefined();
    const jsonBytes = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true);
    expect(new TextDecoder().decode(bytes.subarray(20, 20 + jsonBytes))).not.toContain("KHR_materials_unlit");
    const exported = await blobBytes(blob);
    expect(exported.length).toBe(bytes.length);
    expect(exported.every((byte, i) => byte === bytes[i])).toBe(true);
    await act(async () => finish(true));
    expect(next()).toHaveProperty("disabled", true);
    expect(screen.getByText("장면에 놓았어요.")).toBeTruthy();
    expect(segmentPoint).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(decodeStudioLift3dFile).toHaveBeenCalledTimes(1);
  });

  it("원고 확인 취소와 계정 전환 시 늦게 온 처리 결과와 배치 권한을 폐기한다", async () => {
    const { decoded, dataUrl } = image();
    let finish!: (image: StudioLift3dDecodedFile) => void;
    vi.mocked(decodeStudioLift3dFile).mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue(decoded);
    const place = vi.fn<PlaceReverseProp>((_file, _rights, signal) => new Promise(resolve => {
      signal.addEventListener("abort", () => resolve(false), { once: true });
    }));
    render(<StudioReverseAssetKitPanel propsOnly initialSourceDataUrl={dataUrl} onPlaceProp={place} />);
    fireEvent.click(consent());
    fireEvent.click(direct());
    await waitFor(() => expect(decodeStudioLift3dFile).toHaveBeenCalledTimes(1));
    fireEvent.click(consent());
    await act(async () => finish(decoded));
    expect(screen.queryByTestId("texture")).toBeNull();
    fireEvent.click(consent());
    fireEvent.click(direct());
    await screen.findByTestId("texture");
    fireEvent.click(next());
    expect(place).toHaveBeenCalledTimes(1);
    act(() => useApp.setState({ authGeneration: originalGeneration + 1 }));
    expect(place.mock.calls[0]![2].aborted).toBe(true);
    expect(screen.queryByTestId("texture")).toBeNull();
    expect(consent()).toHaveProperty("checked", false);
  });

  it("동의와 알파 실루엣을 검사하고 미확인 모델에는 상업 가능 표시를 넘기지 않는다", async () => {
    const { source, decoded } = image(true);
    const signal = new AbortController().signal;
    await expect(prepareReverseProp({ ...source, confirmed: false }, signal)).rejects.toThrow(/권리/u);
    expect(decodeStudioLift3dFile).not.toHaveBeenCalled();
    vi.mocked(decodeStudioLift3dFile).mockResolvedValueOnce(decoded);
    await expect(prepareReverseProp(source, signal)).rejects.toThrow(/투명 배경/u);
    expect(decodeStudioLift3dFile).toHaveBeenCalledWith(expect.any(File), { cleanPngTexture: true, signal });
    const model = buildReverseProp(image().decoded, "손잡이", { heightCm: 27, thicknessPercent: 22, flatBack: false });
    const place = vi.fn<PlaceReverseProp>(async () => false);
    await expect(sendReverseProp(model, { status: "unknown", commercialUse: true }, signal, place)).rejects.toThrow(/장면/u);
    expect(place.mock.calls[0]![1]).toEqual({ status: "unknown", commercialUse: false });
    await expect(downloadReverseProp(model, { status: "unknown", commercialUse: true }, signal)).rejects.toThrow(/권리/u);
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("방향키로 물체를 가리키고 한 번의 추론으로 다른 윤곽을 선택한다", async () => {
    const { dataUrl, pixels } = image(true);
    const mask = (index: number) => Uint8Array.from({ length: width * height }, (_, i) =>
      i % width >= 4 && i % width < (index === 3 ? 18 : 12) && i >= width * 4 && i < width * 20 ? 1 : 0);
    const readMask = vi.fn(mask);
    const segmentPoint = vi.fn<NonNullable<ExtractPropDeps["segmentPoint"]>>(async () => ({
      width, height, mask: mask(3), score: 0.91, executionProvider: "wasm",
      contours: {
        width, height, readMask, options: [
          { index: 3, score: 0.91, preview: mask(3) }, { index: 2, score: 0.82, preview: mask(2) },
        ],
      },
    }));
    const deps: ExtractPropDeps = {
      segmentPoint,
      decodeImageRgba: async () => ({ width, height, rgba: pixels }),
      encodeRgbaToPng: async (rgba, w, h) => png(rgba, w, h),
    };
    render(<StudioReverseAssetKitPanel propsOnly initialSourceDataUrl={dataUrl} extractDeps={deps} />);
    const sourceImage = screen.getByAltText("소품 추출 원본");
    Object.defineProperties(sourceImage, { naturalWidth: { value: width }, naturalHeight: { value: height } });
    fireEvent.load(sourceImage);
    const field = screen.getByTestId("reverse-kit-extract-canvas");
    fireEvent.click(consent());
    fireEvent.keyDown(field, { key: "ArrowRight", shiftKey: true });
    fireEvent.click(field);
    const first = (await screen.findByAltText("추출한 소품")).getAttribute("src");
    expect(screen.getByLabelText("소품 색상")).toBeTruthy();
    expect(screen.queryByText(/^sha256:/u)).toBeNull();
    expect(segmentPoint.mock.calls[0]![1]).toEqual({ x: 13, y: 12 });
    expect(readMask).not.toHaveBeenCalled();
    const option = screen.getByRole("button", { name: /^윤곽 2/u });
    fireEvent.click(option);
    await waitFor(() => expect(option.getAttribute("aria-pressed")).toBe("true"));
    expect(screen.getByAltText("추출한 소품").getAttribute("src")).not.toBe(first);
    expect(readMask).toHaveBeenCalledExactlyOnceWith(2);
    expect(segmentPoint).toHaveBeenCalledTimes(1);
    fireEvent.click(consent());
    expect(screen.queryByAltText("추출한 소품")).toBeNull();
    expect(screen.queryByText("AI 윤곽 선택")).toBeNull();
  });

  it("다른 원고에서 가져온 추출 정보 또는 달라진 PNG를 입체화하지 않는다", async () => {
    const { dataUrl, pixels, source } = image(true);
    const signal = new AbortController().signal;
    const sourceRights = await buildConfirmedPanelImportRightsForDataUrl({
      confirmed: true, width, height, dataUrl, fileName: "prop.png",
    });
    const extracted = await extractPropWithSlimSam({
      sourceDataUrl: dataUrl, name: "도자기", role: "serial-prop", point: { x: 10, y: 10 }, fileName: "prop.png", sourceRights,
    }, {
      decodeImageRgba: async () => ({ width, height, rgba: pixels }),
      segmentPoint: async () => ({
        width, height, mask: Uint8Array.from({ length: width * height }, (_, i) => i % width >= 5 ? 1 : 0),
        score: 0.91, executionProvider: "wasm",
      }),
      encodeRgbaToPng: async (rgba, w, h) => png(rgba, w, h),
    });
    await expect(prepareReverseProp({ ...image().source, extracted }, signal)).rejects.toThrow(/원고와 소품/u);
    await expect(prepareReverseProp({ ...source, extracted: { ...extracted, dataUrl } }, signal)).rejects.toThrow(/원고와 소품/u);
    expect(decodeStudioLift3dFile).not.toHaveBeenCalled();
  });
});
