import type { StudioAsset3dWebtoonPropEntry } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { unitMeshFullSizeForKind } from "./studio-bg3d-background-object-cluster";
import type { Bg3dPrimitiveItem, Bg3dPrimitiveShape, Vec3 } from "./studio-bg3d-rea-primitives";

type Part = (
  suffix: string, center: Vec3, size: Vec3, color: string,
  shape?: Bg3dPrimitiveShape, rotation?: Vec3,
) => void;

const sides = [[-1, "l"], [1, "r"]] as const;
const alongX: Vec3 = [0, 0, Math.PI / 2];
const alongZ: Vec3 = [Math.PI / 2, 0, 0];
const brass = "#dba554";
const steel = "#8494a5";
const ink = "#28374b";
const ivory = "#fff3de";
const walnut = "#865037";

function schoolDesk(add: Part) {
  // 상판 높이 75cm, 교과서 윗면 78cm. 표지와 종이의 기울기도 함께 맞춘다.
  const book: Vec3 = [0, -0.12, 0];
  add("book-bottom", [-0.1, 0.752, -0.15], [0.22, 0.004, 0.28], "#217477", "box", book);
  add("textbook", [-0.1, 0.764, -0.15], [0.214, 0.02, 0.274], ivory, "box", book);
  add("book-cover", [-0.1, 0.776, -0.15], [0.22, 0.004, 0.28], "#42a8a1", "box", book);
  add("book-label", [-0.092, 0.779, -0.216], [0.127, 0.002, 0.062], ivory, "box", book);
  add("exercise-pad", [0.168, 0.754, -0.152], [0.156, 0.008, 0.194], "#f5b084");
  add("exercise-sheet", [0.168, 0.76, -0.152], [0.144, 0.004, 0.174], "#fff9e6");
  add("pencil", [0.071, 0.755, -0.144], [0.01, 0.161, 0.01], "#f2ac42", "cylinder", alongZ);
  add("eraser", [0.071, 0.755, -0.233], [0.011, 0.017, 0.011], "#f0828a", "cylinder", alongZ);
  add("trim", [0, 0.723, 0.086], [0.674, 0.012, 0.004], walnut);
  add("cubby", [0, 0.649, 0.046], [0.491, 0.083, 0.004], ink);
  add("reader", [-0.108, 0.623, 0.051], [0.22, 0.027, 0.009], "#955661");
  add("binder", [-0.104, 0.649, 0.054], [0.21, 0.025, 0.013], "#edbe65");
  for (const [side, id] of sides) {
    for (const [z, end] of [[-0.342, "back"], [0.036, "front"]] as const) {
      add(`desk-leg-${end}-${id}`, [side * 0.285, 0.375, z], [0.032, 0.67, 0.032], "#556373", "cylinder");
      add(`foot-${end}-${id}`, [side * 0.285, 0.02, z], [0.045, 0.04, 0.045], ink, "cylinder");
    }
    add("brace-" + id, [side * 0.174, 0.19, 0.192], [0.021, 0.312, 0.021], steel, "cylinder", alongZ);
    add("bolt-" + id, [side * 0.174, 0.708, 0.397], [0.017, 0.004, 0.017], ink, "cylinder", alongZ);
  }
  // 가방은 의자 옆이 비는 폭 14cm 안에 넣고 손잡이를 책상 아래 걸쇠에 건다.
  add("bag-hook", [0.273, 0.674, 0.117], [0.018, 0.019, 0.166], steel);
  add("bag-strap", [0.273, 0.628, 0.164], [0.096, 0.111, 0.014], ink, "torus", [0, Math.PI / 2, 0]);
  add("bag", [0.273, 0.448, 0.206], [0.11, 0.339, 0.226], "#374f76", "capsule");
  add("bag-pocket", [0.326, 0.398, 0.206], [0.041, 0.146, 0.158], "#506a92", "capsule");
  add("bag-zip", [0.342, 0.433, 0.205], [0.009, 0.009, 0.104], brass);
  add("bag-tag", [0.346, 0.391, 0.21], [0.004, 0.025, 0.05], ivory);
}

