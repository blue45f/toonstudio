import { BookOpen } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";

import { StudioAiEmotionBubbleMatcher } from "../ai/studio-ai-emotion-bubble-matcher";

import { parseDialogueScript } from "../studio-dialogue";
import { isEffectivelyHidden, isEffectivelyLocked } from "../layer/layers";
import { studioBubbleVariantName } from "./studio-bubble-variant-names";
import { segmentGraphemes } from "./studio-kinsoku-line-break";
import { StudioBubbleTaskBar, type BubbleTask } from "./StudioBubbleTaskBar";
import { StudioBubbleLibraryPanel } from "./StudioBubbleLibraryPanel";
import { StudioBubbleStyleSection } from "./StudioBubbleStyleSection";
import { StudioBubbleScenePlacementDisclosure } from "./StudioBubbleScenePlacementDisclosure";
import { StudioBubbleVariantGlyph } from "./StudioBubbleVariantGlyph";
import { StudioParametricEmotionBubblePanel } from "./StudioParametricEmotionBubblePanel";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  BUBBLE_LIBRARY_PREFERENCES_STORAGE_KEY,
  EMPTY_BUBBLE_LIBRARY_PREFERENCES,
  bubbleVariantForDialogueRecommendation,
  dialogueSampleForBubbleRecommendation,
  getBubbleLibraryVariant,
  parseBubbleLibraryPreferences,
  readBubbleLibraryPreferences,
  recordBubbleUse,
  toggleBubbleFavorite,
  writeBubbleLibraryPreferences,
  type BubbleLibraryPreferences,
  type BubbleLibraryStorage,
} from "./studio-bubble-library";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";
import { BUBBLE_VARIANTS, type BubbleVariant } from "../studio-assets";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";
import { useT } from "@/shared/lib/i18n";
import { withLineBreaks } from "@/shared/lib/text";
import { cn } from "@/shared/lib/utils";

import "./studio-bubble-tool-i18n";
import "./studio-bubble-tasks.css";

const StudioBubblePresetEditorPanel = lazyRetry(
  () => import("./StudioBubblePresetEditorPanel").then(module => ({ default: module.StudioBubblePresetEditorPanel })),
  "StudioBubblePresetEditorPanel",
);
const StudioSmartBubbleCharacterPanel = lazyRetry(
  () => import("./StudioSmartBubbleCharacterPanel").then(module => ({ default: module.StudioSmartBubbleCharacterPanel })),
  "StudioSmartBubbleCharacterPanel",
);

export interface StudioBubbleToolPopoverBodyProps {
  readonly toolBelt: StudioToolBeltContentProps;
}

const BUBBLE_RECOMMENDER = new StudioAiEmotionBubbleMatcher();

function localizeText(t: (key: string, fallback?: string) => string, fallback: string, key: string): string {
  const translated = t(key, fallback);
  return translated === key ? fallback : translated;
}

