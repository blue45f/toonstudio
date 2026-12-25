/**
 * Studio 요소 합성 값 ↔ PSD 혼합 모드(ag-psd 의 포토샵 이름) 대응표.
 *
 * PSD 내보내기(studio-psd-export)와 가져오기(studio-psd-import)가 같은 표를 쓴다. 가져오기 표는 내보내기 표를 뒤집어
 * 만들어 두 방향이 갈라지지 않는다. 표에 없는 PSD 모드(pass through·dissolve)는 가져올 때 "source-over" 로 방어한다.
 *
 * `lighter`(CSP·ibisPaint 의 더하기(발광), Canvas `lighter`)는 PSD 에 같은 모드가 없어 가장 가까운 Linear Dodge(Add)로
 * 옮긴다. 불투명 레이어에서는 같은 결과이고, 반투명 레이어가 포화되는 곳에서만 더하기(발광)이 조금 더 밝다. PSD 의
 * Linear Dodge 는 식이 똑같은 `linear-dodge` 로 읽으므로, 뒤집은 표에서 이기도록 `lighter` 뒤에 적는다.
 *
 * 반전(`invert`)도 PSD 에 없다. 흰색을 Difference 로 얹으면 같은 결과라, 내보낼 때 레이어를 흰색으로 칠한다(studio-psd-folder-structure).
 * Difference 는 `difference` 로 읽으므로 반전을 그보다 앞에 적는다.
 */
import type { BlendMode } from "ag-psd";

export const STUDIO_TO_PSD_BLEND_MODE: Readonly<Record<string, BlendMode>> = Object.freeze({
  "source-over": "normal",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "color-dodge": "color dodge",
  "color-burn": "color burn",
  "hard-light": "hard light",
  "soft-light": "soft light",
  invert: "difference",
  difference: "difference",
  exclusion: "exclusion",
  hue: "hue",
  saturation: "saturation",
  color: "color",
  luminosity: "luminosity",
  lighter: "linear dodge",
  "linear-dodge": "linear dodge",
  "linear-burn": "linear burn",
  "vivid-light": "vivid light",
  "linear-light": "linear light",
  "pin-light": "pin light",
  "hard-mix": "hard mix",
  "darker-color": "darker color",
  "lighter-color": "lighter color",
  subtract: "subtract",
  divide: "divide",
});

function invertBlendModes(map: Readonly<Record<string, BlendMode>>): Readonly<Partial<Record<BlendMode, string>>> {
  const inverted: Partial<Record<BlendMode, string>> = {};
  for (const [studio, psd] of Object.entries(map)) inverted[psd] = studio;
  return Object.freeze(inverted);
}

export const PSD_TO_STUDIO_BLEND_MODE: Readonly<Partial<Record<BlendMode, string>>> =
  invertBlendModes(STUDIO_TO_PSD_BLEND_MODE);
