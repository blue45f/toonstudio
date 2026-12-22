/**
 * 3D 펜선 런타임 알림 문구(G03). 문구는 알림이 생기는 순간의 언어로 푼다(`translateNow`) — 효과 · 포인터 처리기
 * 안에서 부르므로 훅을 쓰지 않는다. 키는 `studio.character.ink.notice.*` 이고 기본값은 해요체 한국어다.
 */
import { translateNow } from "@/shared/lib/i18n";

import {
  CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID,
  findCharacterSurfaceInkLayer,
  resolveCharacterSurfaceInkActiveLayer,
} from "./character-surface-ink-layers";

import type { CharacterSurfaceInkEraseResult } from "./character-surface-ink-erase";
import type {
  CharacterSurfaceInkLayerEditBlock,
  CharacterSurfaceInkLayerRemoveBlock,
  CharacterSurfaceInkStrokeAddBlock,
} from "./character-surface-ink-layers";
import type { CharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";

const P = "studio.character.ink.notice";

/** 막힌 편집의 종류. 잠금 · 숨김 알림 문구를 고른다. */
export type CharacterSurfaceInkBlockedAction = "draw" | "erase" | "clear";

/** 대칭 획을 만든 결과. `none` 은 좌우 대칭이 꺼져 있었다는 뜻이다. */
export type CharacterSurfaceInkMirrorOutcome = "none" | "mirrored" | "pending" | "on-plane" | "no-surface" | "unavailable";

const BLOCKED_TEXT: Readonly<Record<CharacterSurfaceInkBlockedAction, Readonly<Record<CharacterSurfaceInkLayerEditBlock, string>>>> = Object.freeze({
  draw: Object.freeze({
    locked: "잠긴 레이어에는 그릴 수 없어요. 레이어 잠금을 푼 뒤 그려 주세요.",
    hidden: "숨긴 레이어에는 그릴 수 없어요. 레이어를 보이게 한 뒤 그려 주세요.",
  }),
  erase: Object.freeze({
    locked: "잠긴 레이어에서는 지울 수 없어요. 레이어 잠금을 푼 뒤 지워 주세요.",
    hidden: "숨긴 레이어에서는 지울 수 없어요. 레이어를 보이게 한 뒤 지워 주세요.",
  }),
  clear: Object.freeze({
    locked: "잠긴 레이어는 비울 수 없어요. 레이어 잠금을 푼 뒤 비워 주세요.",
    hidden: "숨긴 레이어는 비울 수 없어요. 레이어를 보이게 한 뒤 비워 주세요.",
  }),
});

const STROKE_BLOCK_TEXT: Readonly<Record<Exclude<CharacterSurfaceInkStrokeAddBlock, CharacterSurfaceInkLayerEditBlock>, string>> = Object.freeze({
  missing: "고른 레이어를 찾지 못해 펜선을 저장하지 않았어요. 레이어를 다시 골라 주세요.",
  limit: "3D 펜선이 안전 한도를 넘어 이번 획은 저장하지 않았어요. 쓰지 않는 펜선을 지운 뒤 그려 주세요.",
  "duplicate-id": "같은 식별자의 펜선이 이미 있어 이번 획은 저장하지 않았어요. 다시 그려 주세요.",
});

const REMOVE_BLOCK_TEXT: Readonly<Record<CharacterSurfaceInkLayerRemoveBlock, string>> = Object.freeze({
  missing: "지울 레이어를 찾지 못했어요.",
  last: "마지막 레이어는 지울 수 없어요.",
  locked: "잠긴 레이어는 지울 수 없어요. 레이어 잠금을 푼 뒤 지워 주세요.",
  "not-empty": "펜선이 남아 있는 레이어예요. 한 번 더 눌러 지우기를 확인해 주세요.",
});

const MIRROR_TEXT: Readonly<Record<Exclude<CharacterSurfaceInkMirrorOutcome, "none" | "mirrored">, string>> = Object.freeze({
  pending: "반대쪽에서 맞는 표면을 찾지 못해 대칭 획은 표시하지 않고 보관했어요.",
  "on-plane": "몸 가운데 선 위에 그린 획이라 대칭 획을 따로 만들지 않았어요.",
  "no-surface": "대칭 획을 놓을 표면을 찾지 못해 그린 획만 저장했어요.",
  unavailable: "좌우 대칭을 준비하지 못해 그린 획만 저장했어요.",
});

export const characterSurfaceInkNotices = Object.freeze({
  sceneMissing: () => translateNow(`${P}.sceneMissing`, "3D 장면이 준비된 뒤 펜선을 사용할 수 있어요."),
  noSurface: () => translateNow(`${P}.noSurface`, "그릴 수 있는 캐릭터 표면을 찾지 못했어요."),
  drawing: () => translateNow(`${P}.drawing`, "캐릭터 표면을 따라 그리는 중이에요."),
  topologyChanged: () => translateNow(`${P}.topologyChanged`, "그리는 동안 표면 구조가 바뀌어 펜선을 취소했어요. 기존 펜선은 보존했어요."),
  cancelled: () => translateNow(`${P}.cancelled`, "3D 펜선을 취소했어요."),
  secondFinger: () => translateNow(`${P}.secondFinger`, "손가락이 하나 더 닿아 그리던 펜선은 저장하지 않았어요."),
  tooShort: () => translateNow(`${P}.tooShort`, "선을 조금 더 길게 그려 주세요."),
  idUnavailable: () => translateNow(`${P}.idUnavailable`, "3D 펜선 식별자를 만들 수 없어요. 브라우저의 보안 기능을 확인해 주세요."),
  saveFailed: () => translateNow(`${P}.saveFailed`, "3D 펜선을 저장하지 못했어요. 다시 그려 주세요."),
  previewLocked: () => translateNow(`${P}.previewLocked`, "미리보기를 적용하거나 취소한 뒤 펜선을 편집할 수 있어요."),
  notLoaded: () => translateNow(`${P}.notLoaded`, "저장된 3D 펜선을 읽은 뒤 편집할 수 있어요."),
  readFailed: () => translateNow(`${P}.readFailed`, "3D 펜선을 읽지 못했어요."),
  storeFailed: (message: string) => translateNow(`${P}.storeFailed`, { message }, "3D 펜선이 저장되지 않았어요: {message}"),
  storeFailedReason: () => translateNow(`${P}.storeFailedReason`, "SQLite 저장 실패"),
  topologyPreserved: () => translateNow(`${P}.topologyPreserved`, "표면 구조가 바뀐 펜선은 원본을 보존하고 표시를 중지했어요. 원래 모델을 복원하면 다시 표시돼요."),
  imported: () => translateNow(`${P}.imported`, "3D 펜선 문서를 불러왔어요."),
  importFailed: () => translateNow(`${P}.importFailed`, "3D 펜선 문서를 불러오지 못했어요. 다시 열어 주세요."),
  blocked: (block: CharacterSurfaceInkLayerEditBlock, action: CharacterSurfaceInkBlockedAction) =>
    translateNow(`${P}.blocked.${action}.${block}`, BLOCKED_TEXT[action][block]),
  strokeBlocked: (block: CharacterSurfaceInkStrokeAddBlock) => block === "locked" || block === "hidden"
    ? translateNow(`${P}.blocked.draw.${block}`, BLOCKED_TEXT.draw[block])
    : translateNow(`${P}.strokeBlocked.${block}`, STROKE_BLOCK_TEXT[block]),
  saved: (count: number) => translateNow(`${P}.saved`, { count }, "3D 펜선 {count}개 표면점을 저장했어요."),
  mirrored: (count: number) => translateNow(`${P}.mirrored`, { count }, "3D 펜선 {count}개 표면점을 좌우 대칭으로 저장했어요."),
  mirror: (outcome: Exclude<CharacterSurfaceInkMirrorOutcome, "none" | "mirrored">) => translateNow(`${P}.mirror.${outcome}`, MIRROR_TEXT[outcome]),
  mirrorLoading: () => translateNow(`${P}.mirrorLoading`, "좌우 대칭을 준비하는 중이에요. 잠시만 기다려 주세요."),
  eraserLoading: () => translateNow(`${P}.eraserLoading`, "지우개를 준비하는 중이에요. 잠시 뒤 다시 문질러 주세요."),
  eraserUnavailable: () => translateNow(`${P}.eraserUnavailable`, "지우개를 준비하지 못했어요. 다시 시도해 주세요."),
  eraseNoSurface: () => translateNow(`${P}.eraseNoSurface`, "지울 수 있는 캐릭터 표면을 찾지 못했어요."),
  erasing: () => translateNow(`${P}.erasing`, "문지른 펜선을 지우는 중이에요. 손을 떼면 한 번에 지워져요."),
  erasingPartial: () => translateNow(`${P}.erasingPartial`, "문지른 펜선을 지우는 중이에요. 손을 떼면 지나간 부분만 지우고 나머지는 다시 보여요."),
  eraseCancelled: () => translateNow(`${P}.eraseCancelled`, "지우기를 취소했어요."),
  eraseSecondFinger: () => translateNow(`${P}.eraseSecondFinger`, "손가락이 하나 더 닿아 지우기를 취소했어요."),
  eraseNothing: () => translateNow(`${P}.eraseNothing`, "지운 펜선이 없어요."),
  erased: (result: Pick<CharacterSurfaceInkEraseResult, "removed" | "split">) => result.split > 0
    ? translateNow(`${P}.erasedPartial`, { count: result.removed + result.split }, "펜선 {count}개에서 지나간 부분을 지웠어요.")
    : translateNow(`${P}.erased`, { count: result.removed }, "펜선 {count}개를 지웠어요."),
  eraseAborted: (reason: NonNullable<CharacterSurfaceInkEraseResult["aborted"]>) => reason === "id"
    ? translateNow(`${P}.eraseAborted.id`, "나눈 조각의 식별자를 만들 수 없어 지우지 않았어요. 브라우저의 보안 기능을 확인해 주세요.")
    : translateNow(`${P}.eraseAborted.limit`, "나눈 조각이 안전 한도를 넘어 지우지 않았어요. 획 통째로 지우기를 써 주세요."),
  layerCleared: (name: string) => translateNow(`${P}.layerCleared`, { name }, "'{name}' 레이어의 펜선을 모두 지웠어요."),
  layerEmpty: () => translateNow(`${P}.layerEmpty`, "이 레이어에는 지울 펜선이 없어요."),
  layerAdded: (name: string) => translateNow(`${P}.layerAdded`, { name }, "'{name}' 레이어를 만들었어요. 새 펜선은 이 레이어에 그려져요."),
  layerLimit: (limit: number) => translateNow(`${P}.layerLimit`, { limit }, "레이어는 {limit}개까지 만들 수 있어요."),
  layerIdUnavailable: () => translateNow(`${P}.layerIdUnavailable`, "레이어 식별자를 만들 수 없어요. 브라우저의 보안 기능을 확인해 주세요."),
  layerNameInvalid: () => translateNow(`${P}.layerNameInvalid`, "레이어 이름을 한 글자 이상 적어 주세요."),
  layerRemoved: (name: string) => translateNow(`${P}.layerRemoved`, { name }, "'{name}' 레이어를 지웠어요."),
  layerRemoveBlocked: (block: CharacterSurfaceInkLayerRemoveBlock) => translateNow(`${P}.layerRemoveBlocked.${block}`, REMOVE_BLOCK_TEXT[block]),
  layerSelected: (name: string) => translateNow(`${P}.layerSelected`, { name }, "'{name}' 레이어에 그려요."),
  /**
   * 프리셋 펜선(G12)을 하나도 더하지 못해 프리셋 적용을 멈췄을 때. 병합과 같은 규칙(그리기의 활성 레이어, 없으면 기본
   * 레이어, 문서에 없으면 맨 위 레이어)으로 넣으려던 레이어 이름과 병합이 돌려준 까닭(잠금 · 숨김 · 안전 한도 ·
   * 겹친 식별자)을 알린다.
   */
  presetInkBlocked: (document: CharacterSurfaceInkDocument, layerId: string | undefined, block: CharacterSurfaceInkStrokeAddBlock) => {
    const target = resolveCharacterSurfaceInkActiveLayer(document, layerId ?? CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID);
    const name = findCharacterSurfaceInkLayer(document, target)?.name ?? "";
    if (block === "locked") {
      return translateNow(`${P}.presetInkBlocked.locked`, { name }, "프리셋 펜선을 넣을 '{name}' 레이어가 잠겨 있어 프리셋을 적용하지 않았어요. 레이어 잠금을 푼 뒤 다시 적용해 주세요.");
    }
    if (block === "hidden") {
      return translateNow(`${P}.presetInkBlocked.hidden`, { name }, "프리셋 펜선을 넣을 '{name}' 레이어가 숨겨져 있어 프리셋을 적용하지 않았어요. 레이어를 보이게 한 뒤 다시 적용해 주세요.");
    }
    return translateNow(`${P}.presetInkBlocked.limit`, "펜선 수 한도를 넘거나 같은 식별자가 있어 프리셋 펜선을 더할 수 없어요. 프리셋을 적용하지 않았어요.");
  },
});
