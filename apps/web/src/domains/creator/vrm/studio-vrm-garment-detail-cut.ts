import type { GarmentPart } from "./studio-vrm-wardrobe";

export type GarmentPanelDetail =
  | "knit-inset" | "knit-edge" | "knit-buttons" | "knit-pockets" | "knit-hem"
  | "zip-tape" | "zip-teeth" | "zip-pockets" | "folded-hood"
  | "rib-lines" | "waistband" | "fly" | "side-pockets" | "seat-inset";

type ColorRegion = NonNullable<GarmentPart["colorRegion"]>;

/** 장식도 몸판 전체의 단면·축·본을 갖는다. 단추 같은 작은 조각을 따로 스키닝하면 상체를 굽힐 때 떨어진다. */
function panel(
  shell: GarmentPart, detail: GarmentPanelDetail, colorRegion: ColorRegion, color?: string,
): GarmentPart {
  if (shell.shape.kind !== "lathe") throw new Error("의상 장식의 기준 단면을 찾지 못했습니다.");
  return { ...shell, shape: { ...shell.shape, detail }, colorRegion, color };
}

export function cardiganPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell,
    panel(shell, "knit-inset", "trim", "#fff0d5"),
    panel(shell, "knit-edge", "hem", "#b37659"),
    panel(shell, "knit-pockets", "pocket"),
    panel(shell, "knit-buttons", "button", "#f8d58e"),
    panel(shell, "knit-hem", "hem"),
  ];
}

export function hoodedJacketPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell, panel(shell, "folded-hood", "hood"),
    panel(shell, "zip-tape", "hood"), panel(shell, "zip-teeth", "body", "#4e493e"),
    panel(shell, "zip-pockets", "sleeve"), panel(shell, "knit-hem", "sleeve"),
  ];
}

export function sweaterPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell,
    panel(shell, "rib-lines", "sleeve", "#f3e4cc"),
    panel(shell, "knit-hem", "sleeve"),
  ];
}

export function trouserPanels(shell: GarmentPart): GarmentPart[] {
  return [
    shell, panel(shell, "side-pockets", "pocket"), panel(shell, "seat-inset", "body"),
    panel(shell, "waistband", "belt"), panel(shell, "fly", "trim"),
  ];
}
