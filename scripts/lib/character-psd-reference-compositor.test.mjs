import { initializeCanvas, readPsd } from 'ag-psd';
import { describe, expect, it } from 'vitest';

import { buildCharacterSemanticPsd } from '../../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-sculpt-psd-assembly.ts';
import { compensateCharacterOutlineByteComposition, deriveCharacterShadingLayers } from '../../apps/web/src/domains/creator/character-platform/sculpt-workspace/character-sculpt-image-math.ts';

import { compositeCharacterPsdLayers } from './character-psd-reference-compositor.mjs';

initializeCanvas(() => { throw new Error('No DOM canvas'); }, (width, height) => ({
  width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb',
}));
const pass = (id, pixels) => ({ id, width: pixels.length / 4, height: 1, rgba: new Uint8ClampedArray(pixels) });
async function roundTrip(passes, options = {}) {
  const { blob } = buildCharacterSemanticPsd(passes, [], { title: 'Actual layer reconstruction', ...options });
  return readPsd(await blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
}
function expectPixels(actual, expected) {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < expected.length; i++) {
    // Ignore undefined RGB under zero alpha, preserve every alpha byte exactly.
    if (i % 4 !== 3 && expected[i - i % 4 + 3] === 0) continue;
    expect(Math.abs(actual[i] - expected[i]), `channel ${i}: ${actual[i]} != ${expected[i]}`)
      .toBeLessThanOrEqual(i % 4 === 3 ? 0 : 1);
  }
}