function lockers(add: Part) {
  add("sill", [0, 0.047, 0.208], [1.194, 0.039, 0.043], "#526475");
  add("cap", [0, 1.838, 0.216], [1.196, 0.024, 0.052], "#c3d0d6");
  for (const [col, tone] of ["#94afbb", "#b7ccd1", "#9ab6c8"].entries()) {
    const x = (col - 1) * 0.4;
    const index = col + 1;
    add("door-" + index, [x, 0.95, 0.205], [0.385, 1.74, 0.03], tone);
    add("label-" + index, [x, 1.69, 0.225], [0.14, 0.068, 0.01], ivory);
    // 표찰에 막대 한 개부터 세 개까지 붙여 번호를 구분한다.
    for (let j = 0; j < index; j++) {
      add(`mark-${index}-${j}`, [x + (j - col / 2) * 0.023, 1.69, 0.232], [0.009, 0.039, 0.004], ink);
    }
    for (const [i, level] of ["top", "middle", "bottom"].entries()) {
      add(`vent-${level}-${index}`, [x, 1.59 - i * 0.035, 0.223], [0.201, 0.014, 0.009], "#526676");
    }
    for (const [i, y] of [0.319, 1.451].entries()) {
      add(`hinge-${index}-${i}`, [x + 0.192, y, 0.221], [0.014, 0.105, 0.014], steel, "cylinder");
    }
    add("handle-" + index, [x - 0.128, 0.95, 0.224], [0.056, 0.172, 0.01], ink);
    add("grip-" + index, [x - 0.128, 0.932, 0.237], [0.016, 0.09, 0.022], "#c0cdd2", "capsule");
    add("latch-" + index, [x - 0.128, 1.005, 0.234], [0.032, 0.012, 0.032], brass, "cylinder", alongZ);
    add("keyhole-" + index, [x - 0.128, 1.005, 0.241], [0.005, 0.018, 0.003], ink);
  }
}

function parkBench(add: Part) {
  // 등판은 뒤로 살짝 젖히고, 좌판과 등판 모두 판재 사이가 실제로 뚫려 있다.
  for (const [i, color] of ["#aa6846", "#bf7951", "#ce8955", "#b16b42"].entries()) {
    add(i ? "seat-" + i : "", [0, 0.436, -0.153 + i * 0.126], [1.44, 0.048, 0.11], color);
  }
  for (const [i, name] of ["back-rail", "back-middle", "backrest"].entries()) {
    add(name, [0, 0.536 + 0.116 * i, -0.236 - 0.012 * i], [1.44, 0.098, 0.051],
      i === 1 ? "#ba7047" : "#a4623c", "box", [-0.1, 0, 0]);
  }
  const frame = "#364d58";
  add("support-bar", [0, 0.357, 0.036], [1.44, 0.074, 0.12], frame);
  for (const [side, id] of sides) {
    const x = side * 0.754;
    add("leg-f" + id, [x, 0.321, 0.248], [0.068, 0.574, 0.068], frame);
    add("leg-b" + id, [x, 0.416, -0.248], [0.068, 0.764, 0.068], frame);
    add("saddle-" + id, [side * 0.702, 0.393, 0.036], [0.086, 0.038, 0.498], frame);
    add("brace-" + id, [x, 0.188, 0], [0.049, 0.048, 0.497], frame);
    add("arm-" + id, [x, 0.632, 0.04], [0.082, 0.539, 0.079], frame, "capsule", alongZ);
    add("arm-trim-" + id, [x, 0.67, 0.043], [0.034, 0.304, 0.014], brass, "capsule", alongZ);
    add("scroll-" + id, [x, 0.524, 0.022], [0.26, 0.184, 0.03], frame, "torus", [0, Math.PI / 2, 0]);
    for (const edge of [-1, 1]) {
      add(`foot-${id}-${edge === 1 ? "front" : "rear"}`, [x, 0.017, edge * 0.248], [0.092, 0.034, 0.128], frame);
    }
    for (let i = 0; i < 4; i++) {
      add(`seat-bolt-${id}-${i}`, [side * 0.68, 0.461, -0.153 + 0.126 * i], [0.017, 0.005, 0.017], ink, "cylinder");
    }
    for (let i = 0; i < 3; i++) {
      add(`back-bolt-${id}-${i}`, [side * 0.68, 0.536 + 0.116 * i, -0.21 - i * 0.012],
        [0.017, 0.005, 0.017], brass, "cylinder", alongZ);
    }
  }
}

