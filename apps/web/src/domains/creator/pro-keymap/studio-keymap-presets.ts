/**
 * 웹툰 현업 작가용 단축키 스킨 프리셋 · 충돌 검증기 · 변경 diff 계산기.
 *
 * - `ToonStudio 기본` / `클립스튜디오(CSP) 호환` / `포토샵(PS) 호환` 3종 스킨 정의
 * - 기존 `STUDIO_SHORTCUT_ACTIONS` 및 `resolveStudioShortcutConflictDetails` 재사용
 * - 브라우저 예약 단축키(`Mod+T`, `Mod+W`, `Mod+N`, `Mod+R`, `F5`) 충돌 경고 제공
 * - 웹 Storage 직접 접근 0건 · `any` 0건 · 순수 결정적 함수
 */

import {
  STUDIO_SHORTCUT_ACTIONS,
  defaultStudioShortcuts,
  formatStudioShortcutChord,
  normalizeStudioShortcutChordKey,
  type StudioShortcutActionId,
} from "../studio-app-settings";
import {
  autoResolveStudioShortcutConflicts,
  resolveStudioShortcutConflictDetails,
  type StudioShortcutConflictGroup,
} from "../shortcuts/studio-shortcut-conflict-guide";

export const KEYMAP_SKIN_IDS = [
  "studio-default",
  "comic-paint-compat",
  "raster-photo-compat",
] as const;

export type KeymapSkinId = (typeof KEYMAP_SKIN_IDS)[number];

export const STUDIO_SHORTCUT_PRESET_CHANGE_EVENT =
  "toonspectrum:studio-shortcut-preset-change" as const;

export interface KeymapHighlightChip {
  readonly actionId: StudioShortcutActionId;
  readonly actionLabelKo: string;
  readonly keys: string;
  readonly formattedKeys: string;
  readonly noteKo: string;
}

export interface StudioKeymapSkinPreset {
  readonly id: KeymapSkinId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeText: string;
  readonly audienceKo: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly workflowNoteKo: string;
  readonly overrides: Readonly<Partial<Record<StudioShortcutActionId, string>>>;
  readonly highlights: readonly KeymapHighlightChip[];
}

export interface KeymapBrowserReservedWarning {
  readonly actionId: StudioShortcutActionId;
  readonly actionLabelKo: string;
  readonly chordKey: string;
  readonly formattedChord: string;
  readonly reasonKo: string;
}

export interface KeymapValidationReport {
  readonly conflictGroups: readonly StudioShortcutConflictGroup[];
  readonly conflictCount: number;
  readonly browserReservedWarnings: readonly KeymapBrowserReservedWarning[];
  readonly isClean: boolean;
  readonly autoResolvedShortcuts: Readonly<Record<StudioShortcutActionId, string>>;
}

export interface KeymapDiffEntry {
  readonly actionId: StudioShortcutActionId;
  readonly actionLabelKo: string;
  readonly previousKeys: string;
  readonly nextKeys: string;
  readonly formattedPrevious: string;
  readonly formattedNext: string;
}

export interface KeymapApplyResult {
  readonly skin: StudioKeymapSkinPreset;
  readonly shortcuts: Readonly<Record<StudioShortcutActionId, string>>;
  readonly diffEntries: readonly KeymapDiffEntry[];
  readonly validation: KeymapValidationReport;
}

const ACTION_LABEL_BY_ID: ReadonlyMap<StudioShortcutActionId, string> = new Map(
  STUDIO_SHORTCUT_ACTIONS.map((item) => [item.id, item.label] as const),
);

const BROWSER_RESERVED_CHORDS: ReadonlyMap<string, string> = new Map([
  ["Mod+W", "브라우저 탭 닫기 단축키와 겹쳐 원고 창이 닫힐 수 있어요."],
  ["Mod+T", "브라우저 새 탭 열기와 겹쳐 캔버스 대신 새 탭이 열릴 수 있어요."],
  ["Mod+N", "브라우저 새 창 열기와 겹칠 수 있어요."],
  ["Mod+R", "브라우저 새로고침과 겹칠 수 있어요."],
  ["F5", "브라우저 새로고침과 겹칠 수 있어요."],
]);

