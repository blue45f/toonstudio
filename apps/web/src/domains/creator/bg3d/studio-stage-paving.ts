import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "three";

import type { StudioStageLandscape } from "./studio-stage-surroundings";
import { isStudioStageWaterfront, STUDIO_STAGE_DECK_RADIUS } from "./studio-stage-waterfront";

// 한 변 4 m인 사방연속 무늬. 같은 장면을 다시 열어도 줄눈부터 목재 이음새까지 위치가 고정된다.
export function createStudioStagePaving(kind: StudioStageLandscape) {
  const size = 256;
  let seed = 453;
  const pixels = new Uint8Array(size * size * 4);
  const wood = kind === "room" || kind === "river";
  const flagstone = kind === "mountains" || kind === "coast";
  const width = wood || flagstone ? 128 : kind === "park" ? 32 : 64;
  const height = wood ? 16 : flagstone || kind === "skyline" ? 64 : 32;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / height);
    const v = y % height;
    for (let x = 0; x < size; x++) {
      const shifted = (x + (kind !== "skyline" && (row & 1) ? width / 2 : 0)) % size;
      const u = shifted % width;
      const column = Math.floor(shifted / width);
      const tile = (row * 11 + column * 19 + row * column * 7) % 17;
      const grain = wood ? Math.round(2.7 * Math.sin((y + tile) * 1.93 + Math.sin(x * Math.PI / 64))) : 0;
      let light = 253 - tile * (wood ? 0.93 : 0.53) + grain;
      if (flagstone) {
        // 보폭보다 넓은 마당의 판석에는 얕은 얼룩만 남겨 발밑 격자가 도드라지지 않게 한다.
        const period = x * Math.PI / 128;
        light += 1.28 * Math.sin(period * 6 + Math.cos(y * Math.PI / 32));
      }
      if (!u || !v) light = wood ? 212 : flagstone ? 236 : 222;
      else if (u === 1 || v === 1) light = 255;
      if (kind === "mountains") {
        // 산길의 나뭇잎 그늘과 마모된 판석의 결을 끊김 없이 겹친다.
        const phase = 2 * Math.PI / size;
        const mottling = Math.sin(phase * (5 * x + 2 * y) + 1.6 * Math.cos(phase * (3 * x + 8 * y)))
          * Math.sin(phase * (3 * x - 7 * y));
        seed = (1664525 * seed + 1013904223) >>> 0;
        const sand = (seed / 4294967296 - 0.5) * 9;
        light = 246 + (light - 246) * 0.61 + 5.3 * mottling + sand;
      }
      const i = (y * size + x) * 4;
      pixels[i] = Math.min(255, light);
      pixels[i + 1] = Math.min(255, light - (wood ? 5 : 0));
      pixels[i + 2] = Math.min(255, light - (wood ? 13 : 0));
      pixels[i + 3] = 255;
    }
  }
  const texture = new DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  const diameter = isStudioStageWaterfront(kind) ? STUDIO_STAGE_DECK_RADIUS * 2 : 66;
  texture.repeat.set(diameter / 4, diameter / 4);
  texture.offset.set(0.23, 0.41);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