describe('independent Character PSD layer recomposition', () => {
  it('클리핑 Multiply는 밑 알파128을 한 번 유지하며 밑 알파0인 픽셀 밖으로 번지지 않는다', () => {
    const image = (pixels) => ({ width: 2, height: 1, data: new Uint8ClampedArray(pixels) });
    const psd = { width: 2, height: 1, children: [
      { imageData: image([200, 100, 50, 128, 0, 0, 0, 0]) },
      { clipping: true, blendMode: 'multiply', imageData: image([128, 255, 0, 255, 255, 0, 0, 255]) },
    ] };
    expect([...compositeCharacterPsdLayers(psd)]).toEqual([100, 100, 0, 128, 0, 0, 0, 0]);
  });

  it('클리핑 체인을 먼저 합성한 뒤 별도 배경에 얹고 hidden 밑·클립을 각각 지킨다', () => {
    const image = (rgba) => ({ width: 1, height: 1, data: new Uint8ClampedArray(rgba) });
    const top = { clipping: true, imageData: image([255, 0, 0, 128]) };
    const middle = { clipping: true, blendMode: 'multiply', imageData: image([128, 255, 0, 128]) };
    const base = { imageData: image([200, 100, 50, 128]) };
    const background = { imageData: image([0, 0, 255, 255]) };
    const psd = { width: 1, height: 1, children: [background, base, middle, top] };
    expect([...compositeCharacterPsdLayers(psd)]).toEqual([102, 25, 133, 255]);
    base.hidden = true;
    expect([...compositeCharacterPsdLayers(psd)]).toEqual([0, 0, 255, 255]);
    base.hidden = false; top.hidden = true; middle.hidden = true;
    expect([...compositeCharacterPsdLayers(psd)]).toEqual([100, 50, 152, 255]);
  });

  it('클리핑 그룹의 mask128·opacity0.5는 원래 밑 알파128에 한 번 적용돼32가 된다', () => {
    const image = (rgba) => ({ width: 1, height: 1, data: new Uint8ClampedArray(rgba) });
    const psd = { width: 1, height: 1, children: [{ opacity: 0.5, mask: { imageData: image([128, 128, 128, 255]) }, children: [
      { imageData: image([200, 100, 50, 128]) },
      { clipping: true, blendMode: 'multiply', imageData: image([128, 255, 0, 255]) },
    ] }] };
    expect([...compositeCharacterPsdLayers(psd)]).toEqual([100, 100, 0, 32]);
  });

  it('지원하지 않는 blend·고아 클리핑 체인은 계속 거절한다', () => {
    const imageData = { width: 1, height: 1, data: new Uint8ClampedArray([100, 100, 100, 255]) };
    for (const children of [[{ blendMode: 'overlay', imageData }],
      [{ imageData }, { clipping: true, blendMode: 'overlay', imageData }], [{ clipping: true, imageData }, { imageData }]]) {
      expect(() => compositeCharacterPsdLayers({ width: 1, height: 1, children })).toThrow();
    }
  });

  it.each([['normal', 128], ['multiply', 107], ['screen', 149]])(
    'matches hand-calculated W3C source-over %s for two half-covered gray layers', (blendMode, gray) => {
      const imageData = { width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 128]) };
      expect([...compositeCharacterPsdLayers({ width: 1, height: 1,
        children: [{ imageData }, { blendMode, imageData }] })]).toEqual([gray, gray, gray, 192]);
    });

  it('uses visible layers rather than the stored merged image and applies isolated group masks once', () => {
    const red = { width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255]) };
    const blue = { width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 255, 255]) };
    const mask = { width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255]) };
    const actual = compositeCharacterPsdLayers({ width: 1, height: 1, imageData: blue,
      children: [{ blendMode: 'normal', mask: { imageData: mask }, children: [{ imageData: blue }, { imageData: red }] }] });
    expect([...actual]).toEqual([255, 0, 0, 128]);
  });

  it('reconstructs darkening, brightening and mixed-channel shading at translucent coverage', async () => {
    // Flat and the line-free beauty frame render the same geometry, so they share coverage; the
    // colour group owns exactly that silhouette and the line layers carry anything outside it.
    const flat = pass('flat', [160, 160, 160, 128, 100, 100, 100, 64, 200, 80, 100, 255, 0, 0, 0, 0]);
    const beauty = pass('beauty', [80, 160, 160, 128, 180, 100, 100, 64, 100, 160, 100, 255, 0, 0, 0, 0]);
    const { shadow, highlight } = deriveCharacterShadingLayers(flat.rgba, beauty.rgba);
    const psd = await roundTrip([flat, beauty, { ...flat, id: 'shadow', rgba: shadow }, { ...flat, id: 'highlight', rgba: highlight }]);
    expect(psd.imageData).toBeUndefined();
    expectPixels(compositeCharacterPsdLayers(psd), beauty.rgba);
    // Real edits must affect the result: the visible stack cannot be a hidden Beauty shortcut.
    const character = psd.children.find((layer) => layer.name === '캐릭터');
    character.children.find((layer) => layer.name === '음영').hidden = true;
    expect([...compositeCharacterPsdLayers(psd).subarray(0, 4)]).toEqual([160, 160, 160, 128]);
  });

  it('retains partial-mask edges, overlapping ownership, unclassified pixels and color boundaries', async () => {
    const flat = pass('flat', [210, 40, 30, 128, 10, 200, 40, 255, 20, 40, 220, 64, 80, 90, 100, 255]);
    const mask = (id, alpha) => pass(id, alpha.flatMap((a) => [255, 255, 255, a]));
    const psd = await roundTrip([flat, { ...flat, id: 'beauty' },
      mask('mask-face', [128, 80, 0, 0]), mask('mask-skin', [128, 100, 0, 0])]);
    expectPixels(compositeCharacterPsdLayers(psd), flat.rgba);
    const parts = psd.children.find((layer) => layer.name === '캐릭터').children[0].children;
    // ag-psd lists children bottom first: the unclassified remainder lies under skin and face.
    expect(parts.map((layer) => layer.name)).toEqual(['미분류 영역', '피부', '얼굴']);
    parts.find((layer) => layer.name === '얼굴').imageData.data[0] = 50;
    expect(compositeCharacterPsdLayers(psd)[0]).toBe(50);
    expect(compositeCharacterPsdLayers(psd)[8]).toBe(flat.rgba[8]);
  });

  it('round-trips all 256 alpha levels with mixed shading and eight overlapping semantic masks', async () => {
    let seed = 0x19af031;
    const byte = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed >>> 24; };
    const flat = pass('flat', Array.from({ length: 256 }, (_, alpha) => [byte(), byte(), byte(), alpha]).flat());
    const beauty = pass('beauty', Array.from({ length: 256 }, (_, alpha) => [byte(), byte(), byte(), alpha]).flat());
    const masks = ['face', 'eyes', 'hair', 'accessory', 'top', 'bottom', 'shoes', 'skin'].map((name) =>
      pass(`mask-${name}`, Array.from({ length: 256 }, () => [255, 255, 255, byte()]).flat()));
    const originals = [flat, beauty, ...masks].map((item) => item.rgba.slice());
    const { shadow, highlight } = deriveCharacterShadingLayers(flat.rgba, beauty.rgba);
    const psd = await roundTrip([flat, beauty, { ...flat, id: 'shadow', rgba: shadow }, { ...flat, id: 'highlight', rgba: highlight }, ...masks]);
    expectPixels(compositeCharacterPsdLayers(psd), beauty.rgba);
    [flat, beauty, ...masks].forEach((item, index) => expect(item.rgba).toEqual(originals[index]));
  });

  it('never paints colour where the clean flat is empty, so an outline band stays on the line layer', async () => {
    // Beauty carries a toon outline outside the clean silhouette (pixel 1); the flat does not.
    const flat = pass('flat', [120, 140, 160, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
    const beauty = pass('beauty', [120, 140, 160, 255, 20, 20, 20, 255, 0, 0, 0, 0]);
    const outer = pass('line-outer', [0, 0, 0, 0, 20, 20, 20, 255, 0, 0, 0, 0]);
    const psd = await roundTrip([beauty, flat, outer, pass('mask-skin', [255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0])]);
    expectPixels(compositeCharacterPsdLayers(psd), beauty.rgba);
    psd.children.find((layer) => layer.name === '선화').hidden = true;
    expectPixels(compositeCharacterPsdLayers(psd), flat.rgba);
  });

  it('keeps a fractional outer edge, eye highlight and separate pen editable at the same pixel', async () => {
    const flat = pass('flat', [180, 160, 140, 128, 50, 90, 120, 255, 0, 0, 0, 0]);
    const isolated = pass('line-outer', [20, 20, 20, 127, 0, 0, 0, 0, 0, 0, 0, 0]);
    const target = pass('beauty', [100, 90, 80, 191, 50, 90, 120, 255, 0, 0, 0, 0]);
    const rgba = compensateCharacterOutlineByteComposition(isolated.rgba, flat.rgba, flat.rgba, target.rgba);
    expect(rgba[3]).toBe(127); expect(isolated.rgba.slice(0, 4)).toEqual(new Uint8ClampedArray([20, 20, 20, 127]));
    const eye = { top: 0, left: 0, width: 1, height: 1, rgba: new Uint8ClampedArray([255, 210, 170, 64]) };
    const pen = { top: 0, left: 0, width: 1, height: 1, rgba: new Uint8ClampedArray([30, 140, 220, 128]),
      name: '독립 펜', opacity: 1, hidden: false };
    // Reference: eye is within the opaque colour group, the group mask is applied once,
    // then outline and pen source-over in documented order. Do not use the production compositor to calculate target.
    const overPixel = (below, above) => {
      const a = above[3] / 255, b = below[3] / 255, out = a + b * (1 - a);
      return new Uint8ClampedArray([...Array.from({ length: 3 }, (_, c) => (above[c] * a + below[c] * b * (1 - a)) / out), out * 255]);
    };
    const paintedBody = overPixel([180, 160, 140, 255], eye.rgba); paintedBody[3] = 128;
    const withOutline = overPixel(paintedBody, rgba.subarray(0, 4));
    const expected = overPixel(withOutline, pen.rgba);
    const beauty = { ...target, rgba: target.rgba.slice() }; beauty.rgba.set(expected, 0);
    const passes = [beauty, flat, { ...isolated, rgba }];
    const options = { eyeHighlight: eye, inkLayers: [pen], outlineCompositeAlpha: new Uint8ClampedArray([191, 255, 0]) };
    const psd = await roundTrip(passes, options);
    expectPixels(compositeCharacterPsdLayers(psd), beauty.rgba);
    const polluted = await roundTrip(passes, { eyeHighlight: eye, inkLayers: [pen] });
    expect(compositeCharacterPsdLayers(polluted)[3]).toBeGreaterThan(expected[3]);
    const character = psd.children.find(layer => layer.name === '캐릭터');
    const lines = psd.children.find(layer => layer.name === '선화');
    const eyeLayer = character.children.find(layer => layer.name.includes('눈 하이라이트'));
    const penGroup = lines.children.find(layer => layer.name === '3D 펜선');
    const outlineLayer = lines.children.find(layer => layer.name === '외곽선');
    expect(character.mask.imageData.data[0]).toBe(128);
    expect(eyeLayer.imageData.data).toEqual(eye.rgba); expect(penGroup.children[0].imageData.data).toEqual(pen.rgba);
    expect(outlineLayer.imageData.data[3]).toBe(127); expect(lines.children.map(layer => layer.name)).toEqual(['외곽선', '3D 펜선']);
    penGroup.hidden = true; expectPixels(compositeCharacterPsdLayers(psd).subarray(0, 4), withOutline);
    eyeLayer.hidden = true; expectPixels(compositeCharacterPsdLayers(psd).subarray(0, 4), target.rgba.subarray(0, 4));
    outlineLayer.hidden = true; expectPixels(compositeCharacterPsdLayers(psd).subarray(0, 4), flat.rgba.subarray(0, 4));
  });

  it('traps the colour under the outer contour so an anti-aliased edge composites to the preview', async () => {
    // 4x MSAA silhouette pixels. Pixel 1: the body covers two samples, the outline behind it the other
    // two, so beauty is opaque. Pixel 2: the outline hull also covers one body sample (it is in front
    // there), so beauty shows three samples. Pixel 3 is outline only.
    const L = [20, 20, 20]; const C = [200, 120, 80];
    const mix = (line, body, alpha) => [...L.map((l, c) => Math.round((l * line + C[c] * body) / alpha)), alpha];
    const flat = pass('flat', [...C, 255, ...C, 128, ...C, 128, 0, 0, 0, 0]);
    const outer = pass('line-outer', [0, 0, 0, 0, ...L, 127, ...L, 128, ...L, 255]);
    const beauty = pass('beauty', [...C, 255, ...mix(127, 128, 255), ...mix(128, 64, 192), ...L, 255]);
    const psd = await roundTrip([beauty, flat, outer, pass('mask-skin', [255, 255, 255, 255, 255, 255, 255, 128, 255, 255, 255, 128, 0, 0, 0, 0])]);
    expectPixels(compositeCharacterPsdLayers(psd), beauty.rgba);
    // The line layer keeps its own coverage and colour, so it can be recoloured on its own.
    const lines = psd.children.find((layer) => layer.name === '선화');
    expect([...lines.children.find((layer) => layer.name === '외곽선').imageData.data]).toEqual([...outer.rgba]);
    // With the lines off the colour never shrinks below the clean silhouette.
    lines.hidden = true;
    const off = compositeCharacterPsdLayers(psd);
    expect([off[3], off[7], off[11], off[15]]).toEqual([255, 255, 129, 0]);
  });

  it('keeps lines extracted from the flats hidden, so the default stack equals the preview', async () => {
    const flat = pass('flat', [120, 140, 160, 255, 90, 60, 40, 255, 0, 0, 0, 0]);
    const inner = pass('line-inner', [0, 0, 0, 0, 27, 23, 20, 255, 0, 0, 0, 0]);
    const outer = pass('line-outer', [0, 0, 0, 0, 0, 0, 0, 0, 27, 23, 20, 255]);
    const { blob, receipt } = buildCharacterSemanticPsd([{ ...flat, id: 'beauty' }, flat, inner, outer], [],
      { title: 'Extracted lines', extractedLines: true });
    const psd = readPsd(await blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
    expectPixels(compositeCharacterPsdLayers(psd), flat.rgba);
    const lines = psd.children.find((layer) => layer.name === '선화');
    expect(lines.children.map((layer) => [layer.name, Boolean(layer.hidden)])).toEqual([['외곽선', true], ['내부선', true]]);
    expect(receipt.skipped).toContainEqual(expect.objectContaining({ pass: 'line-outer', reason: expect.stringContaining('기본으로 숨겨 두었어요') }));
  });

  it('draws the line art once over clean flats and keeps already-baked paint as a hidden reference', async () => {
    // Flats are captured without line draws: an inner line over the body, the outer contour outside it.
    const flat = pass('flat', [80, 100, 120, 128, 140, 80, 30, 255, 0, 0, 0, 0]);
    const inner = pass('line-inner', [0, 0, 0, 0, 20, 20, 20, 200, 0, 0, 0, 0]);
    const outer = pass('line-outer', [0, 0, 0, 0, 0, 0, 0, 0, 20, 20, 20, 255]);
    const paint = pass('surface-paint', [240, 10, 20, 255, 240, 10, 20, 255, 240, 10, 20, 255]);
    const psd = await roundTrip([{ ...flat, id: 'beauty' }, flat, inner, outer, paint]);
    // Straight-alpha source-over of the ink on the flats, computed here, independent of production.
    const expected = new Uint8ClampedArray(flat.rgba.length);
    for (let i = 0; i < expected.length; i += 4) {
      const ink = inner.rgba[i + 3] ? inner.rgba : outer.rgba;
      const a = ink[i + 3] / 255; const b = flat.rgba[i + 3] / 255; const out = a + b * (1 - a);
      for (let c = 0; c < 3; c++) expected[i + c] = out === 0 ? 0 : Math.round((ink[i + c] * a + flat.rgba[i + c] * b * (1 - a)) / out);
      expected[i + 3] = Math.round(out * 255);
    }
    expectPixels(compositeCharacterPsdLayers(psd), expected);
    const lines = psd.children.find((layer) => layer.name === '선화');
    expect(lines.hidden).toBeFalsy();
    expect(lines.children.map((layer) => layer.name)).toEqual(['외곽선', '내부선']);
    // The line art is the top of the document and Beauty the hidden bottom.
    expect(psd.children.at(-1).name).toBe('선화');
    expect(psd.children[0].name).toBe('미리보기 (Beauty)');
    const hidden = psd.children.filter((layer) => layer.hidden && layer.children);
    expect(hidden.map((layer) => layer.name)).toEqual(['표면 드로잉 (추출 참고 · 기본 숨김)']);
    expect([...hidden[0].children[0].imageData.data]).toEqual([...paint.rgba]);
  });

  it('실제 헤어 ON PSD roundtrip도 비흰색·반투명 알파를 merged image 없이 복원한다', async () => {
    const flat = pass('flat', [60, 80, 130, 255, 40, 70, 100, 96, 180, 120, 90, 180]);
    const beauty = pass('beauty', [30, 50, 100, 255, 60, 90, 120, 96, 180, 100, 70, 180]);
    const { shadow, highlight } = deriveCharacterShadingLayers(flat.rgba, beauty.rgba);
    const psd = await roundTrip([flat, beauty, { ...flat, id: 'shadow', rgba: shadow }, { ...flat, id: 'highlight', rgba: highlight },
      pass('mask-hair', [255, 255, 255, 255, 255, 255, 255, 96, 0, 0, 0, 0]),
      pass('mask-skin', [0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 180]),
    ], { createHairLayer: true });
    expect(psd.imageData).toBeUndefined();
    expectPixels(compositeCharacterPsdLayers(psd), beauty.rgba);
    const hair = psd.children.find((layer) => layer.name === '캐릭터').children.find((layer) => layer.name === '머리카락');
    expect(hair.children.map((layer) => layer.name)).toEqual(['머리 밑색', '머리 음영']);
    expect(hair.children.find((layer) => layer.name === '머리 음영').clipping).toBe(true);
    hair.hidden = true;
    expect([...compositeCharacterPsdLayers(psd).subarray(0, 8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expectPixels(compositeCharacterPsdLayers(psd).subarray(8), beauty.rgba.subarray(8));
  });
});