function makeChip(
  actionId: StudioShortcutActionId,
  keys: string,
  noteKo: string,
): KeymapHighlightChip {
  return Object.freeze({
    actionId,
    actionLabelKo: ACTION_LABEL_BY_ID.get(actionId) ?? actionId,
    keys,
    formattedKeys: formatStudioShortcutChord(keys),
    noteKo,
  });
}

export const STUDIO_KEYMAP_SKIN_PRESETS: readonly StudioKeymapSkinPreset[] = Object.freeze([
  Object.freeze({
    id: "studio-default",
    labelKo: "ToonStudio 기본",
    labelEn: "ToonStudio Default",
    badgeText: "기본",
    audienceKo: "웹툰 입문 · 브라우저 표준 작업자",
    summaryKo: "B 펜 · P 픽셀 · E 지우개 · H 좌우 반전 · Mod+Shift+Z 다시실행으로 웹 브라우저와 충돌 없이 시작해요.",
    summaryEn: "Browser-safe layout with B pen, P pixel, E eraser, H flip, and Mod+Shift+Z redo.",
    workflowNoteKo: "Shift+T 자유 변형, Shift+C 투명색 전환으로 새 탭/잘라내기 충돌을 미리 피해 뒀어요.",
    overrides: Object.freeze({}),
    highlights: Object.freeze([
      makeChip("tool-pen", "B", "기본 펜/브러시"),
      makeChip("tool-crop", "C", "컷/원고 자르기"),
      makeChip("flip-canvas", "H", "좌우 반전 검토"),
      makeChip("redo", "Mod+Shift+Z", "다시실행"),
    ]),
  }),
  Object.freeze({
    id: "comic-paint-compat",
    labelKo: "클립스튜디오(CSP) 호환",
    labelEn: "Clip Studio Paint (CSP) Compatible",
    badgeText: "CSP",
    audienceKo: "콘티·선화·채색 웹툰 현업 작가",
    summaryKo: "P 펜 · B 브러시 · C 투명색 지우기 · J 색 혼합 · Mod+Y 다시실행으로 익숙한 손놀림을 그대로 이어가요.",
    summaryEn: "Familiar P pen, B brush, C transparent ink, J blend, and Mod+Y redo.",
    workflowNoteKo: "C를 투명색으로 두고 자르기는 Shift+C로, 유동화는 Shift+J로 자동 분리해 키 겹침 0건이에요.",
    overrides: Object.freeze({
      "tool-pen": "P",
      "tool-pixel": "B",
      "tool-eraser": "E",
      "tool-blend": "J",
      "tool-liquify": "Shift+J",
      "toggle-transparent-color": "C",
      "tool-crop": "Shift+C",
      "flip-canvas": "H",
      redo: "Mod+Y",
    }),
    highlights: Object.freeze([
      makeChip("tool-pen", "P", "선화 펜(P)"),
      makeChip("toggle-transparent-color", "C", "투명색으로 지우기(C)"),
      makeChip("tool-pixel", "B", "브러시·연필(B)"),
      makeChip("tool-blend", "J", "경계 혼합(J)"),
      makeChip("redo", "Mod+Y", "다시실행(⌘Y / Ctrl+Y)"),
    ]),
  }),
  Object.freeze({
    id: "raster-photo-compat",
    labelKo: "포토샵(PS) 호환",
    labelEn: "Photoshop (PS) Compatible",
    badgeText: "PS",
    audienceKo: "후보정·채색·식자·편집 담당자",
    summaryKo: "B 브러시 · Shift+B 연필 · G 채우기 · M/L 선택 · Mod+E/J/G 레이어 편집 흐름을 그대로 써요.",
    summaryEn: "Classic B brush, Shift+B pencil, G fill, M/L selection, and Mod+E/J/G layer chords.",
    workflowNoteKo: "브라우저 새 탭(Mod+T)을 피하려 자유 변형만 Shift+T로 두고, 좌우 반전은 Shift+H에 맞췄어요.",
    overrides: Object.freeze({
      "tool-pen": "B",
      "tool-pixel": "Shift+B",
      "tool-eraser": "E",
      "tool-select": "V",
      "tool-marquee": "M",
      "tool-lasso": "L",
      "tool-fill": "G",
      "tool-crop": "C",
      "tool-blend": "N",
      "tool-liquify": "J",
      "tool-transform": "Shift+T",
      redo: "Mod+Shift+Z",
      "flip-canvas": "Shift+H",
      "flip-selection-h": "Alt+Shift+H",
      "quick-hud": "Shift+Space",
    }),
    highlights: Object.freeze([
      makeChip("tool-pen", "B", "브러시(B)"),
      makeChip("tool-pixel", "Shift+B", "픽셀 연필(Shift+B)"),
      makeChip("tool-fill", "G", "채우기(G)"),
      makeChip("flip-canvas", "Shift+H", "화면 좌우 반전"),
      makeChip("tool-transform", "Shift+T", "변형(브라우저 안전키)"),
    ]),
  }),
]);

