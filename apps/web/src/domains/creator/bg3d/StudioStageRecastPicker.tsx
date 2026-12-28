import { ChevronDown, Search, X } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useStageToolAnchor } from "./useStageToolAnchor";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { applyStageFaceWeights, type StageFaceHost } from "./studio-stage-character-controls";
import { STAGE_FACE_BROW_KEYS } from "./studio-stage-face-binding";
import { stageFaceMeasurements } from "./studio-stage-face-measurements";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { readStageHeroExpression } from "./studio-stage-recast-expression";
import { selectedStageDrawing, stageRecastActor, stageRecastPartner, type StageRecastRequest } from "./studio-stage-recast-target";
import { WEBTOON_STAGE_CAST, webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface Props {
  readonly h?: StageFaceHost;
  readonly onExpressionChange?: () => void;
  readonly currentHash: string;
  readonly instanceId: string;
  readonly disabled: boolean;
  readonly profile?: ReturnType<typeof chooseStageAssetProfile>;
  readonly onSpawn: (actors: readonly StageSpawnSpec[]) => void;
}

// 새 모델을 화면에 붙이는 동안 두 편집기 모두 선택기를 잠시 내린다. 패널별로 선택 의도만 남긴다.
const keyboardSelection = new WeakMap<HTMLElement, {
  instanceId: string;
  from: string;
  to: WebtoonStageActor;
}>();

function focusScope(button: HTMLButtonElement) {
  return button.closest("aside") ?? button.closest('[data-studio-shortcut-boundary="true"]')?.parentElement;
}

function words(value: string) {
  return value.normalize("NFKD").replace(/\p{M}+/gu, "").normalize("NFC").toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function Portrait({ src, name, small }: { src?: string; name: string; small?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span aria-hidden className={cn("relative grid shrink-0 place-items-center overflow-hidden bg-raised font-bold text-fg-2",
      small ? "size-8 rounded-full" : "aspect-square w-full max-w-[3.25rem] rounded-lg")}>
      {src && src !== failed ? (
        <img src={src} alt="" width={52} height={52} loading={small ? "eager" : "lazy"} decoding="async" draggable={false}
          className="absolute inset-x-0 top-0 h-[134%] w-full object-cover" onError={() => setFailed(src)} />
      ) : Array.from(name)[0]}
    </span>
  );
}

export function StudioStageRecastPicker(props: Props) {
  "use no memo";
  if (!props.instanceId.trim()) return null;
  const current = stageWebtoonActorForHash(props.currentHash);
  const actor = stageRecastActor(props.currentHash);
  const drawing = actor ? null : selectedStageDrawing(props.h, props.instanceId, props.currentHash);
  if (!actor && !drawing) return null;
  // 같은 배역의 복제본으로 이동해도 이전 검색이나 열린 교체 목록을 이어받지 않는다.
  return <RecastChoices key={props.instanceId + ":" + props.currentHash} {...props} current={current} drawing={drawing} />;
}

function RecastChoices({ current, drawing, currentHash, h, onExpressionChange, instanceId, disabled, profile = chooseStageAssetProfile({}), onSpawn }:
  Props & { readonly current?: WebtoonStageActor; readonly drawing: ReturnType<typeof selectedStageDrawing> }) {
  const bt = useBilingual("StudioStageRecastPicker");
  const controls = useId();
  const summary = useId();
  const hint = useId();
  const poseHint = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const focusSearch = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const anchor = useStageToolAnchor("cast", expanded);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const title = drawing ? bt("배역 입히기", "Cast a character") : bt("배역 바꾸기", "Change character");
  const action = drawing ? bt("배역 입히기", "Cast") : bt("배역 교체", "Replace with");
  const actor = current ? webtoonStageModel(current, profile) : stageRecastActor(currentHash);
  const name = actor ? bt(actor.labelKo, actor.labelEn) : h?.selectedCustomModel?.name?.trim() || bt("데생 인형", "Drawing figure");
  const drawingFace = drawing ? drawing.expression ?? "calm" : null;
  // 반입 파일은 현재 기기 설정으로 정하되, 다른 기기에서 저장한 같은 인물도 후보에서 뺀다.
  const roster = useMemo(() => expanded ? WEBTOON_STAGE_CAST.flatMap(id => {
    if (id === current) return [];
    const entry = webtoonStageModel(id, profile);
    if (!canSelectStudioStageCatalogEntry(entry)) return [];
    const label = bt(entry.labelKo, entry.labelEn);
    const outfit = bt(entry.summaryKo, entry.summaryEn);
    const height = !drawingFace && entry.defaultHeightMeters ? Math.round(entry.defaultHeightMeters * 100) + " cm" : "";
    const detail = drawingFace === "angry" && !stageFaceMeasurements("sha256:" + entry.sha256)?.hasBrows
      ? bt("기본 표정", "Neutral face") : height;
    const text = [label, outfit, detail, entry.labelKo, entry.labelEn, entry.summaryKo, entry.summaryEn]
      .map(field => words(field).join("")).join(" ");
    return [{ id, entry, label, outfit, detail, text }];
  }) : [], [bt, current, drawingFace, expanded, profile]);
  const [resetFailed, setResetFailed] = useState(false);
  // 잠시 숨긴 눈썹 값도 원고에 남는다. 모델을 받기 전에 실제 배역별 변위 지원 범위를 확인한다.
  const selected = h?.selectedCustomModel;
  const highFive = expanded && actor && selected?.id === instanceId && selected.pose
    && highFiveShoulder(h?.selectedModelJoints ?? [], selected.pose.joints);
  const highFivePartner = highFive && h ? stageRecastPartner(h, instanceId) : undefined;
  const canChoose = expanded && (!highFive || !!highFivePartner);
  const morph = selected?.id === instanceId ? selected.morph : undefined;
  const cache = h?.selectedModelCacheEntry;
  const file = canChoose && selected?.modelId && h?.attachmentByStorageModelIdRef?.current.get(selected.modelId);
  const verified = actor && cache && file && !cache.root.parent && cache.record.id === selected?.modelId
    && cache.record.contentHash === currentHash && file.hash === currentHash
    && cache.record.byteSize === actor.byteLength && file.byteSize === actor.byteLength;
  const heroFace = canChoose && actor?.kind === "vrm-character" && morph
    ? readStageHeroExpression(morph, verified ? h?.selectedModelMorphTargets ?? [] : []) : null;
  const issue = heroFace?.kind === "blocked" ? heroFace.reason : null;
  const usesBrows = heroFace ? heroFace.kind !== "blocked" && heroFace.needsBrows
    : canChoose && current && morph?.targets.some(({ targetKey }) => STAGE_FACE_BROW_KEYS.has(targetKey));
  const terms = words(query);
  const matches = roster.filter(item => terms.every(term => item.text.includes(term)));
  const blocked = usesBrows ? matches.filter(item => !stageFaceMeasurements("sha256:" + item.entry.sha256)?.hasBrows) : [];
  const results = blocked.length ? matches.filter(item => !blocked.includes(item)) : matches;
  const names = blocked.map(item => item.label).join(" · ");
  const active = Math.min(cursor, results.length - 1);
  const onlyBrows = !heroFace || heroFace.kind === "features";
  const resetKeys = heroFace ? heroFace.resetKeys : STAGE_FACE_BROW_KEYS;

  // 키보드로 열면 곧바로 검색한다. 터치로 열 때는 가상 키보드 대신 첫 줄을 보여 준다.
  useLayoutEffect(() => {
    if (!expanded) return;
    if (focusSearch.current) search.current?.focus();
    else grid.current?.firstElementChild?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    focusSearch.current = false;
  }, [expanded, issue]);

  useLayoutEffect(() => {
    const button = toggle.current;
    const panel = button && focusScope(button);
    if (!panel || !button) return;
    const pending = keyboardSelection.get(panel);
    if (!pending) return;
    const sameActor = pending.instanceId === instanceId && (pending.from === currentHash || pending.to === current);
    if (sameActor && disabled) return;
    keyboardSelection.delete(panel);
    // 기다리는 동안 사용자가 다른 곳으로 옮긴 포커스는 그대로 둔다.
    const doc = button.ownerDocument;
    if (!sameActor || doc.activeElement !== doc.body) return;
    const retry = pending.from === currentHash && grid.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]');
    (retry || button).focus();
  }, [current, currentHash, disabled, instanceId]);

  function filter(value: string) {
    setQuery(value);
    setResetFailed(false);
    setCursor(0);
    if (grid.current) grid.current.scrollTop = 0;
  }

  function resetExpression() {
    const ids = h?.selectedIdsRef?.current ?? h?.selectedIds;
    const update = h?.updateCustomModelMorph;
    const models = h?.physicsRuntimeSourceRef?.current?.customModels;
    const live = models?.find(model => model.id === instanceId);
    if (!h || !update || !resetKeys || disabled || !morph || !selected?.modelId
      || selected.modelId !== h.selectedCustomModel?.modelId
      || (models && (!live || live.modelId !== selected.modelId || !("morph" in live) || !jsonStructuresEqual(live.morph, morph)))
      || (heroFace && file !== h.attachmentByStorageModelIdRef?.current.get(selected.modelId))
      || (ids && (ids.size !== 1 || !ids.has(instanceId)))) { setResetFailed(true); return; }
    // 안내 뒤에 다른 표정으로 바뀌었다면 새 편집까지 지우지 않는다.
    const guarded: StageFaceHost = {
      ...h, updateCustomModelMorph: (id, patch, mode) => update(id,
        value => jsonStructuresEqual(value, morph) ? patch(value) : value, mode),
    };
    if (!applyStageFaceWeights(guarded, instanceId, resetKeys, [])) { setResetFailed(true); return; }
    filter(query);
    if (issue) focusSearch.current = true;
    else search.current?.focus();
    onExpressionChange?.();
  }

  function explanation() {
    if (resetFailed) return onlyBrows
      ? bt("눈썹을 바꾸지 못했어요. 선택과 잠금을 확인해 주세요.", "Could not reset the brows. Check the selection and lock.")
      : bt("표정을 바꾸지 못했어요. 선택과 잠금을 확인해 주세요.", "Could not reset the face. Check the selection and lock.");
    if (issue === "unverified") return bt("이 인물의 표정 정보를 확인할 수 없어요. 인물을 다시 선택해 주세요.",
      "Couldn’t verify this character’s expression. Select the character again.");
    if (issue === "detail") return bt("개별 모프를 옮길 수 없어요. 정밀 편집에서 ‘표정·모프 레이어’를 확인해 주세요.",
      "Individual morph edits can’t be transferred. Review the morph layer in the detailed editor.");
    if (issue === "surprised") return bt("새 배역에는 놀란 표정이 없어요. 다른 표정을 선택해 주세요.",
      "The new characters don’t support surprise. Choose another expression.");
    if (issue === "manual") return bt("눈 감기나 입 벌리기, 부위별로 다르게 조절한 값은 그대로 옮길 수 없어요. 다른 표정을 선택해 주세요.",
      "Closed eyes, an open mouth or individual mesh edits can’t be transferred. Choose another expression.");
    if (heroFace?.kind === "preset") return bt(names + " 배역은 ‘분노·단호’ 표정을 지원하지 않아요. 다른 표정을 선택해 주세요.",
      "Choose a different expression to switch to " + names + ". Anger is unavailable.");
    return bt(names + " 배역은 눈썹을 초기화한 뒤 선택할 수 있어요. 입 모양은 유지돼요.",
      "Reset the brows to choose " + names + ". The mouth shape stays the same.");
  }

  return (
    <div className="min-w-0 rounded-xl border border-line bg-panel text-xs text-fg [word-break:keep-all] [overflow-wrap:anywhere]"
      {...anchor}
      onKeyDownCapture={event => {
        if (!expanded || event.key !== "Escape") return;
        event.stopPropagation();
        if (disabled || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        event.preventDefault();
        if (query) { filter(""); search.current?.focus(); }
        else { setExpanded(false); toggle.current?.focus(); }
      }}>
      <button ref={toggle} data-stage-disclosure type="button" aria-label={title} aria-describedby={summary} disabled={disabled}
        aria-expanded={expanded} aria-controls={controls}
        className={cn("flex min-h-11 w-full touch-manipulation items-center gap-2 rounded-xl px-2 py-1 text-left font-semibold hover:bg-raised disabled:opacity-50",
          STUDIO_FOCUS_RING)}
        onClick={event => {
          focusSearch.current = event.detail === 0 && event.currentTarget === event.currentTarget.ownerDocument.activeElement;
          filter("");
          setExpanded(open => !open);
        }}>
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1">
          <span>{title}</span>
          <span id={summary} className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-fg-2">
            <Portrait src={actor?.thumbnailUrl} name={name} small />
            <span className="min-w-0">{bt("현재", "Current")} · {name}</span>
          </span>
        </span>
        <ChevronDown size={16} aria-hidden className={cn("shrink-0", expanded && "rotate-180")} />
      </button>
      <div id={controls} hidden={!expanded} className="space-y-1.5 border-t border-line p-1.5">
        {highFive && <p id={poseHint} role="status" className="px-1 leading-relaxed text-fg">
          {highFivePartner ? bt(
            "하이파이브에 맞춰 두 사람의 팔과 손, 시선, 간격을 다시 조절해요. 맞댄 손이나 자세를 직접 수정했다면 교체하지 않아요.",
            "Both characters’ arms, hands, gaze and spacing will adjust for the high five. Changes to the touching hands or pose will block the swap.",
          ) : bt(
            "하이파이브를 유지하려면 맞댄 두 배역만 보이게 하세요. 두 사람의 잠금과 손 소품도 확인하세요. 자세를 바꿔도 된다면 ‘서기’를 누르고 ‘손 모양’에서 맞댄 손을 골라 ‘손가락 초기화’를 누르세요.",
            "Keep only the high-five pair visible, unlock both characters and detach any held props. To leave the high five, choose Stand, then select the touching hand in Hand poses and choose Reset fingers.",
          )}
        </p>}
        {canChoose && !issue && <>
          {drawing && <p id={poseHint} className="px-1 leading-relaxed text-fg-2">
            {bt("인형의 키와 포즈에 맞춰요.", "Matches the figure’s height and pose.")}
            {drawing.expression === "surprise" && bt(" 놀란 표정은 기본 표정으로 바뀌어요.", " Surprise will use a neutral expression.")}
            {drawing.expression === "angry" && bt(" ‘기본 표정’으로 표시된 배역은 화난 표정을 지원하지 않아요.",
              " Characters marked “Neutral face” don’t support an angry expression.")}
          </p>}
          <div className={cn("grid min-w-0 gap-1.5", results.length > 0 && "max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center")}>
            <div className="relative min-w-0">
              <Search size={16} aria-hidden className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-fg-2" />
              <span id={hint} className="sr-only">{bt(
                "아래쪽 화살표를 누르면 첫 후보로, 위쪽 화살표를 누르면 마지막 후보로 이동합니다. 원하는 후보에서 Enter를 누르면 배역이 바뀝니다.",
                "Press Down Arrow for the first result or Up Arrow for the last. Press Enter on a result to change the character.",
              )}</span>
              <input ref={search} type="search" value={query} disabled={disabled} maxLength={64} autoComplete="off"
                aria-describedby={drawing || highFive ? poseHint + " " + hint : hint}
                enterKeyHint="search" spellCheck={false} aria-label={bt("새 배역 검색", "Search replacement characters")}
                placeholder={drawing ? bt("이름·옷차림", "Name or outfit") : bt("이름·옷차림·키", "Name, outfit or cm")}
                className={cn("min-h-11 w-full min-w-0 rounded-lg border border-line bg-field pl-8 pr-11 text-base text-fg [&::-webkit-search-cancel-button]:appearance-none",
                  STUDIO_FOCUS_RING)}
                onChange={event => filter(event.currentTarget.value)}
                onKeyDown={event => {
                  if (disabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
                    || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
                    || !["Enter", "ArrowDown", "ArrowUp"].includes(event.key)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  grid.current?.querySelector<HTMLButtonElement>(event.key === "ArrowUp" ? "button:last-child" : "button:first-child")?.focus();
                }} />
              {query && <button type="button" disabled={disabled} aria-label={bt("검색어 지우기", "Clear search")}
                className={cn("absolute inset-y-0 right-0 grid size-11 place-items-center rounded-lg text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}
                onClick={() => { filter(""); search.current?.focus(); }}><X size={16} aria-hidden /></button>}
            </div>
            <div role="status" aria-atomic="true" className="flex min-w-0 items-center justify-between gap-2 px-1 leading-relaxed text-fg-2">
              {results.length ? <>
                <span className="max-sm:sr-only">{drawing ? bt("인형에 입힐 배역을 고르세요.", "Choose a character for the figure.")
                  : bt("사진을 눌러 이 자리의 배역을 바꾸세요.", "Pick a new character for this spot.")}</span>
                <span className="shrink-0 font-semibold tabular-nums">{bt(results.length + "명", results.length + " found")}</span>
                {results.length === 1 && <span className="sr-only">{results[0].label}</span>}
              </> : blocked.length ? bt("현재 눈썹 모양을 유지할 수 있는 배역이 없어요.",
                "No matches support the current brow shape.") : drawing
                ? bt("이름이나 옷차림을 바꿔 검색해 보세요.", "No matches. Try a different name or outfit.")
                : bt("다른 배역을 찾지 못했어요. 이름이나 옷차림, 키를 바꿔 검색해 보세요.",
                  "No other characters match. Try a different name, outfit or height.")}
            </div>
          </div>
        </>}
        {canChoose && (issue || blocked.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-2 rounded-lg bg-raised px-2 py-1 leading-relaxed">
            <span className="min-w-0 flex-1 basis-36" role="status">{explanation()}</span>
            {h?.updateCustomModelMorph && resetKeys && resetKeys.size > 0 && (
              <button type="button" disabled={disabled || selected?.locked}
                className={cn("min-h-11 touch-manipulation rounded-lg border border-line bg-card px-2 font-semibold disabled:opacity-50", STUDIO_FOCUS_RING)}
                onClick={resetExpression}>
                {onlyBrows ? bt("눈썹만 초기화", "Reset brows only") : bt("평온·기본으로 변경", "Set a neutral expression")}
              </button>
            )}
          </div>
        )}
        {canChoose && !issue && results.length > 0 && (
          <div ref={grid} role="toolbar" aria-label={bt("새 배역 후보", "Replacement characters")}
            className="relative grid max-h-[clamp(7rem,26dvh,13rem)] min-w-0 gap-1 overflow-y-auto p-1"
            style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 4rem), 1fr))" }}
            onKeyDown={event => {
              if (disabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
                || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
              const cards = event.currentTarget.querySelectorAll("button");
              const first = cards[0];
              if (!first) return;
              const nextRow = vertical ? Array.from(cards).findIndex(item => item.offsetTop > first.offsetTop) : -1;
              const columns = nextRow < 0 ? cards.length : nextRow;
              const next = { ArrowLeft: active - 1, ArrowRight: active + 1, ArrowUp: active - columns,
                ArrowDown: active + columns, Home: 0, End: cards.length - 1 }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              event.stopPropagation();
              if (next < 0 && event.key === "ArrowUp") search.current?.focus();
              else cards[Math.min(cards.length - 1, Math.max(0, next))]?.focus();
            }}>
            {results.map(({ id, entry, label, detail, outfit }, index) => (
              <button type="button" key={entry.id} disabled={disabled} tabIndex={index === active ? 0 : -1}
                aria-describedby={highFive ? poseHint : undefined}
                aria-label={[action, label, detail, outfit].filter(Boolean).join(" ")}
                title={outfit} onFocus={() => setCursor(index)}
                className={cn("flex min-h-11 min-w-11 touch-manipulation flex-col items-center gap-0.5 rounded-lg border border-line bg-card py-1 font-semibold max-sm:py-0.5 hover:border-accent hover:bg-raised disabled:opacity-50",
                  STUDIO_FOCUS_RING)}
                onClick={event => {
                  if (disabled) return;
                  const button = event.currentTarget;
                  const panel = focusScope(button);
                  if (panel && event.detail === 0 && button.ownerDocument.activeElement === button) {
                    keyboardSelection.set(panel, { instanceId, from: currentHash, to: id });
                  } else if (panel) keyboardSelection.delete(panel);
                  const request: StageRecastRequest = { entry, replaceActorId: instanceId, ...(highFivePartner && { highFivePartner }) };
                  onSpawn([request]);
                }}>
                <Portrait src={entry.thumbnailUrl} name={label} />
                <span className="max-w-full">{label}</span>
                {detail && <span className="font-normal tabular-nums text-fg-2">{detail}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
