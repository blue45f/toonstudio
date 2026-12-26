import type { StudioBg3dVarcoHeroPropPart as Part } from "./studio-bg3d-webtoon-world-sculpt";

const gilding = "#dda651";
const shine = "#ffe3a0";
const garnet = "#76233d";
const crimson = "#bc355c";

/** 바닥에서 단상까지 두 단, 단상 위 47cm에 방석 윗면이 오도록 한다. */
export function palaceThroneParts(): readonly Part[] {
  const parts: Part[] = [];
  function panel(name: string, offset: Part["offset"], scale: Part["scale"], color: string, rotation?: Part["rotation"]) {
    parts.push({ name, kind: "box", offset, scale, role: "trim", color, ...(rotation ? { rotation } : {}) });
  }
  panel("권좌 아래 계단", [0, 0.083, 0.425], [2.64, 0.166, 1.95], "#b28a70");
  panel("권좌 계단 금선", [0, 0.13, 1.409], [2.64, 0.034, 0.02], shine);
  panel("권좌 단상", [0, 0.25, 0.215], [2.37, 0.168, 1.52], "#c59b78");
  panel("권좌 금박 테두리", [0, 0.3, 0.98], [2.37, 0.034, 0.024], shine);
  panel("권좌 좌석 받침", [0, 0.518, 0], [0.93, 0.368, 0.74], gilding);
  panel("권좌 좌석", [0, 0.753, 0.046], [0.91, 0.102, 0.642], crimson);
  panel("권좌 등받이", [0, 1.41, -0.36], [1.05, 1.53, 0.17], gilding);
  panel("등받이 벨벳", [0, 1.43, -0.241], [0.851, 1.31, 0.083], garnet);
  for (const dir of [-1, 1]) {
    panel("금박 팔걸이 받침", [dir * 0.477, 0.68, 0.264], [0.112, 0.692, 0.143], gilding);
    panel("권좌 팔걸이", [dir * 0.48, 1.03, 0.01], [0.145, 0.106, 0.735], shine);
    panel("국장 날개", [dir * 0.252, 2.226, -0.33], [0.57, 0.14, 0.168], shine, [0, 0, -dir * 0.37]);
    parts.push({ kind: "sphere", name: "권좌 금구", offset: [dir * 0.476, 1.113, 0.29], scale: [0.128, 0.128, 0.128], color: gilding, role: "trim" });
  }
  panel("권좌 보석 받침", [0, 2.231, -0.199], [0.282, 0.282, 0.118], gilding, [0, 0, Math.PI / 4]);
  panel("가넷 문장", [0, 2.231, -0.122], [0.174, 0.174, 0.053], crimson, [0, 0, Math.PI / 4]);
  for (const x of [-0.217, 0, 0.217]) {
    parts.push({ name: "쿠션 단추", kind: "sphere", role: "trim", offset: [x, 1.77, -0.196], scale: [0.053, 0.053, 0.031], color: shine });
  }
  return parts;
}
