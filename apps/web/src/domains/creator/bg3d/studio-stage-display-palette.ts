import { BufferAttribute, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, SRGBColorSpace, type BufferGeometry } from "three";

type Surface = { readonly material: MeshStandardMaterial; readonly geometry: BufferGeometry };

const LABEL_WIDTH = 64;
const LABEL_HEIGHT = 112;
const MARGIN = LABEL_WIDTH / 2;
const STRIDE = LABEL_WIDTH + MARGIN * 2;

export function hasCanPrint(map: MeshStandardMaterial["map"]): map is DataTexture & { image: { data: Uint8Array } } {
  return map instanceof DataTexture && map.image.data instanceof Uint8Array && map.colorSpace === SRGBColorSpace
    && map.image.width === LABEL_WIDTH && map.image.height === LABEL_HEIGHT && !map.flipY && map.channel === 0;
}

function colorStrip(materials: readonly MeshStandardMaterial[]) {
  // 양옆의 32픽셀을 거울처럼 접어 채운다. 1/32로 줄여도 각 칸의 경계에서 원래 라벨만 평균에 들어간다.
  const width = STRIDE * materials.length;
  const pixels = new Uint8Array(width * LABEL_HEIGHT * 4);
  materials.forEach(({ map }, slot) => {
    if (!hasCanPrint(map)) return;
    for (let y = 0; y < LABEL_HEIGHT; y++) {
      const row = y * LABEL_WIDTH * 4;
      const start = (y * width + slot * STRIDE + MARGIN) * 4;
      const end = start + LABEL_WIDTH * 4;
      pixels.set(map.image.data.subarray(row, row + LABEL_WIDTH * 4), start);
      for (let x = 0; x < MARGIN; x++) {
        for (let channel = 0; channel < 4; channel++) {
          pixels[start - (x + 1) * 4 + channel] = pixels[start + x * 4 + channel];
          pixels[end + x * 4 + channel] = pixels[end - (x + 1) * 4 + channel];
        }
      }
    }
  });
  const map = new DataTexture(pixels, width, LABEL_HEIGHT);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

function table(materials: readonly MeshStandardMaterial[], channel: number, entry: (material: MeshStandardMaterial) => number[]) {
  const pixels = new Uint8Array(materials.flatMap(entry).map(value => Math.round(value * 255)));
  const texture = new DataTexture(pixels, materials.length, 1);
  texture.channel = channel;
  texture.needsUpdate = true;
  return texture;
}

/** 같은 그리기 상태의 단색 표면 또는 진열 캔을 한 번에 그린다. 투명·굴절 표면은 합치지 않는다. */
export function stageDisplayPalette(parts: readonly Surface[], geometry: BufferGeometry, dispose: Set<{ dispose(): void }>) {
  const materials = Array.from(new Set(parts.map(part => part.material)));
  const first = materials[0];
  if (materials.length === 1) return first;
  const material = first.clone();
  dispose.add(material);
  const printed = hasCanPrint(first.map);
  const channel = printed ? 1 : 0;
  if (printed) {
    material.map = colorStrip(materials);
    dispose.add(material.map);
  }
  // 같은 삼각형 세 정점은 모두 같은 칸을 가리킨다. 원래의 선형 색은 부동소수점으로 유지한다.
  const count = geometry.attributes.position.count;
  const colors = new BufferAttribute(new Float32Array(count * 3), 3);
  const cells = new BufferAttribute(new Float32Array(count * 2), 2);
  const uv = geometry.attributes.uv;
  let offset = 0;
  for (const part of parts) {
    const slot = materials.indexOf(part.material);
    const { r, g, b } = part.material.color;
    const end = offset + part.geometry.attributes.position.count;
    for (; offset < end; offset++) {
      colors.setXYZ(offset, r, g, b);
      cells.setXY(offset, (slot + 0.5) / materials.length, 0.5);
      if (printed) uv.setX(offset, (STRIDE * slot + MARGIN + LABEL_WIDTH * uv.getX(offset)) / (STRIDE * materials.length));
    }
  }
  material.color.setRGB(1, 1, 1);
  material.vertexColors = true;
  geometry.setAttribute("color", colors);
  geometry.setAttribute(printed ? "uv1" : "uv", cells);
  const surface = table(materials, channel, m => [1, m.roughness, m.metalness, 1]);
  dispose.add(surface);
  material.roughness = material.metalness = 1;
  material.roughnessMap = material.metalnessMap = surface;
  // 각 채널의 최대 밝기로 나누어 1보다 강한 네온과 화면의 빛도 유지한다.
  const peak = new Color(0, 0, 0);
  const emission = (m: MeshStandardMaterial) => m.emissive.clone().multiplyScalar(m.emissiveIntensity);
  for (const m of materials) {
    const c = emission(m);
    peak.setRGB(Math.max(peak.r, c.r), Math.max(peak.g, c.g), Math.max(peak.b, c.b));
  }
  if (peak.r || peak.g || peak.b) {
    material.emissiveIntensity = Math.max(1, peak.r, peak.g, peak.b);
    material.emissive.copy(peak).multiplyScalar(1 / material.emissiveIntensity);
    material.emissiveMap = table(materials, channel, m => {
      const { r, g, b } = emission(m);
      const cell = new Color(r / (peak.r || 1), g / (peak.g || 1), b / (peak.b || 1)).convertLinearToSRGB();
      return [cell.r, cell.g, cell.b, 1];
    });
    material.emissiveMap.colorSpace = SRGBColorSpace;
    dispose.add(material.emissiveMap);
  }
  return material;
}
