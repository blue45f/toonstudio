import { describe, expect, it } from "vitest";
import { initializeCanvas, readPsd } from "ag-psd";
import { decode } from "image-js";
import { compositeStoryColorLayers, type StoryColorPixelLayer } from "./story-color-composite";
import { encodeStoryColorPsd } from "./story-color-psd";
import { buildStoryColorAiLayers } from "./story-color-ai-layers";
import { colorTestInput, colorTestLineart, colorTestPng, colorTestSnapshot } from "./story-color-test-fixtures";
import { normalizeStoryColorLayerViews } from "./story-color-output";
import { verifyStoryColorPsdMergedPreview } from "./story-color-psd-test-utils";

initializeCanvas(() => { throw new Error("픽셀 왕복은 DOM 대역을 사용하지 않아요."); }, (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: "srgb" }));
function layer(role: StoryColorPixelLayer["role"], rgba: readonly number[], opacity = 1, visible = true): StoryColorPixelLayer {
  return { role, name: role, opacity, visible, blendMode: role === "shadow" || role === "lineart" ? "multiply" : role === "highlight" ? "screen" : "normal", clipping: role === "shadow" || role === "highlight", locked: role === "lineart", imageData: { width: 2, height: 1, data: new Uint8ClampedArray(rgba) } };
}
describe("원본과 분리층의 실제 RGBA·PNG·PSD 합성", () => {
  it("클리핑 명암은 기본층 밖을 칠하지 않고 기본색 opacity를 묶음에 한 번만 적용한다", () => {
    const base = layer("base", [200, 120, 80, 255, 50, 80, 90, 0], 128 / 255);
    const shadow = layer("shadow", [128, 128, 128, 255, 0, 0, 0, 255]);
    const originals = [new Uint8ClampedArray(base.imageData.data), new Uint8ClampedArray(shadow.imageData.data)];
    expect(Array.from(compositeStoryColorLayers(2, 1, [shadow, base]).data)).toEqual([100, 60, 40, 128, 0, 0, 0, 0]);
    expect(Array.from(compositeStoryColorLayers(2, 1, [shadow, { ...base, visible: false }]).data)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(base.imageData.data).toEqual(originals[0]); expect(shadow.imageData.data).toEqual(originals[1]);
  });
  it("PNG 합성과 PSD 레이어의 hidden·opacity·blend·clipping을 다시 읽어 같은 픽셀을 재구성한다", async () => {
    const views = normalizeStoryColorLayerViews([{ role: "highlight", visible: false, opacity: .5 }, { role: "shadow", visible: true, opacity: .5 }, { role: "base", visible: true, opacity: .5 }]);
    const raw = [layer("lineart", [10, 20, 30, 0, 255, 255, 255, 0]), layer("highlight", [255, 255, 200, 128, 255, 255, 255, 255]), layer("shadow", [128, 128, 128, 255, 80, 80, 80, 255]), layer("base", [200, 120, 80, 255, 50, 80, 90, 128])];
    const layers = raw.map(value => ({ ...value, ...views.find(view => view.role === value.role) }));
    const composite = compositeStoryColorLayers(2, 1, layers), png = decode(new Uint8Array(await colorTestPng(composite).arrayBuffer()));
    const bytes = new Uint8Array(await (await encodeStoryColorPsd(composite, layers)).arrayBuffer()), psd = readPsd(bytes, { useImageData: true });
    expect(Array.from(png.getRawImage().data)).toEqual(Array.from(composite.data));
    const merged = verifyStoryColorPsdMergedPreview(bytes, composite);
    expect(Array.from(merged.data)).toEqual([202, 172, 157, 128, 199, 204, 205, 64]);
    expect(Array.from(psd.imageData?.data ?? []).filter((_, index) => index % 4 === 3)).toEqual([128, 64]);
    const decoded = [...(psd.children ?? [])].reverse().map((child, index): StoryColorPixelLayer => {
      const source = layers[index], pixels = child.imageData;
      if (!source || !pixels || !["normal", "multiply", "screen"].includes(child.blendMode ?? "")) throw new Error("실제 PSD 층 픽셀이 없어요.");
      expect(child.opacity).toBe(source.opacity); expect(Boolean(child.hidden)).toBe(source.visible === false); expect(Boolean(child.clipping)).toBe(source.clipping);
      expect(child.blendMode).toBe(source.blendMode); expect(Boolean(child.protected?.composite)).toBe(source.locked);
      expect(pixels.data).toEqual(source.imageData.data);
      return { ...source, imageData: { width: pixels.width, height: pixels.height, data: new Uint8ClampedArray(pixels.data) }, visible: !child.hidden, opacity: child.opacity ?? 1, clipping: Boolean(child.clipping) };
    });
    expect(compositeStoryColorLayers(2, 1, decoded).data).toEqual(composite.data);
  });
  it.each([...([1, 2, 3].flatMap(width => [1, 3].map(height => ({ width, height, opaque: false })))), ...[1, 3].map(height => ({ width: 1, height, opaque: true }))])("$width×$height PSD(opaque=$opaque)의 좁은 RLE 행에서도 원본 alpha와 모든 레이어 픽셀을 유지한다", async ({ width, height, opaque }) => {
    const data = new Uint8ClampedArray(width * height * 4), alphas = [128, 64, 255, 0, 1, 254];
    for (let pixel = 0; pixel < width * height; pixel++) { const alpha = opaque ? 255 : alphas[pixel % alphas.length]; data.set(alpha ? [150, 90, 60, alpha] : [0, 0, 0, 0], pixel * 4); }
    const composite = { width, height, data }, layers: StoryColorPixelLayer[] = [
      { role: "lineart", name: "lineart", blendMode: "multiply", opacity: 1, visible: true, clipping: false, locked: true, imageData: { width, height, data: new Uint8ClampedArray(data.length) } },
      { role: "base", name: "base", blendMode: "normal", opacity: 1, visible: true, clipping: false, locked: false, imageData: composite },
    ];
    const png = decode(new Uint8Array(await colorTestPng(composite).arrayBuffer())); expect(Array.from(png.getRawImage().data)).toEqual(Array.from(data));
    const bytes = new Uint8Array(await (await encodeStoryColorPsd(composite, layers)).arrayBuffer()), psd = readPsd(bytes, { useImageData: true });
    expect(verifyStoryColorPsdMergedPreview(bytes, composite).channels).toBe(opaque ? 3 : 4);
    expect(Array.from(psd.imageData?.data ?? []).filter((_, index) => index % 4 === 3)).toEqual(Array.from(data).filter((_, index) => index % 4 === 3));
    const decoded = [...(psd.children ?? [])].reverse().map((child, index): StoryColorPixelLayer => {
      const source = layers[index]; if (!source || !child.imageData) throw new Error("실제 PSD 원본 층이 없어요.");
      expect(child.imageData.width).toBe(width); expect(child.imageData.height).toBe(height); expect(child.imageData.data).toEqual(source.imageData.data);
      return { ...source, imageData: { width, height, data: new Uint8ClampedArray(child.imageData.data) } };
    });
    expect(decoded).toHaveLength(layers.length); expect(compositeStoryColorLayers(width, height, decoded).data).toEqual(data);
    expect(() => verifyStoryColorPsdMergedPreview(bytes.subarray(0, bytes.length - 1), composite)).toThrow(/missing|incomplete|truncated/u);
  });
  it("같은 기본색이라도 실제 깊이 기울기가 달라지면 계산된 명암이 달라지고 기본색·선화는 불변이다", async () => {
    const lineart = colorTestLineart(), color = { ...lineart, data: new Uint8ClampedArray(lineart.data) };
    for (let i = 0; i < color.data.length; i += 4) color.data.set([180, 130, 90, 255], i);
    const input = await colorTestInput("ai", lineart), snapshot = colorTestSnapshot({ ...input, settings: { ...input.settings, aiOutput: "base-shadow-highlight" } });
    const originalLine = new Uint8ClampedArray(lineart.data), originalColor = new Uint8ClampedArray(color.data);
    const field = (direction: number) => Float32Array.from({ length: 392 ** 2 }, (_, i) => .5 + direction * ((i % 392) / 391 - .5) * .8);
    const receipt = { provider: "toonstudio-on-device" as const, model: "explicit-depth-field-fixture-not-inference", modelSha256: "sha256:" + "a".repeat(64), artifactSha256: snapshot.source.sha256, inputSize: 392 as const, elapsedMs: 1 };
    const left = buildStoryColorAiLayers(lineart, color, snapshot, { size: 392, data: field(1), receipt });
    const right = buildStoryColorAiLayers(lineart, color, snapshot, { size: 392, data: field(-1), receipt });
    expect(left.map(value => value.role)).toEqual(["lineart", "highlight", "shadow", "base"]);
    expect(left.find(value => value.role === "shadow")?.imageData.data).not.toEqual(right.find(value => value.role === "shadow")?.imageData.data);
    expect(left.at(-1)?.imageData.data).toEqual(originalColor); expect(lineart.data).toEqual(originalLine); expect(color.data).toEqual(originalColor);
    expect(() => buildStoryColorAiLayers(lineart, color, snapshot)).toThrow(/depthRequired/u);
  });
});
