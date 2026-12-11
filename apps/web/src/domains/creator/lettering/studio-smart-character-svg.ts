import { parseStudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import {
  createDefaultEdSmartCharacterState,
  ED_SMART_CHARACTER_PART_SLOTS,
  type EdSmartCharacterPartSlot,
  type EdSmartCharacterState,
} from "./studio-smart-editor-magic-suite";
import type { StudioSmartEditorAsset } from "./studio-smart-editor-insertion";

const OPTIONAL_PARTS: readonly EdSmartCharacterPartSlot[] = [
  "glasses", "beard", "wrinkle", "face_effect", "accessary", "accessary_head",
];

export function createSmartEditorCharacterState(): EdSmartCharacterState {
  const base = createDefaultEdSmartCharacterState("studio-vector-character");
  const partPresets = { ...base.partPresets };
  for (const slot of OPTIONAL_PARTS) partPresets[slot] = `${slot}-none`;
  return {
    ...base, partPresets,
    partColorsHex: {
      body: "#6d7de8", left_arm: "#6d7de8", right_arm: "#6d7de8",
      left_hand: "#f4c9b0", right_hand: "#f4c9b0", leg: "#334155",
      face_shape: "#f4c9b0", face_expression: "#332b35",
      front_hair: "#433445", back_hair: "#433445", glasses: "#332b35",
      beard: "#433445", wrinkle: "#9d6c5e", face_effect: "#ed8ca2",
      accessary: "#f2c14e", accessary_head: "#ed8ca2",
    },
  };
}

export function smartCharacterPartVariant(preset: string): "01" | "02" | "03" | "none" {
  if (preset === "none" || preset.endsWith("-none")) return "none";
  if (preset === "02" || preset.endsWith("-02")) return "02";
  if (preset === "03" || preset.endsWith("-03")) return "03";
  return "01";
}

/** 자체 벡터 도형으로만 조합한다. 외부 캐릭터 에셋이나 모델을 불러오지 않는다. */
export function buildSmartCharacterSvgAsset(state: EdSmartCharacterState): StudioSmartEditorAsset {
  if (![state.headAngleDeg, state.bodyAngleDeg].every(Number.isFinite)
    || Math.abs(state.headAngleDeg) > 45 || Math.abs(state.bodyAngleDeg) > 45
    || !["front", "side", "back"].includes(state.viewDirection)) {
    throw new Error("캐릭터의 방향과 회전 값이 올바르지 않아요.");
  }
  for (const slot of ED_SMART_CHARACTER_PART_SLOTS) {
    if (typeof state.partPresets[slot] !== "string"
      || !/^#(?:[\da-f]{3}|[\da-f]{6})$/iu.test(state.partColorsHex[slot])) {
      throw new Error("캐릭터 파트와 색상을 확인해 주세요.");
    }
  }
  const colors = { ...state.partColorsHex };
  for (const slot of ED_SMART_CHARACTER_PART_SLOTS) {
    const color = colors[slot];
    colors[slot] = color.length === 4 ? `#${color.slice(1).split("").map((digit) => digit + digit).join("")}` : color;
  }
  const source = parseStudioProceduralSvgSource({ version: 1, generatorVersion: 1, kind: "character",
    state: { ...state, partColorsHex: colors } });
  if (!source || source.kind !== "character") throw new Error("캐릭터 파트와 색상을 확인해 주세요.");
  state = source.state;
  const side = state.viewDirection === "side";
  const back = state.viewDirection === "back";
  const variant = (slot: EdSmartCharacterPartSlot) => smartCharacterPartVariant(state.partPresets[slot]);
  const color = (slot: EdSmartCharacterPartSlot) => state.partColorsHex[slot];
  const part = (slot: EdSmartCharacterPartSlot, shape: string, fill = true) => variant(slot) === "none" ? ""
    : `<g id="character-${slot}" fill="${fill ? color(slot) : "none"}" stroke="${fill ? "#332b35" : color(slot)}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${shape}</g>`;
  const faceX = side ? 163 : 150;
  const faceShape = variant("face_shape") === "02"
    ? `<path d="M ${faceX - 39} 75 Q ${faceX} 51 ${faceX + 39} 75 L ${faceX + 30} 131 Q ${faceX} 161 ${faceX - 30} 131 Z"/>`
    : variant("face_shape") === "03"
      ? `<rect x="${faceX - 39}" y="66" width="78" height="82" rx="19"/>`
      : `<ellipse cx="${faceX}" cy="106" rx="${side ? 32 : 41}" ry="44"/>`;
  const hairBack = variant("back_hair") === "02"
    ? "M 105 100 Q 93 58 150 52 Q 207 58 196 100 L 206 177 Q 150 196 94 177 Z"
    : variant("back_hair") === "03"
      ? "M 106 112 L 98 62 L 122 70 L 148 43 L 170 69 L 202 59 L 195 121 Z"
      : "M 104 112 Q 92 48 150 52 Q 208 49 197 112 Q 178 150 150 143 Q 122 151 104 112 Z";
  const hairFront = variant("front_hair") === "02"
    ? "M 111 79 Q 152 49 193 78 L 181 101 L 166 79 L 151 105 L 136 81 L 114 103 Z"
    : variant("front_hair") === "03"
      ? "M 108 87 Q 100 57 153 56 Q 193 57 196 78 Q 174 78 164 62 Q 137 98 108 101 Z"
      : "M 109 86 Q 111 55 152 57 Q 188 56 193 85 Q 163 79 151 69 Q 135 87 109 95 Z";
  const body = part("body", variant("body") === "02"
    ? "<path d=\"M 115 176 L 185 176 L 192 289 L 108 289 Z\"/><path d=\"M 150 179 V 284\" fill=\"none\"/>"
    : variant("body") === "03"
      ? "<path d=\"M 116 174 Q 150 184 184 174 L 201 294 L 99 294 Z\"/>"
      : "<rect x=\"109\" y=\"174\" width=\"82\" height=\"115\" rx=\"19\"/>");
  const arms = (["left", "right"] as const).map((hand, index) => {
    const armSlot = `${hand}_arm` as const;
    const handSlot = `${hand}_hand` as const;
    const x = index === 0 ? 91 : 185;
    const bend = variant(armSlot) === "02" ? (index === 0 ? 22 : -22)
      : variant(armSlot) === "03" ? (index === 0 ? 64 : -64) : 0;
    return `<g transform="rotate(${bend} ${x + 12} 185)">${part(armSlot, `<rect x="${x}" y="177" width="24" height="112" rx="${variant(armSlot) === "03" ? 4 : 12}"/>`)}${part(handSlot, variant(handSlot) === "02"
      ? `<circle cx="${x + 12}" cy="302" r="15"/>`
      : variant(handSlot) === "03"
        ? `<path d="M ${x} 297 L ${x + 1} 272 Q ${x + 6} 266 ${x + 9} 274 L ${x + 10} 290 L ${x + 16} 273 Q ${x + 23} 269 ${x + 24} 277 L ${x + 21} 305 Q ${x + 8} 319 ${x} 307 Z"/>`
        : `<ellipse cx="${x + 12}" cy="301" rx="12" ry="17"/>`)}</g>`;
  }).join("");
  const legs = part("leg", variant("leg") === "02"
    ? "<path d=\"M 112 281 H 188 L 180 408 H 155 L 150 316 L 145 408 H 119 Z\"/><path d=\"M 117 406 H 145 V 422 H 103 Q 101 412 117 406 Z M 155 406 H 182 Q 200 412 197 422 H 155 Z\"/>"
    : variant("leg") === "03"
      ? "<path d=\"M 116 282 H 184 L 197 369 H 104 Z\"/><rect x=\"119\" y=\"369\" width=\"20\" height=\"48\" rx=\"8\"/><rect x=\"161\" y=\"369\" width=\"20\" height=\"48\" rx=\"8\"/>"
      : "<rect x=\"116\" y=\"279\" width=\"29\" height=\"137\" rx=\"12\"/><rect x=\"155\" y=\"279\" width=\"29\" height=\"137\" rx=\"12\"/><path d=\"M 116 407 H 145 V 423 H 103 Q 103 413 116 407 Z M 155 407 H 184 Q 200 413 198 423 H 155 Z\"/>");
  const eyes = side ? `<circle cx="${faceX + 12}" cy="104" r="3.5"/>`
    : `<circle cx="${faceX - 15}" cy="103" r="3.5"/><circle cx="${faceX + 15}" cy="103" r="3.5"/>`;
  const mouth = variant("face_expression") === "02"
    ? `<path d="M ${faceX - 9} 126 H ${faceX + 10}" fill="none"/>`
    : variant("face_expression") === "03"
      ? `<ellipse cx="${faceX}" cy="127" rx="7" ry="9"/>`
      : `<path d="M ${faceX - 11} 122 Q ${faceX} 136 ${faceX + 11} 122" fill="none"/>`;
  const expression = back ? "" : part("face_expression", eyes + mouth);
  const glasses = back ? "" : part("glasses", variant("glasses") === "02"
    ? `<rect x="${faceX - 34}" y="93" width="28" height="20" rx="3"/><rect x="${faceX + 6}" y="93" width="28" height="20" rx="3"/><path d="M ${faceX - 6} 102 H ${faceX + 6}"/>`
    : `<circle cx="${faceX - 20}" cy="103" r="14"/><circle cx="${faceX + 20}" cy="103" r="14"/><path d="M ${faceX - 6} 102 H ${faceX + 6}"/>`, false);
  const beard = back ? "" : part("beard", variant("beard") === "02"
    ? `<path d="M ${faceX - 12} 126 Q ${faceX} 115 ${faceX + 12} 126 L ${faceX} 129 Z"/>`
    : `<path d="M ${faceX - 25} 122 Q ${faceX} 149 ${faceX + 25} 122 L ${faceX + 14} 151 L ${faceX} 160 L ${faceX - 14} 151 Z"/>`);
  const wrinkles = back ? "" : part("wrinkle", `<path d="M ${faceX - 16} 87 Q ${faceX} 83 ${faceX + 16} 87 M ${faceX - 15} 81 Q ${faceX} 77 ${faceX + 15} 81"/>`, false);
  const effect = back ? "" : part("face_effect", variant("face_effect") === "02"
    ? `<path d="M ${faceX + 31} 96 Q ${faceX + 45} 117 ${faceX + 33} 118 Q ${faceX + 24} 116 ${faceX + 31} 96 Z"/>`
    : `<ellipse cx="${faceX - 27}" cy="119" rx="9" ry="4"/><ellipse cx="${faceX + 27}" cy="119" rx="9" ry="4"/>`);
  const accessory = part("accessary", variant("accessary") === "02"
    ? "<path d=\"M 147 187 L 153 187 L 161 239 L 150 251 L 139 239 Z\"/>"
    : "<path d=\"M 128 185 Q 150 218 172 185\" fill=\"none\"/><circle cx=\"150\" cy=\"212\" r=\"7\"/>");
  const headAccessory = part("accessary_head", variant("accessary_head") === "02"
    ? "<path d=\"M 110 65 L 119 39 L 140 57 L 150 32 L 160 57 L 181 39 L 190 65 Z\"/>"
    : "<path d=\"M 175 65 L 198 49 L 197 80 Z M 175 65 L 156 47 L 156 79 Z\"/>");
  const hairBackLayer = part("back_hair", `<path d="${hairBack}"/>`);
  const head = `<g transform="rotate(${state.headAngleDeg} 150 160)">${back ? "" : hairBackLayer}${part("face_shape", faceShape)}${expression}${glasses}${beard}${wrinkles}${effect}${back ? hairBackLayer : part("front_hair", `<path d="${hairFront}"/>`)}${headAccessory}</g>`;
  const flip = `translate(${state.flipX ? 300 : 0} ${state.flipY ? 450 : 0}) scale(${state.flipX ? -1 : 1} ${state.flipY ? -1 : 1})`;
  const turn = side ? "translate(37.5 0) scale(0.75 1)" : "translate(0 0)";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="500" viewBox="-70 -30 440 500"><g transform="${flip}"><g transform="${turn}"><g transform="rotate(${state.bodyAngleDeg} 150 245)">${legs}${arms}${body}${accessory}${head}</g></g></g></svg>`;
  return { svg, width: 440, height: 500, label: "벡터 캐릭터", proceduralSvg: source };
}
