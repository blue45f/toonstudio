/**
 * 시작 묶음(작업 규격·브러시·투시·컬러칩) 모델. 서버가 저장한 적 없는 모집에도 기본 묶음을 만들어 주므로
 * 그 기본값을 가려 '아직 저장하지 않았어요' + 빈 양식으로 보인다.
 */

import type { ManuscriptColorProfileView, PartyStarterKitView } from "@/platform/studio-ecosystem-client";

export { isServerDefaultStarterKit } from "../plaza-provenance";

export const KIT_COLOR_PROFILES: readonly ManuscriptColorProfileView[] = ["sRGB", "Display-P3", "CMYK", "Grayscale"];
export const KIT_WIDTH_RANGE = { min: 400, max: 10_000 } as const;
export const KIT_DPI_RANGE = { min: 72, max: 1200 } as const;
export const KIT_MAX_CHIPS = 12;

export interface KitChip {
  readonly role: string;
  readonly hex: string;
}

export interface KitDraft {
  readonly workTitle: string;
  readonly canvasWidthPx: number;
  readonly dpi: number;
  readonly colorProfile: ManuscriptColorProfileView;
  readonly brushSpec: string;
  readonly perspectiveGuide: string;
  readonly chips: readonly KitChip[];
}

/** 숫자 규격만 채운 빈 양식. 작품명·브러시·투시·칩은 비운다(지어내지 않는다). */
export const BLANK_KIT: KitDraft = Object.freeze({
  workTitle: "",
  canvasWidthPx: 1440,
  dpi: 300,
  colorProfile: "sRGB",
  brushSpec: "",
  perspectiveGuide: "",
  chips: [],
});

export function kitFromServer(view: PartyStarterKitView): KitDraft {
  return {
    workTitle: view.workTitle,
    canvasWidthPx: view.canvasWidthPx,
    dpi: view.dpi,
    colorProfile: view.colorProfile,
    brushSpec: view.brushSpecKo,
    perspectiveGuide: view.perspectiveGuideKo,
    chips: view.colorChips.map((chip) => ({ role: chip.roleKo, hex: chip.hex })),
  };
}

export type KitProblem = "title" | "width" | "dpi" | "brush" | "perspective" | "chips";

const HEX_RE = /^#[0-9a-f]{6}$/i;

/**
 * 서버는 빈 칸을 자기 기본 문장으로 채워 저장한다. 그래서 서버 저장 전에 모든 칸을 요구한다.
 * 내려받기(JSON)는 빈 칸이 있어도 된다.
 */
export function kitProblems(kit: KitDraft): readonly KitProblem[] {
  const problems: KitProblem[] = [];
  if (kit.workTitle.trim().length === 0) problems.push("title");
  if (!(kit.canvasWidthPx >= KIT_WIDTH_RANGE.min && kit.canvasWidthPx <= KIT_WIDTH_RANGE.max)) problems.push("width");
  if (!(kit.dpi >= KIT_DPI_RANGE.min && kit.dpi <= KIT_DPI_RANGE.max)) problems.push("dpi");
  if (kit.brushSpec.trim().length === 0) problems.push("brush");
  if (kit.perspectiveGuide.trim().length === 0) problems.push("perspective");
  if (kit.chips.filter((chip) => chip.role.trim().length > 0 && HEX_RE.test(chip.hex)).length === 0) problems.push("chips");
  return problems;
}

export function kitToPayload(kit: KitDraft): Omit<PartyStarterKitView, "partyId" | "updatedAt"> {
  return {
    workTitle: kit.workTitle.trim(),
    canvasWidthPx: Math.round(kit.canvasWidthPx),
    dpi: Math.round(kit.dpi),
    colorProfile: kit.colorProfile,
    brushSpecKo: kit.brushSpec.trim(),
    perspectiveGuideKo: kit.perspectiveGuide.trim(),
    colorChips: kit.chips
      .filter((chip) => chip.role.trim().length > 0 && HEX_RE.test(chip.hex))
      .slice(0, KIT_MAX_CHIPS)
      .map((chip) => ({ roleKo: chip.role.trim(), hex: chip.hex.toUpperCase() })),
  };
}

/** 내려받을 JSON. 빈 칸은 빈 값 그대로 둔다. */
export function kitDownloadJson(partyId: string, kit: KitDraft): string {
  return JSON.stringify({ schema: "toonstudio.plaza-starter-pack/1", partyId, ...kitToPayload(kit) }, null, 2);
}

/** 브라우저 내려받기. 내려받기를 시작했으면 true. */
export function downloadKitFile(partyId: string, kit: KitDraft): boolean {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof document === "undefined") return false;
  const blob = new Blob([kitDownloadJson(partyId, kit)], { type: "application/json;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = `toonstudio-starter-pack-${partyId}.json`;
  anchor.click();
  URL.revokeObjectURL(href);
  return true;
}
