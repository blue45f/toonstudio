import {
  commitStudioFilterEditHistory,
  createStudioFilterEditHistory,
  redoStudioFilterEditHistory,
  undoStudioFilterEditHistory,
} from "../filter/studio-filter-edit-history";

import type { StudioFilterEditHistory } from "../filter/studio-filter-edit-history";
import type { NormalLightingCelSettings } from "@toonstudio/contracts/studio-normal-lighting";
import type { NormalLightingLight, NormalLightingSettings } from "./studio-normal-lighting";

export type NormalLightingHistoryScope = readonly (string | null)[];
export interface NormalLightingHistory {
  readonly scope: NormalLightingHistoryScope;
  readonly generation: symbol;
  readonly edits: StudioFilterEditHistory<NormalLightingSettings>;
}
export type NormalLightingHistoryAction =
  | { readonly generation: symbol; readonly kind: "change"; readonly settings: NormalLightingSettings }
  | { readonly generation: symbol; readonly kind: "undo" | "redo" };

const lightFields = ["id", "kind", "enabled", "color", "intensity", "azimuth", "elevation",
  "x", "y", "height", "targetX", "targetY", "range", "cone", "backlightStrength", "rimStrength", "rimPower"] as const satisfies readonly (keyof NormalLightingLight)[];

const celFields = ["enabled", "shadowThreshold", "highlightThreshold", "smoothness", "cleanup", "shadowColor",
  "highlightColor", "gamma", "gain", "mix"] as const satisfies readonly (keyof NormalLightingCelSettings)[];

function snapshot(settings: NormalLightingSettings): NormalLightingSettings {
  return { ...settings, lights: settings.lights.map((light) => ({ ...light })), ...(settings.cel ? { cel: { ...settings.cel } } : {}) };
}
function sameCel(before: NormalLightingCelSettings | undefined, after: NormalLightingCelSettings | undefined): boolean {
  return before === undefined || after === undefined ? before === after : celFields.every(field => before[field] === after[field]);
}
function sameSettings(before: NormalLightingSettings, after: NormalLightingSettings): boolean {
  return before.ambient === after.ambient && before.ambientColor === after.ambientColor
    && before.convention === after.convention && sameCel(before.cel, after.cel) && before.lights.length === after.lights.length
    && before.lights.every((light, index) => {
      const other = after.lights[index];
      return other !== undefined && lightFields.every((field) => {
        if (field === "backlightStrength" || field === "rimStrength") return (light[field] ?? 0) === (other[field] ?? 0);
        if (field === "rimPower") return (light[field] ?? 4) === (other[field] ?? 4);
        return light[field] === other[field];
      });
    });
}
export function sameNormalLightingHistoryScope(before: NormalLightingHistoryScope, after: NormalLightingHistoryScope): boolean {
  return before.length === after.length && before.every((value, index) => value === after[index]);
}

/** 기존 50단계 초안 기록을 재사용한다. 이미지 바이트와 문서 명령은 기록하지 않는다. */
export function createNormalLightingHistory(scope: NormalLightingHistoryScope, settings: NormalLightingSettings): NormalLightingHistory {
  return { scope: [...scope], generation: Symbol("normal-lighting-draft"), edits: createStudioFilterEditHistory(snapshot(settings)) };
}

/** 원본을 A → B → A로 바꿔도 이전 A의 콜백은 새 세대에 들어오지 못한다. */
export function updateNormalLightingHistory(history: NormalLightingHistory, action: NormalLightingHistoryAction): NormalLightingHistory {
  if (action.generation !== history.generation) return history;
  if (action.kind === "change") {
    if (sameSettings(history.edits.present, action.settings)) return history;
    return { ...history, edits: commitStudioFilterEditHistory(history.edits, snapshot(action.settings), 0) };
  }
  const edits = action.kind === "undo" ? undoStudioFilterEditHistory(history.edits) : redoStudioFilterEditHistory(history.edits);
  return edits === history.edits ? history : { ...history, edits };
}