function entryDoor(add: Part) {
  const frame = "#344761";
  add("", [0, 1.055, -0.01], [0.93, 2.05, 0.06], "#577082");
  add("door-frame", [0, 1.059, -0.065], [1.04, 2.058, 0.05], frame);
  add("threshold", [0, 0.015, -0.013], [1.047, 0.03, 0.148], steel);
  add("lintel", [0, 2.119, -0.004], [1.049, 0.062, 0.079], frame);
  for (const [side, id] of sides) {
    add("jamb-" + id, [side * 0.499, 1.059, -0.002], [0.052, 2.058, 0.076], frame);
    add("stile-" + id, [side * 0.403, 1.06, 0.021], [0.01, 1.908, 0.005], "#3c5266");
  }
  for (const [i, y] of [0.106, 0.414, 1.87, 2.014].entries()) {
    add("rail-" + i, [0, y, 0.021], [0.796, 0.011, 0.005], "#3c5266");
  }
  for (const [i, y] of [0.32, 1.08, 1.88].entries()) {
    add("hinge-" + i, [-0.47, y, 0.018], [0.028, 0.143, 0.028], steel, "cylinder");
  }
  add("unit-plate", [0, 1.688, 0.027], [0.227, 0.104, 0.014], "#deb772");
  add("number-ring", [0, 1.688, 0.036], [0.047, 0.068, 0.006], frame, "torus");
  for (const [side, id] of sides) {
    add("number-" + id, [side * 0.062, 1.688, 0.036], [0.011, 0.063, 0.005], frame);
  }
  add("peephole", [0, 1.475, 0.024], [0.042, 0.009, 0.042], brass, "cylinder", alongZ);
  add("lens", [0, 1.475, 0.03], [0.023, 0.006, 0.023], ink, "cylinder", alongZ);
  add("digital-keypad", [0.33, 1.12, 0.039], [0.104, 0.28, 0.038], "#1c2a42");
  add("keypad-led", [0.33, 1.226, 0.06], [0.079, 0.028, 0.004], "#80e5e0");
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 3; x++) {
      add(`key-${3 * y + x}`, [0.305 + 0.025 * x, 1.188 - y * 0.03, 0.06], [0.016, 0.005, 0.016],
        x === 2 && y === 3 ? brass : "#c7dfe8", "cylinder", alongZ);
    }
  }
  add("handle-pivot", [0.33, 1.028, 0.067], [0.057, 0.021, 0.057], steel, "cylinder", alongZ);
  add("lever-handle", [0.262, 1.028, 0.076], [0.035, 0.188, 0.028], "#cddce2", "capsule", alongX);
  add("lever-inset", [0.248, 1.028, 0.089], [0.082, 0.007, 0.002], frame);
}