export function getKeymapSkinPreset(skinId: KeymapSkinId): StudioKeymapSkinPreset {
  const found = STUDIO_KEYMAP_SKIN_PRESETS.find((item) => item.id === skinId);
  if (!found) {
    throw new RangeError(`등록되지 않은 단축키 스킨이에요: ${skinId}`);
  }
  return found;
}

/**
 * 선택한 스킨의 전체 단축키 맵(43개 공식 액션)을 생성한다.
 * 스킨 전환 시 이전 스킨의 잔여 키가 남지 않도록 `defaultStudioShortcuts()` 위에서 재구성한 뒤
 * 필요 시 자동 충돌 정리를 거친다.
 */
export function buildKeymapSkinShortcuts(
  skinId: KeymapSkinId,
  customOverrides?: Partial<Record<StudioShortcutActionId, string>>,
): Record<StudioShortcutActionId, string> {
  const skin = getKeymapSkinPreset(skinId);
  const next: Record<StudioShortcutActionId, string> = {
    ...defaultStudioShortcuts(),
  };

  for (const action of STUDIO_SHORTCUT_ACTIONS) {
    const skinBinding = skin.overrides[action.id];
    if (typeof skinBinding === "string") {
      next[action.id] = skinBinding;
    }
    const extraBinding = customOverrides?.[action.id];
    if (typeof extraBinding === "string") {
      next[action.id] = extraBinding;
    }
  }

  return autoResolveStudioShortcutConflicts(next);
}

/**
 * 단축키 맵의 내부 중복 충돌 및 브라우저 예약 키 충돌을 검사한다.
 */
export function validateKeymapShortcuts(
  shortcuts: Partial<Record<StudioShortcutActionId, string>> | Record<string, string>,
): KeymapValidationReport {
  const fullMap: Record<StudioShortcutActionId, string> = {
    ...defaultStudioShortcuts(),
  };
  for (const action of STUDIO_SHORTCUT_ACTIONS) {
    const raw = shortcuts[action.id];
    if (typeof raw === "string") {
      fullMap[action.id] = raw;
    }
  }

  const conflictGroups = resolveStudioShortcutConflictDetails(fullMap);
  const browserReservedWarnings: KeymapBrowserReservedWarning[] = [];

  for (const action of STUDIO_SHORTCUT_ACTIONS) {
    const raw = fullMap[action.id];
    if (!raw.trim()) continue;
    const canonical = normalizeStudioShortcutChordKey(raw);
    if (!canonical) continue;
    const reason = BROWSER_RESERVED_CHORDS.get(canonical);
    if (reason) {
      browserReservedWarnings.push({
        actionId: action.id,
        actionLabelKo: action.label,
        chordKey: canonical,
        formattedChord: formatStudioShortcutChord(raw),
        reasonKo: reason,
      });
    }
  }

  const autoResolvedShortcuts = autoResolveStudioShortcutConflicts(fullMap);

  return {
    conflictGroups,
    conflictCount: conflictGroups.length,
    browserReservedWarnings,
    isClean: conflictGroups.length === 0 && browserReservedWarnings.length === 0,
    autoResolvedShortcuts,
  };
}

