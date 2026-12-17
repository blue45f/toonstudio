/**
 * 3D 펜선 레이어 목록(G03 D3 · D12). 위가 먼저 보이는 목록에서 새 획 · 지우개 · 비우기가 쓸 레이어를 고르고,
 * 레이어마다 보이기 · 잠그기를 바꾼다. 고른 레이어는 이름 바꾸기 · 위아래로 옮기기 · 불투명도 · 비우기 · 지우기를
 * 함께 보여 준다. 동작마다 문서 커밋은 한 번이고, 불투명도 슬라이더는 끄는 동안 뷰포트만 미리 바꾸고 놓을 때 한 번
 * 커밋한다. 확인 단계 같은 선택 컨트롤은 CSS 로 숨기지 않고 조건부로 그린다.
 */
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { CHARACTER_SURFACE_INK_MAX_LAYERS } from "../../contracts/character-document/character-surface-ink-schema";
import { CHARACTER_RANGE_EDIT_KEYS } from "../sculpt-workspace/character-sculpt-precision";
import { CHARACTER_SURFACE_INK_LAYER_NAME_LIMIT, normalizeCharacterSurfaceInkLayerName } from "../surface-ink/character-surface-ink-layers";

import type { CharacterSurfaceInkLayerView } from "../surface-ink/character-surface-ink-layers";
import type { CharacterSurfaceInkRuntimeState } from "../surface-ink/use-character-surface-ink-runtime";
import type { KeyboardEvent } from "react";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);
const ICON_BUTTON = cn(
  "grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

/** 레이어 이름 칸. 바깥에서 이름이 바뀌면(실행 취소 등) 고치던 글자를 새 이름으로 맞춘다(칸을 다시 만들지 않아 포커스가 남는다). */
function LayerNameField({ ink, layer, disabled }: {
  readonly ink: CharacterSurfaceInkRuntimeState;
  readonly layer: CharacterSurfaceInkLayerView;
  readonly disabled: boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState(layer.name);
  const [shownName, setShownName] = useState(layer.name);
  if (shownName !== layer.name) {
    setShownName(layer.name);
    setDraft(layer.name);
  }
  const commit = () => {
    if (draft === layer.name) return;
    const renamed = ink.renameLayer(layer.layerId, draft);
    // 거절됐거나 정리한 이름이 지금 이름과 같으면(앞뒤 공백만 다름) 칸을 지금 이름으로 되돌린다.
    if (!renamed || normalizeCharacterSurfaceInkLayerName(draft) === layer.name) setDraft(layer.name);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    commit();
  };
  return (
    <label className="block text-xs font-semibold text-fg-2">
      {t("studio.character.ink.layer.name", "레이어 이름")}
      <input type="text" value={draft} maxLength={CHARACTER_SURFACE_INK_LAYER_NAME_LIMIT} disabled={disabled}
        onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commit} onKeyDown={onKeyDown}
        className={cn("mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-fg disabled:opacity-40", STUDIO_FOCUS_RING)} />
    </label>
  );
}

/**
 * 레이어 불투명도. 끄는 동안(React onChange = 네이티브 input)은 지역 값과 뷰포트 미리보기만 바꾸고, 놓을 때 한 번
 * 커밋한다. 「놓음」은 범위 입력의 네이티브 change(끌기를 놓을 때 한 번)와 포인터 떼기 · 포커스 이동이다. 키로 바꿀
 * 때는 브라우저가 한 칸마다(누르고 있으면 반복마다) change 를 보내므로, 키를 누르는 동안의 change 는 미리보기로만 두고
 * 키를 뗄 때 한 번 커밋한다(조각 도구 범위 슬라이더와 같은 규칙). 같은 값으로 두 번 불려도 두 번째는 바뀐 것이 없어
 * 커밋하지 않는다.
 */
function LayerOpacityField({ ink, layer, disabled }: {
  readonly ink: CharacterSurfaceInkRuntimeState;
  readonly layer: CharacterSurfaceInkLayerView;
  readonly disabled: boolean;
}) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  /** 값을 바꾸는 키(방향 · Page · Home · End)를 누르고 있는지. */
  const keyHeldRef = useRef(false);
  const [draft, setDraft] = useState<number | null>(null);
  const value = draft ?? layer.opacity;
  const commit = (next: number | null) => {
    if (next === null || !Number.isFinite(next)) return;
    setDraft(null);
    ink.setLayerOpacity(layer.layerId, next);
  };
  const commitRef = useRef(commit);
  useEffect(() => { commitRef.current = commit; });
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onRelease = () => { if (!keyHeldRef.current) commitRef.current(Number(input.value)); };
    input.addEventListener("change", onRelease);
    return () => input.removeEventListener("change", onRelease);
  }, []);
  return (
    <label className="block text-xs font-semibold text-fg-2">
      {t("studio.character.ink.layer.opacity", { percent: Math.round(value * 100) }, "레이어 불투명도 · {percent}%")}
      <input ref={inputRef} type="range" min="0" max="1" step="0.01" value={value} disabled={disabled}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          setDraft(next);
          ink.previewLayerOpacity(layer.layerId, next);
        }}
        onKeyDown={(event) => { if (CHARACTER_RANGE_EDIT_KEYS.has(event.key)) keyHeldRef.current = true; }}
        onKeyUp={(event) => {
          if (!keyHeldRef.current || !CHARACTER_RANGE_EDIT_KEYS.has(event.key)) return;
          keyHeldRef.current = false;
          commit(draft);
        }}
        onPointerDown={() => { keyHeldRef.current = false; }}
        onPointerUp={() => commit(draft)}
        onBlur={() => { keyHeldRef.current = false; commit(draft); }} className="h-11 w-full" />
    </label>
  );
}