function cafe(add: Part) {
  add("brass-lip", [0, 0.741, 0], [0.784, 0.009, 0.784], brass, "cylinder");
  add("pedestal", [0, 0.055, 0], [0.119, 0.03, 0.119], brass, "cylinder");
  add("post-collar", [0, 0.657, 0], [0.094, 0.025, 0.094], brass, "cylinder");
  for (const [side, id] of sides) {
    const x = 0.55 * side;
    add(`chair-${id}-pad`, [x, 0.46, 0], [0.349, 0.048, 0.349], "#426d6c", "sphere");
    add(`chair-${id}-cap`, [side * 0.694, 0.746, 0], [0.06, 0.341, 0.028], "#c48756", "capsule", alongZ);
    for (const edge of [-1, 1]) {
      add(`chair-${id}-rung-${edge === 1 ? "front" : "back"}`,
        [x, 0.218, edge * 0.102], [0.02, 0.208, 0.02], walnut, "cylinder", alongX);
    }
    // 컵 받침은 상판에서 시작하고 커피는 컵보다 1mm 위에 보인다.
    const tx = 0.218 * side;
    const tz = 0.062 * side;
    add("coffee-saucer-" + id, [tx, 0.764, tz], [0.14, 0.008, 0.14], "#f1dfc6", "cylinder");
    add(side === -1 ? "coffee-cups" : "coffee-cup-r", [tx, 0.801, tz], [0.084, 0.066, 0.084], ivory, "cylinder");
    add("coffee-" + id, [tx, 0.834, tz], [0.071, 0.002, 0.071], "#743821", "cylinder");
    add("coffee-handle-" + id, [tx + side * 0.046, 0.802, tz], [0.045, 0.044, 0.012], ivory, "torus");
    add("coffee-foam-" + id, [tx, 0.836, tz], [0.049, 0.03, 0.003], "#ecc89d", "torus", alongZ);
  }
  add("coffee-plate", [0.006, 0.766, 0.111], [0.175, 0.012, 0.175], "#ecf5ee", "cylinder");
  for (const [side, id] of sides) {
    add("coffee-cookie-" + id, [0.006 + side * 0.038, 0.78, 0.111], [0.072, 0.016, 0.072], "#dc984c", "cylinder");
    add("coffee-jam-" + id, [0.006 + side * 0.038, 0.789, 0.111], [0.037, 0.004, 0.036], "#a13e45", "sphere");
  }
}

function sofa(add: Part) {
  add("", [0, 0.21, -0.01], [2.1, 0.2, 0.9], "#377575");
  add("apron", [0, 0.249, 0.442], [2.088, 0.012, 0.005], "#83bab1");
  add("backrest", [0, 0.53, -0.381], [2.1, 0.44, 0.158], "#377575");
  for (const [side, id] of sides) {
    for (const [end, z] of [["f", 0.34], ["b", -0.34]] as const) {
      add(`cap-${end}${id}`, [side * 0.9, 0.022, z], [0.092, 0.022, 0.092], brass);
    }
    add("arm-" + id, [side * 0.95, 0.474, 0.074], [0.2, 0.328, 0.752], "#377575");
    add("roll-" + id, [side * 0.95, 0.636, 0.078], [0.199, 0.74, 0.151], "#55948e", "capsule", alongZ);
    const pose: Vec3 = [-0.29, -side * 0.18, side * 0.21];
    add("pillow-" + id, [side * 0.644, 0.599, -0.027], [0.323, 0.304, 0.101],
      side === 1 ? "#ba7259" : "#c08b47", "box", pose);
    add("pillow-face-" + id, [side * 0.644, 0.599, -0.027], [0.364, 0.338, 0.199],
      side === 1 ? "#e49978" : "#f2c577", "sphere", pose);
  }
  // 좌판과 등받이를 세 자리로 나누고 둥근 앞쪽 모서리를 따라 솔기를 붙인다.
  for (const i of [-1, 0, 1]) {
    const x = 0.566 * i;
    const slot = i + 2;
    add("cushion-" + slot, [x, 0.38, 0.105], [0.55, 0.14, 0.624], "#62a49e");
    add("seat-roll-" + slot, [x, 0.38, 0.413], [0.14, 0.55, 0.087], "#62a49e", "capsule", alongX);
    add("seam-" + slot, [x, 0.379, 0.455], [0.009, 0.319, 0.007], "#abd7c9", "capsule", alongX);
    add("pad-" + slot, [x, 0.601, -0.245], [0.55, 0.3, 0.162], "#367775", "box", [-0.126, 0, 0]);
    add("pad-top-" + slot, [x, 0.748, -0.264], [0.18, 0.552, 0.169], "#5e9f97", "capsule", alongX);
    add("pad-front-" + slot, [x, 0.628, -0.194], [0.566, 0.392, 0.153], "#5e9f97", "sphere", [-0.126, 0, 0]);
    add("button-" + slot, [x, 0.643, -0.119], [0.031, 0.031, 0.011], "#326960", "sphere");
  }
}