export function diffKeymapShortcuts(
  before: Partial<Record<StudioShortcutActionId, string>> | Record<string, string>,
  after: Partial<Record<StudioShortcutActionId, string>> | Record<string, string>,
): readonly KeymapDiffEntry[] {
  const diffs: KeymapDiffEntry[] = [];
  for (const action of STUDIO_SHORTCUT_ACTIONS) {
    const prevRaw = String(before[action.id] ?? "").trim();
    const nextRaw = String(after[action.id] ?? "").trim();
    const prevNorm = prevRaw ? (normalizeStudioShortcutChordKey(prevRaw) ?? prevRaw) : "";
    const nextNorm = nextRaw ? (normalizeStudioShortcutChordKey(nextRaw) ?? nextRaw) : "";
    if (prevNorm === nextNorm) continue;
    diffs.push({
      actionId: action.id,
      actionLabelKo: action.label,
      previousKeys: prevRaw,
      nextKeys: nextRaw,
      formattedPrevious: prevRaw ? formatStudioShortcutChord(prevRaw) : "미지정",
      formattedNext: nextRaw ? formatStudioShortcutChord(nextRaw) : "미지정",
    });
  }
  return diffs;
}

export function applyKeymapSkinToShortcuts(
  skinId: KeymapSkinId,
  currentShortcuts: Partial<Record<StudioShortcutActionId, string>> = defaultStudioShortcuts(),
): KeymapApplyResult {
  const skin = getKeymapSkinPreset(skinId);
  const shortcuts = buildKeymapSkinShortcuts(skinId);
  const diffEntries = diffKeymapShortcuts(currentShortcuts, shortcuts);
  const validation = validateKeymapShortcuts(shortcuts);
  return {
    skin,
    shortcuts,
    diffEntries,
    validation,
  };
}

export function detectBestMatchingKeymapSkin(
  shortcuts: Partial<Record<StudioShortcutActionId, string>>,
): KeymapSkinId {
  let bestId: KeymapSkinId = "studio-default";
  let bestScore = -1;

  for (const skin of STUDIO_KEYMAP_SKIN_PRESETS) {
    const expected = buildKeymapSkinShortcuts(skin.id);
    let score = 0;
    for (const action of STUDIO_SHORTCUT_ACTIONS) {
      const actual = normalizeStudioShortcutChordKey(String(shortcuts[action.id] ?? ""));
      const target = normalizeStudioShortcutChordKey(expected[action.id]);
      if (actual && target && actual === target) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = skin.id;
    }
  }

  return bestId;
}

/**
 * 웹 Storage를 건드리지 않고 현재 스튜디오 세션에만 단축키 스킨 변경 이벤트를 브로드캐스트한다.
 */
export function dispatchKeymapPresetChangeEvent(
  skinId: KeymapSkinId,
  shortcuts: Readonly<Record<StudioShortcutActionId, string>>,
): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent(STUDIO_SHORTCUT_PRESET_CHANGE_EVENT, {
      detail: {
        presetId: skinId === "comic-paint-compat"
          ? "clip-studio"
          : skinId === "raster-photo-compat"
            ? "photoshop"
            : "toonstudio-default",
        skinId,
        shortcuts,
      },
    }),
  );
}
