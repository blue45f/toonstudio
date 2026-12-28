import { createContext, useContext, useSyncExternalStore, type CSSProperties } from "react";

import { ExpressionActor } from "./character-expression-actor";
import { CHARACTER_HAIR_SHEETS } from "./character-hair-sheets";
import { useCharacterHairExample } from "./character-hair-thumbnail-source";
import { CHARACTER_PERFORMANCE_SHEETS, characterPerformanceStem, PERFORMANCE_SHEETS_REVISION } from "./character-performance-sheets";
import { CHARACTER_POSE_STAND_INS } from "./character-pose-stand-ins";

import type { CharacterHandSide, CharacterSlotEntry } from "./character-sculpt-contract";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const grid = { ...CHARACTER_PERFORMANCE_SHEETS, ...CHARACTER_HAIR_SHEETS };
type GalleryKind = keyof typeof grid;
type Status = "loading" | "ready" | "failed";
interface Sheet {
  readonly url: string;
  readonly subscribe: (notify: () => void) => () => void;
  readonly snapshot: () => Status;
}

export const PerformanceGalleryModel = createContext<string | null>(null);

export function performanceGalleryModel(model?: Pick<VrmLibraryEntry, "id" | "source">) {
  return model?.source === "sample" ? characterPerformanceStem(model.id) : null;
}

const positions = (ids: readonly string[]) => new Map(ids.map((id, index) => [id, index]));
const hair = positions(grid["hair-front"].ids);
const tiles = {
  "hair-front": hair,
  "hair-profile": hair,
  "hair-back": hair,
  pose: positions(grid.pose.ids),
  expression: positions(grid.expression.ids),
  "hand-left": positions(grid["hand-left"].ids),
  "hand-right": positions(grid["hand-right"].ids),
};
const sheets = new Map<string, Sheet>();
const disabled = () => "failed" as const;
const noSubscription = () => () => undefined;

// 포즈·표정·손이나 한 방향의 헤어를 처음 펼쳤을 때 한 번만 읽고, 카드마다 3D 렌더러를 깨우지 않는다.
function gallerySheet(stem: string, kind: GalleryKind): Sheet {
  const url = "/assets/3d/characters/thumbnails/performance/" + stem + "-" + kind + ".webp?v=" + PERFORMANCE_SHEETS_REVISION;
  const loaded = sheets.get(url);
  if (loaded) return loaded;
  const listeners = new Set<() => void>();
  let status: Status = "loading";
  let requested = false;
  function settle(result: Status) {
    status = result;
    for (const notify of listeners) notify();
  }
  const sheet: Sheet = {
    url,
    snapshot: () => status,
    subscribe(notify) {
      listeners.add(notify);
      if (!requested) {
        requested = true;
        const img = new Image();
        img.onload = () => {
          const { columns, rows } = grid[kind];
          settle(img.naturalWidth === 160 * columns && img.naturalHeight === 200 * rows ? "ready" : "failed");
        };
        img.onerror = () => settle("failed");
        img.src = url;
      }
      return () => {
        listeners.delete(notify);
        if (!listeners.size && status === "failed") sheets.delete(url);
      };
    },
  };
  sheets.set(url, sheet);
  return sheet;
}

export function useCharacterPerformanceTile(entry: CharacterSlotEntry, handSide?: CharacterHandSide, selected = false) {
  const bt = useBilingual("CharacterPerformanceGallery");
  const actor = useContext(ExpressionActor);
  const sample = useContext(PerformanceGalleryModel);
  const kind = entry.slot;
  // 편집한 얼굴은 예시 시트를 요청하지 않는다. 실제 렌더를 기다리는 동안에도 원래 헤어를 보여주지 않는다.
  const needsFace = kind === "expression" && actor && (
    !actor.original || !actor.modelId || characterPerformanceStem(actor.modelId) !== sample
    || entry.preview.kind !== "expression"
    || Object.entries(entry.preview.weights).some(([name, weight]) => weight > 0 && !actor.expressions.includes(name))
  );
  const stem = needsFace ? null : sample;
  const hairView = useCharacterHairExample(entry.preview, selected, !!stem && kind === "hair");
  // 양손에는 같은 동작을 적용한다. 한쪽 예시만 읽고 손을 바꿀 때 해당 쪽 원본을 요청한다.
  const slot = kind === "hand-pose" ? (handSide === "right" ? "hand-right" : "hand-left")
    : kind === "pose" || kind === "expression" ? kind : hairView;
  const index = slot && stem ? tiles[slot].get(entry.id) : undefined;
  const sheet = stem && slot && index !== undefined ? gallerySheet(stem, slot) : null;
  const status = useSyncExternalStore(sheet?.subscribe ?? noSubscription, sheet?.snapshot ?? disabled, disabled);
  if (!sheet || !slot || index === undefined || status !== "ready") return { pending: status === "loading", style: null, standIn: null };
  const { columns, rows } = grid[slot];
  const style: CSSProperties = {
    // 160×200 원본의 어깨 여백을 잘라 작은 단추에서도 눈썹과 입을 함께 읽도록 한다.
    ...(slot === "expression" && { transform: "scale(1.65)", transformOrigin: "50% 60%" }),
    backgroundImage: "url(" + sheet.url + ")",
    backgroundSize: 100 * columns + "% " + 100 * rows + "%",
    backgroundPosition: 100 * (index % columns) / (columns - 1) + "% " + 100 * Math.floor(index / columns) / (rows - 1) + "%",
  };
  const standIn = slot === "pose" && stem && CHARACTER_POSE_STAND_INS[stem]?.includes(entry.id) ? {
    label: bt("루미 예시", "Lumi demo"),
    target: bt("선택한 인물에 적용", "For your character"),
    detail: bt("루미가 포즈를 보여 줘요. 포즈는 선택한 인물에게 적용돼요.", "Lumi shows the pose. It applies to your selected character."),
  } : null;
  return { pending: false, style, standIn };
}