function singleBed(add: Part) {
  add("", [0, 0.24, 0.01], [1.039, 0.14, 1.9], "#b17c53");
  add("headboard", [0, 0.42, -0.99], [1.05, 0.84, 0.1], walnut);
  add("head-cap", [0, 0.86, -0.985], [1.05, 0.04, 0.11], "#b8784d");
  add("head-panel", [0, 0.627, -0.936], [0.89, 0.363, 0.019], "#c59067");
  add("footboard", [0, 0.176, 0.996], [1.05, 0.352, 0.072], walnut);
  add("foot-cap", [0, 0.369, 0.992], [1.05, 0.034, 0.096], "#ce976c");
  add("foot-panel", [0, 0.194, 1.036], [0.89, 0.214, 0.008], "#b97c53");
  add("pillow", [0, 0.539, -0.687], [0.662, 0.098, 0.321], "#f6e6d4");
  add("pillow-loft", [0, 0.567, -0.687], [0.744, 0.154, 0.362], "#fff5de", "sphere");
  add("pillow-seam", [0, 0.544, -0.524], [0.012, 0.668, 0.014], "#da9f78", "capsule", alongX);
  add("duvet", [0, 0.527, 0.258], [0.976, 0.074, 1.36], "#6e9fb3");
  add("duvet-fold", [0, 0.581, -0.306], [0.99, 0.034, 0.238], "#e4efea");
  add("fold-roll", [0, 0.575, -0.404], [0.056, 1.009, 0.056], "#f2f5e9", "capsule", alongX);
  add("fold-stripe", [0, 0.599, -0.221], [0.968, 0.002, 0.024], "#93b7be");
  add("runner", [0, 0.568, 0.686], [0.989, 0.009, 0.327], "#345977");
  for (const i of [-1, 0, 1]) {
    add("stitch-" + (i + 2), [i * 0.257, 0.565, 0.172], [0.007, 0.003, 0.695], "#90bdc9");
    add("quilt-" + (i + 2), [0, 0.565, 0.172 + i * 0.255], [0.973, 0.002, 0.007], "#90bdc9");
  }
  for (const [side, id] of sides) {
    add("trim-" + id, [side * 0.461, 0.645, -0.93], [0.039, 0.391, 0.043], "#b9784a");
    add("brass-" + id, [side * 0.461, 0.786, -0.907], [0.022, 0.006, 0.022], brass, "cylinder", alongZ);
    add("runner-stripe-" + id, [0, 0.574, 0.686 + side * 0.122], [0.987, 0.004, 0.021], "#efb869");
    // 이불 두께를 옆면까지 이어서 옆에서 보더라도 매트리스 위로 이불 끝이 부드럽게 내려오게 한다.
    add("duvet-edge-" + id, [side * 0.488, 0.479, 0.258], [0.066, 1.359, 0.165], "#6493ac", "capsule", alongZ);
    add("runner-drop-" + id, [side * 0.488, 0.477, 0.684], [0.072, 0.344, 0.181], "#345977", "capsule", alongZ);
    add("frame-trim-" + id, [side * 0.512, 0.209, 0.01], [0.026, 0.022, 1.893], walnut);
    for (const [i, z] of [-0.834, 0.85].entries()) {
      add(`anchor-${id}-${i}`, [side * 0.517, 0.259, z], [0.021, 0.016, 0.021], brass, "cylinder", alongX);
    }
  }
}

