// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadBlob } from "../export/studio-export";
import { decodeStudioLift3dFile, type StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import { encodeStudioLift3dUncompressedPng } from "../lift3d/studio-lift3d-sample-presets";
import { StudioReverseAssetKitPanel } from "./StudioReverseAssetKitPanel";
import { buildReverseProp, downloadReverseProp, prepareReverseProp, sendReverseProp, type PlaceReverseProp } from "./reverse-prop-lift";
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
  vi.clearAllMocks();
  useApp.setState({ authGeneration: originalGeneration });
});

describe("원고에서 뽑은 3D 소품", () => {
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
    const commercial = screen.getByLabelText("상업적 이용 가능");
    expect(commercial).toHaveProperty("disabled", true);
    const download = screen.getByRole("button", { name: "GLB 파일 받기" });
    expect(download).toHaveProperty("disabled", true);
    fireEvent.click(download);
    expect(downloadBlob).not.toHaveBeenCalled();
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