/** 고른 레이어의 자세한 설정. 획이 남은 레이어 지우기는 한 번 더 눌러 확인한다. */
function ActiveLayerDetails({ ink, layer, position }: {
  readonly ink: CharacterSurfaceInkRuntimeState;
  readonly layer: CharacterSurfaceInkLayerView;
  readonly position: { readonly top: boolean; readonly bottom: boolean };
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const disabled = !ink.editable;
  const lastLayer = ink.layers.length <= 1;
  const needsConfirm = layer.strokeCount > 0 && !layer.locked && !lastLayer;
  const remove = () => {
    const removed = ink.removeLayer(layer.layerId, confirming);
    // 처음 누르면 런타임이 「한 번 더 눌러 확인」 안내를 띄우고 지우지 않는다. 같은 버튼을 다시 누르면 지운다.
    if (!removed && !confirming && needsConfirm) setConfirming(true);
  };
  return (
    <div role="group" aria-label={t("studio.character.ink.layer.details", { name: layer.name }, "{name} 레이어 설정")} className="mt-2 space-y-2 border-t border-line pt-2">
      <LayerNameField ink={ink} layer={layer} disabled={disabled} />
      <LayerOpacityField ink={ink} layer={layer} disabled={disabled} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={BUTTON} disabled={disabled || position.top} onClick={() => ink.moveLayer(layer.layerId, "up")}>
          <ChevronUp size={14} aria-hidden />{t("studio.character.ink.layer.up", "위로 옮기기")}
        </button>
        <button type="button" className={BUTTON} disabled={disabled || position.bottom} onClick={() => ink.moveLayer(layer.layerId, "down")}>
          <ChevronDown size={14} aria-hidden />{t("studio.character.ink.layer.down", "아래로 옮기기")}
        </button>
        <button type="button" className={BUTTON} disabled={disabled || layer.strokeCount === 0} onClick={ink.clear}>
          {t("studio.character.ink.layer.clear", "이 레이어 비우기")}
        </button>
        <button type="button" className={cn(BUTTON, confirming && "border-bad/60 text-bad")} disabled={disabled || lastLayer} onClick={remove}>
          <Trash2 size={14} aria-hidden />
          {confirming
            ? t("studio.character.ink.layer.removeConfirm", { count: layer.strokeCount }, "펜선 {count}획과 함께 지우기")
            : t("studio.character.ink.layer.remove", "레이어 지우기")}
        </button>
      </div>
      {confirming ? (
        <button type="button" className={cn(BUTTON, "w-full")} onClick={() => setConfirming(false)}>
          {t("studio.character.ink.layer.removeCancel", "레이어 지우기 취소")}
        </button>
      ) : null}
    </div>
  );
}

export function CharacterSurfaceInkLayerList({ ink }: { readonly ink: CharacterSurfaceInkRuntimeState }) {
  const t = useT();
  const headingId = useId();
  const disabled = !ink.editable;
  return (
    <section aria-labelledby={headingId} className="space-y-2 rounded-xl border border-line bg-panel/60 p-2.5 [word-break:keep-all]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={headingId} className="text-xs font-bold text-fg">
          {t("studio.character.ink.layer.title", { count: ink.layers.length }, "펜선 레이어 · {count}개")}
        </h4>
        <button type="button" className={BUTTON} disabled={disabled || ink.layers.length >= CHARACTER_SURFACE_INK_MAX_LAYERS} onClick={ink.addLayer}>
          <Plus size={14} aria-hidden />{t("studio.character.ink.layer.add", "레이어 추가")}
        </button>
      </div>
      <ul className="space-y-1.5">
        {ink.layers.map((layer, index) => {
          const active = layer.layerId === ink.activeLayerId;
          const states = [
            t("studio.character.ink.layer.strokes", { count: layer.strokeCount }, "{count}획"),
            layer.pendingCount > 0 ? t("studio.character.ink.layer.pending", { count: layer.pendingCount }, "표시 안 하고 보관 {count}획") : null,
            layer.visible ? null : t("studio.character.ink.layer.hidden", "숨김"),
            layer.locked ? t("studio.character.ink.layer.locked", "잠김") : null,
          ].filter((value): value is string => value !== null);
          const visibilityLabel = layer.visible
            ? t("studio.character.ink.layer.hide", { name: layer.name }, "{name} 숨기기")
            : t("studio.character.ink.layer.show", { name: layer.name }, "{name} 보이기");
          const lockLabel = layer.locked
            ? t("studio.character.ink.layer.unlock", { name: layer.name }, "{name} 잠금 풀기")
            : t("studio.character.ink.layer.lock", { name: layer.name }, "{name} 잠그기");
          return (
            <li key={layer.layerId} className={cn("rounded-xl border p-2", active ? "border-accent/60 bg-accent-soft/40" : "border-line bg-card/60")}>
              <div className="flex items-center gap-1.5">
                <button type="button" aria-pressed={active} onClick={() => ink.selectLayer(layer.layerId)}
                  aria-label={t("studio.character.ink.layer.select", { name: layer.name, states: states.join(", ") }, "{name} 레이어 · {states}")}
                  className={cn("flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center rounded-lg px-2 text-left", STUDIO_FOCUS_RING)}>
                  <span className="w-full truncate text-xs font-semibold text-fg">{layer.name}</span>
                  <span className="text-xs text-fg-3">{states.join(" · ")}</span>
                </button>
                <button type="button" className={ICON_BUTTON} disabled={disabled} title={visibilityLabel} aria-label={visibilityLabel}
                  onClick={() => ink.setLayerVisible(layer.layerId, !layer.visible)}>
                  {layer.visible ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
                </button>
                <button type="button" className={ICON_BUTTON} disabled={disabled} title={lockLabel} aria-label={lockLabel}
                  onClick={() => ink.setLayerLocked(layer.layerId, !layer.locked)}>
                  {layer.locked ? <Lock size={16} aria-hidden /> : <LockOpen size={16} aria-hidden />}
                </button>
              </div>
              {active ? (
                <ActiveLayerDetails key={layer.layerId} ink={ink} layer={layer}
                  position={{ top: index === 0, bottom: index === ink.layers.length - 1 }} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