function studioDesk(add: Part) {
  // 화면의 로컬 좌표로 배치해야 안쪽으로 기울인 두 모니터에서도 그림과 테두리가 겹치지 않는다.
  for (const [side, id] of sides) {
    const yaw = -side * 0.16;
    const panel = (
      name: string, u: number, v: number, w: number, h: number, color: string,
      front = 0.0535, shape: "box" | "sphere" = "box",
    ) => {
      add("screen-" + name,
        [side * 0.304 + u * Math.cos(yaw) + front * Math.sin(yaw), 1.015 + v,
          -0.16 - u * Math.sin(yaw) + front * Math.cos(yaw)],
        [w, h, 0.004], color, shape, [0, yaw, 0]);
    };
    if (side < 0) {
      panel("sky", 0, 0, 0.497, 0.27, "#5b7caa");
      panel("moon", 0.116, 0.056, 0.091, 0.091, "#ffe1a0", 0.0575, "sphere");
      for (const [i, h] of [0.109, 0.162, 0.073].entries()) {
        panel("tower-" + i, -0.16 + i * 0.159, -0.135 + h / 2, 0.156, h, ink, 0.0575);
      }
    } else {
      panel("paper", -0.055, 0, 0.329, 0.26, "#e4ede9");
      panel("sketch", -0.064, 0.041, 0.269, 0.125, "#7fabae", 0.0575);
      panel("caption", -0.111, -0.07, 0.167, 0.024, "#527382", 0.0575);
      panel("layers", 0.183, 0.065, 0.104, 0.099, "#f3be83");
      panel("swatches", 0.183, -0.03, 0.104, 0.041, "#e08667");
    }
    add("chair-side-" + id, [side * 0.218, 0.544, 0.154], [0.029, 0.153, 0.039], ink);
    add("armrest-" + id, [side * 0.218, 0.617, 0.131], [0.054, 0.271, 0.039], "#5c7882", "capsule", alongZ);
  }
  add("mat", [0.324, 0.762, 0.123], [0.186, 0.004, 0.184], "#5e8192");
  add("mouse", [0.335, 0.782, 0.114], [0.071, 0.036, 0.119], "#edf2e6", "sphere", [0, 0.136, 0]);
  for (let i = 0; i < 4; i++) {
    add("row-" + i, [-0.021, 0.794, 0.053 + i * 0.028], [0.345, 0.009, 0.02], "#a9bfca");
  }
  add("enter", [0.177, 0.794, 0.118], [0.034, 0.009, 0.056], "#ef9766");
  add("space", [0.001, 0.794, 0.168], [0.16, 0.009, 0.022], ivory);
  add("chair-spine", [0, 0.703, 0.352], [0.072, 0.455, 0.039], "#26374e");
  add("lumbar", [0, 0.636, 0.279], [0.422, 0.122, 0.106], "#637e8e", "capsule", alongX);
  add("headrest", [0, 0.955, 0.322], [0.119, 0.36, 0.098], "#617f8a", "capsule", alongX);
  add("edge", [0, 0.721, 0.245], [1.392, 0.013, 0.008], walnut);
}

const furniture = new Map<string, (add: Part) => void>([
  ["prop_school_desk_chair", schoolDesk],
  ["prop_school_steel_lockers", lockers],
  ["prop_wooden_park_bench", parkBench],
  ["prop_apartment_keypad_door", entryDoor],
  ["prop_cafe_table_set", cafe],
  ["prop_teal_fabric_sofa", sofa],
  ["prop_wooden_single_bed", singleBed],
  ["prop_dual_monitor_office_desk", studioDesk],
]);

/** 자리가 넉넉할 때만 쓸 가구 묘사. 원본 부품의 순서·선택 기준·그룹은 그대로 둔다. */
export function detailStudioInteriorProp(
  prop: StudioAsset3dWebtoonPropEntry,
  parts: readonly Bg3dPrimitiveItem[],
  anchor: readonly [number, number],
  idPrefix: string,
): readonly Bg3dPrimitiveItem[] {
  const draw = furniture.get(prop.id);
  if (!draw) return parts;
  const base = idPrefix + "-" + prop.id;
  const main = parts.find(item => item.id === base && item.tags.includes("varco3d-prop"));
  if (!main) return parts;
  const objects = new Map(parts.map(item => [item.id, item]));
  const detailTags = ["varco3d-prop-detail", prop.category, prop.id];
  draw((suffix, center, size, color, shape = "box", rotation = [0, 0, 0]) => {
    const id = suffix ? base + "-" + suffix : base;
    const original = objects.get(id);
    // 얇은 솔기와 키패드도 제 두께를 유지하도록 미터 단위 치수를 도형별 배율로 바꾼다.
    const [w, h, d] = unitMeshFullSizeForKind(shape);
    objects.set(id, {
      ...(original ?? main), id, color, shape, rotation,
      tags: original?.tags ?? detailTags,
      position: [anchor[0] + center[0], center[1], anchor[1] + center[2]],
      scale: [size[0] / w, size[1] / h, size[2] / d],
    });
  });
  return [...objects.values()];
}