function browserBubbleLibraryStorage(): BubbleLibraryStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function StudioBubbleToolPopoverBody({
  toolBelt,
}: StudioBubbleToolPopoverBodyProps) {
  const {
    dialogueScript,
    setDialogueBatchOpen,
    setDialogueScript,
    setDialogueTranslateOpen,
    setMenu,
  } = toolBelt;
  const {
    addBubble,
    addCatalogElement,
    addShapedBubble,
    addDialogueBubbles,
    openFeatureTutorial,
  } = toolBelt.stableHandlers;
  const t = useT();
  const bt = useBilingual("studio.bubble");
  const prefix = useId();
  const root = useRef<HTMLDivElement>(null);
  const [task, setTask] = useState<BubbleTask>(() => dialogueScript.trim() ? "script" : "shape");
  const focusSearch = useRef(false);
  const groups = toolBelt.activePage.groups ?? [];
  const selectedFrame = toolBelt.selected?.type === "frame" && !isEffectivelyLocked(toolBelt.selected, groups)
    && !isEffectivelyHidden(toolBelt.selected, groups) ? toolBelt.selected : null;
  const lockReason = toolBelt.activeSurfaceReviewLocked
    ? bt("검수 잠금을 풀면 말풍선을 넣을 수 있어요.", "Unlock the review to insert bubbles.")
    : toolBelt.pageEditLocked || toolBelt.collaborationDocumentLocked
      ? bt("편집 잠금을 풀면 말풍선을 넣을 수 있어요.", "Unlock editing to insert bubbles.")
      : null;
  const locked = !!lockReason;
  const panel = (mode: BubbleTask) => ({
    role: "tabpanel", id: `${prefix}-panel-${mode}`, "aria-labelledby": `${prefix}-tab-${mode}`, hidden: task !== mode,
  });
  useLayoutEffect(() => {
    if (!focusSearch.current || task !== "library") return;
    focusSearch.current = false;
    root.current?.querySelector<HTMLInputElement>("[data-studio-bubble-library-search='true']")?.focus();
  }, [task]);

  const preferencesRef = useRef<BubbleLibraryPreferences>(
    EMPTY_BUBBLE_LIBRARY_PREFERENCES,
  );
  const [preferences, setPreferences] = useState<BubbleLibraryPreferences>(
    EMPTY_BUBBLE_LIBRARY_PREFERENCES,
  );

  useEffect(() => {
    const storage = browserBubbleLibraryStorage();
    if (!storage) return;
    const loaded = readBubbleLibraryPreferences(storage);
    preferencesRef.current = loaded;
    setPreferences(loaded);

    const syncAcrossTabs = (event: StorageEvent) => {
      if (
        event.key !== null &&
        event.key !== BUBBLE_LIBRARY_PREFERENCES_STORAGE_KEY
      ) {
        return;
      }
      const next =
        event.key === null
          ? EMPTY_BUBBLE_LIBRARY_PREFERENCES
          : parseBubbleLibraryPreferences(event.newValue);
      preferencesRef.current = next;
      setPreferences(next);
    };
    window.addEventListener("storage", syncAcrossTabs);
    return () => window.removeEventListener("storage", syncAcrossTabs);
  }, []);

  // 미리보기는 일부만 읽고, 실제 삽입은 편집기의 전체 대사 처리 경로에 맡긴다.
  const lines = useMemo(() => parseDialogueScript(dialogueScript.slice(0, 4096)).slice(0, 4), [dialogueScript]);
  const recommendation = useMemo(() => {
    if (dialogueScript.length > 4096 || lines.length !== 1 || lines[0]?.kind !== "speech") return null;
    const sample = dialogueSampleForBubbleRecommendation(dialogueScript);
    if (!sample) return null;
    const matched = BUBBLE_RECOMMENDER.match(sample);
    const variant = getBubbleLibraryVariant(
      bubbleVariantForDialogueRecommendation(
        sample,
        matched.recommendedBubbleShape,
      ),
    );
    if (!variant) return null;
    return {
      variant,
      needsHumanReview: matched.needsHumanReview,
    };
  }, [dialogueScript, lines]);

  const commitPreferences = (
    update: (current: BubbleLibraryPreferences) => BubbleLibraryPreferences,
  ) => {
    const next = update(preferencesRef.current);
    preferencesRef.current = next;
    setPreferences(next);
    writeBubbleLibraryPreferences(browserBubbleLibraryStorage(), next);
  };

  const markBubbleUsed = (id: BubbleVariant) => {
    commitPreferences((current) => recordBubbleUse(current, id));
  };

  const insertBubble = (id: BubbleVariant) => {
    if (locked) return;
    if (addBubble(id, undefined, true) !== false) markBubbleUsed(id);
  };

  const insertBubbleAt = (id: BubbleVariant, at: { readonly x: number; readonly y: number }) => {
    if (locked) return;
    if (addBubble(id, { x: at.x, y: at.y }, true) !== false) markBubbleUsed(id);
  };

  const insertDialogueScript = () => {
    if (locked || !dialogueScript.trim()) return;
    void addDialogueBubbles();
  };

  const openSearch = () => {
    if (task === "library") {
      root.current?.querySelector<HTMLInputElement>("[data-studio-bubble-library-search='true']")?.focus();
      return;
    }
    focusSearch.current = true;
    setTask("library");
  };

  const handleBoundaryKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.defaultPrevented || isImeKeyboardEvent(event) ||
      event.key !== "/" ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    ) {
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    openSearch();
  };

  const sample = recommendation ? lines[0]?.text : undefined;
  const preview = useMemo(() => segmentGraphemes(sample ?? "").slice(0, 3), [sample]);
  const chooseShape = (id: BubbleVariant) => {
    if (locked) return;
    if (sample) void addDialogueBubbles(selectedFrame?.id, id);
    else insertBubble(id);
  };

  return (
    <div ref={root} data-studio-shortcut-boundary="true" data-studio-bubble-library="true" onKeyDown={handleBoundaryKeyDown}>
      <StudioBubbleTaskBar prefix={prefix} task={task} onChange={setTask} />
      {lockReason && <p role="status" className="mx-3 mt-2 rounded-lg border border-line bg-card p-2 text-sm text-fg">{lockReason}</p>}
      <div {...panel("shape")}>
        <section
          aria-label={localizeText(t, "말풍선 모양 미리보기", "studio.bubble.livePreview")}
          data-studio-bubble-live-preview-strip="true"
          className="space-y-2 p-3"
        >
          <p className="text-sm leading-relaxed text-fg-2">
            {sample
              ? bt("모양을 고르면 이 대사가 들어가요.", "Choose a shape to insert this line.")
              : localizeText(t, "모양을 고른 뒤 원고에서 대사를 써요.", "studio.bubble.livePreviewHeading")}
            {sample && <strong className="mt-1 block truncate text-fg">{sample}</strong>}
          </p>
          <div role="group" aria-label={localizeText(t, "말풍선 골라 넣기", "studio.bubble.title")} className="bubble-choices">
            {(sample ? BUBBLE_VARIANTS : BUBBLE_VARIANTS.slice(0, 12)).map(({ id }) => {
              const name = studioBubbleVariantName(bt, id);
              return (
                <button key={id} type="button" disabled={locked} data-studio-bubble-live-preview={id}
                  title={bt(`${name} 모양 넣기`, `Insert ${name}`)} onClick={() => chooseShape(id)}>
                  <StudioBubbleVariantGlyph variant={id} sample={preview} />
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
          {!sample && <button type="button" onClick={openSearch}
            className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm font-semibold text-fg hover:bg-raised">
            {bt(`전체 ${BUBBLE_VARIANTS.length}개와 즐겨찾기 보기`, `All ${BUBBLE_VARIANTS.length} shapes and favorites`)}
          </button>}
          {!sample && <StudioBubbleScenePlacementDisclosure frame={locked ? null : selectedFrame} elements={toolBelt.elements}
            variant="speech" sampleText={bt("잠깐만!", "Wait!")} onInsertBubble={insertBubbleAt} />}
        </section>
      </div>

      <div {...panel("script")} className="space-y-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <label className="text-sm font-semibold text-fg" htmlFor={`${prefix}-script`}>
            {localizeText(t, "대사를 바로 입력", "studio.bubble.subtitle")}
          </label>
          <kbd className="font-mono text-xs font-medium text-fg-3 pointer-coarse:hidden">⌘/Ctrl+Enter</kbd>
        </div>
        <p id={`${prefix}-hint`} className="text-xs leading-relaxed text-fg-2">
          {bt("한 줄에 한마디씩 써요. 이름 뒤에 콜론을 붙이면 화자를 나누고, 괄호 안의 글은 내레이션으로 넣어요.",
            "Write one line at a time. Put a colon after each speaker’s name and use parentheses for narration.")}
        </p>
        <textarea id={`${prefix}-script`} aria-describedby={`${prefix}-hint`} aria-keyshortcuts="Control+Enter Meta+Enter"
          value={dialogueScript}
          onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
            setDialogueScript(event.target.value)
          }
          onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.defaultPrevented || isImeKeyboardEvent(event) || event.shiftKey || event.altKey) return;
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              insertDialogueScript();
            }
          }}
          placeholder={withLineBreaks(localizeText(
            t,
            "민수: 안녕?\n지영: 오랜만이야\n(잠시 후)",
            "studio.bubble.inputPlaceholder",
          ))}
          spellCheck
          rows={3}
          aria-label={localizeText(t, "대사 스크립트", "studio.bubble.inputAria")}
          className="w-full resize-y rounded-xl border border-line bg-card px-2.5 py-2 text-base leading-relaxed text-fg placeholder:text-fg-3 focus:border-accent"
        />

        {lines.length > 0 && (
          <ol className="bubble-script-flow" aria-label={bt("대사 순서 미리보기", "Reading order preview")}>
            {lines.slice(0, 3).map((line, i) => (
              <li key={i} data-side={line.kind === "narration" ? "narration" : line.side}>
                {line.speaker && <b>{line.speaker}</b>}
                <span>{line.text}</span>
              </li>
            ))}
            {(lines.length > 3 || dialogueScript.length > 4096) && <li>{bt("첫 세 줄까지 미리 봐요.", "Showing up to three lines.")}</li>}
          </ol>
        )}
        {recommendation ? (
          <div
            data-studio-bubble-recommendation={recommendation.variant.id}
            className="flex items-center gap-2 rounded-xl border border-accent/25 bg-accent-soft/35 p-2"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-card text-accent ring-1 ring-accent/20">
              <StudioBubbleVariantGlyph variant={recommendation.variant.id} className="h-8 w-9" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-fg">
                {localizeText(
                  t,
                  "대사 분위기 추천",
                  "studio.bubble.recommendation.title",
                )}
              </p>
              <p className="text-xs leading-relaxed text-fg-2 tabular-nums">
                {studioBubbleVariantName(bt, recommendation.variant.id)} ·{" "}
                {localizeText(
                  t,
                  "기기 안에서 분석",
                  "studio.bubble.recommendation.localOnly",
                )}
                {recommendation.needsHumanReview
                  ? ` · ${localizeText(
                      t,
                      "확인 권장",
                      "studio.bubble.recommendation.review",
                    )}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              disabled={locked}
              onClick={() => chooseShape(recommendation.variant.id)}
              className="min-h-11 shrink-0 rounded-xl border border-accent/25 bg-card px-3 text-xs font-semibold text-accent transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {localizeText(
                t,
                "추천 넣기",
                "studio.bubble.recommendation.insert",
              )}
            </button>
          </div>
        ) : null}

        <button
          type="button"
          onClick={insertDialogueScript}
          disabled={locked || !dialogueScript.trim()}
          className={cn(
            "min-h-11 w-full rounded-xl px-2 text-xs font-semibold transition-colors duration-150",
            !locked && dialogueScript.trim()
              ? "bg-accent text-on-accent shadow-[var(--atelier-active-bevel)] hover:opacity-95"
              : "cursor-not-allowed bg-card text-fg-3 ring-1 ring-line",
          )}
        >
          {localizeText(t, "말풍선으로 한 번에 넣기", "studio.bubble.insertAll")}
        </button>
        {selectedFrame && (
          <button
            type="button"
            disabled={locked || !dialogueScript.trim()}
            onClick={() => { void addDialogueBubbles(selectedFrame.id); }}
            className="min-h-11 w-full rounded-xl border border-line bg-card px-2 text-xs font-semibold enabled:hover:bg-raised disabled:opacity-50"
          >
            {localizeText(t, "선택한 컷에 대사 넣기", "studio.bubble.insertSelectedFrame")}
          </button>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMenu(null);
              setDialogueBatchOpen(true);
            }}
            className="min-h-11 rounded-xl border border-line bg-card px-2 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
          >
            {localizeText(t, "배치 대사 편집", "studio.bubble.batchEdit")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMenu(null);
              setDialogueBatchOpen(false);
              setDialogueTranslateOpen("translate");
            }}
            className="min-h-11 rounded-xl border border-line bg-card px-2 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
          >
            {localizeText(t, "번역 (내 API 키)", "studio.bubble.translate")}
          </button>
        </div>
      </div>

      <div {...panel("library")}>
        <p
          id="studio-bubble-placement-help"
          className="mx-2.5 mt-2.5 rounded-xl border border-accent/20 bg-accent-soft/35 px-2.5 py-2 text-xs leading-relaxed text-fg-2"
        >
          <strong className="font-semibold text-fg">
            {localizeText(t, "클릭·탭", "studio.bubble.placementHelp.title")}
          </strong>
          {localizeText(t, "는 선택 컷 또는 현재 화면에 스마트 배치하고,", "studio.bubble.placementHelp.when")}
          <strong className="font-semibold text-fg">
            {localizeText(t, "끌어 놓기", "studio.bubble.placementHelp.drag")}
          </strong>
          {localizeText(t, "는 포인터 위치에 배치해요. ", "studio.bubble.placementHelp.dragHint")}
          {localizeText(t, "드래그는 ", "studio.bubble.placementHelp.dragEscapeLead")}
          <kbd className="font-semibold">Esc</kbd>
          {localizeText(t, "로 취소할 수 있어요.", "studio.bubble.placementHelp.cancelHint")}
        </p>

        <StudioBubbleLibraryPanel
          insertionDisabled={locked}
          preferences={preferences}
          onInsertBubble={insertBubble}
          onMarkBubbleUsed={markBubbleUsed}
          onToggleFavorite={(id) => commitPreferences((current) => toggleBubbleFavorite(current, id))}
        />
      </div>
      <div {...panel("style")}>
        <StudioParametricEmotionBubblePanel onInsertBalloon={locked ? undefined : addShapedBubble} />
        <StudioBubbleStyleSection kind="vector" title={bt("벡터 도구", "Vector tools")}
          hint={bt("말풍선 연결 · 캐릭터 · 컷", "Join bubbles, draw characters or panels")}
          icon={<StudioBubbleVariantGlyph variant="double" />}>
          <StudioSmartBubbleCharacterPanel
            onInsertBubble={insertBubble}
            onInsertFrame={locked ? undefined : toolBelt.stableHandlers.addEditableFrame}
            onApplyArtboard={locked ? undefined : toolBelt.stableHandlers.applyStudioArtboardSize}
            onInsertAsset={(asset) => {
              if (locked) return false;
              return addCatalogElement(asset);
            }}
            insertionDisabled={locked}
            insertionTargetKey={toolBelt.activePage.id}
          />
        </StudioBubbleStyleSection>
        <StudioBubbleStyleSection kind="presets" title={bt("스타일 골라 쓰기", "Choose a style")}
          hint={bt("선 모양 · 글꼴 · 꼬리 방향", "Lines, font and tail")}
          icon={<StudioBubbleVariantGlyph variant="heart" />}>
          <StudioBubblePresetEditorPanel dialogue={sample} onInsertBubble={addShapedBubble} insertionDisabled={locked} />
        </StudioBubbleStyleSection>
      </div>
      <button type="button" className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 border-t border-line px-3 text-sm text-accent hover:bg-raised"
        onClick={() => { setMenu(null); openFeatureTutorial("bubble"); }}>
        <BookOpen size={18} aria-hidden />
        {localizeText(t, "말풍선 튜토리얼 보기", "studio.bubble.tutorial")}
      </button>
    </div>
  );
}
