import { ChevronDown, FilePlus2, Trash2 } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import {
  buildStudioStoryAdaptationPlan,
  incompleteStoryPlan,
  resizeAdaptationPlan,
  buildWriterRoomFromStoryAdaptation,
  createStudioStoryDevelopmentDocument,
  MAX_STORY_CHAPTERS,
  MAX_STORY_SCRIPT_CHARS,
  storyDevelopmentStorageKey,
  type StudioStoryChapter,
  type StudioStoryDevelopmentDocument,
} from "../planning/story-adaptation";
import { MAX_STORY_PANELS, previewStoryPanelCount } from "../planning/story-panel-count";
import { interruptedSequence, sequenceScope } from "../planning/story-sequence-recovery";
import { useSeasonScriptEditor } from "../planning/season-script-handoff";
import { canLinkPanel, chapterPanelPosition, panelSourceForChapter } from "../planning/story-panel-source";
import { StudioCurrentPanelCount, StudioStoryPanelCount } from "../planning/StudioStoryPanelCount";
import { episodeDisplayTitle, nextChapterNumber, type EpisodeSequenceDraft, type StoryDraft } from "../planning/story-continuation";
import { serializeStudioWriterRoomDocument } from "../studio-writer-room";
import type { StudioStoryBeat } from "../planning/storyboard-planner";
import { formatNumber } from "@/shared/lib/format";
import { insertStudioPanels, planStudioSequence, replanStudioChapter, unplannedSequence, updateStudioStoryPlan } from "./studio-story-plan-update";
import { StudioChapterPanelLink } from "./StudioChapterPanelLink";
import { StudioScriptPlanActions, type ScriptPlanAction } from "./StudioScriptPlanActions";

const NextEpisodeDraft = lazyRetry(() => import("../planning/StudioNextEpisodeDraft").then((module) => ({ default: module.StudioNextEpisodeDraft })), "StudioStoryDevNextEpisodeDraft");
const EpisodeSequence = lazyRetry(() => import("../planning/StudioEpisodeSequence").then((module) => ({ default: module.StudioEpisodeSequence })), "StudioStoryDevEpisodeSequence");
const SceneOutline = lazyRetry(() => import("../planning/StudioStorySceneOutline").then((module) => ({ default: module.StudioStorySceneOutline })), "StudioStorySceneOutline");
const MoodboardExcerpt = lazyRetry(() => import("../planning/StudioMoodboardScriptExcerpt").then((module) => ({ default: module.StudioMoodboardScriptExcerpt })), "StudioMoodboardScriptExcerpt");

const FIELD =
  "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";

function normalizeStored(value: unknown): StudioStoryDevelopmentDocument | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<StudioStoryDevelopmentDocument>;
  if (candidate.version !== 1 || !Array.isArray(candidate.chapters) || candidate.chapters.length > MAX_STORY_CHAPTERS) return null;
  if ((candidate.title !== undefined && (typeof candidate.title !== "string" || candidate.title.length > 240))
    || (candidate.logline !== undefined && (typeof candidate.logline !== "string" || candidate.logline.length > 1_000))
    || (candidate.synopsis !== undefined && (typeof candidate.synopsis !== "string" || candidate.synopsis.length > 12_000))) return null;
  const chapters: StudioStoryChapter[] = candidate.chapters
    .filter((item): item is StudioStoryChapter => Boolean(
      item
      && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 120
      && (item.episodeId === undefined || typeof item.episodeId === "string")
      && (item.sequenceId === undefined || (typeof item.sequenceId === "string" && item.sequenceId.trim()))
      && (item.episodeNumber === undefined || (Number.isSafeInteger(item.episodeNumber) && item.episodeNumber > 0))
      && (item.targetCutCount === undefined || (Number.isSafeInteger(item.targetCutCount) && item.targetCutCount > 0 && item.targetCutCount <= MAX_STORY_PANELS))
      && typeof item.title === "string" && item.title.length <= 240
      && typeof item.body === "string" && item.body.length <= MAX_STORY_SCRIPT_CHARS
      && ["draft", "review", "locked"].includes(item.status),
    ));
  if (chapters.length === 0 || chapters.length !== candidate.chapters.length
    || new Set(chapters.map(chapter => chapter.id)).size !== chapters.length) return null;
  return {
    // 대본에서 편집하지 않는 작품 메타데이터도 다음 화를 저장할 때 함께 남긴다.
    ...candidate,
    version: 1,
    sourceKind: ["web-novel", "webtoon-script", "original"].includes(candidate.sourceKind ?? "")
      ? candidate.sourceKind as StudioStoryDevelopmentDocument["sourceKind"]
      : "web-novel",
    title: candidate.title ?? "",
    logline: candidate.logline ?? "",
    synopsis: candidate.synopsis ?? "",
    chapters,
    lastEditedChapterId: chapters.find(item => item.id === candidate.lastEditedChapterId)?.id,
    updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : new Date().toISOString(),
  };
}

function loadDevelopment(projectId: string) {
  try {
    const raw = window.localStorage.getItem(storyDevelopmentStorageKey(projectId));
    if (raw === null) return { development: createStudioStoryDevelopmentDocument(), raw };
    const development = normalizeStored(JSON.parse(raw));
    if (development) return { development, raw };
  } catch { /* 저장본을 읽지 못해도 화면에서 대본을 쓸 수 있게 둔다. */ }
  return { development: createStudioStoryDevelopmentDocument(), raw: undefined };
}

function currentStoryChapter(projectId: string, development: StudioStoryDevelopmentDocument) {
  // 회차를 읽기만 한 탭의 선택은 다른 창에서 이어 쓸 대본을 바꾸지 않는다.
  const resume = development.lastEditedChapterId ?? development.chapters[0]?.id ?? "";
  try {
    const saved = window.sessionStorage.getItem(storyDevelopmentStorageKey(projectId) + ":chapter");
    return development.chapters.find(chapter => chapter.id === saved)?.id ?? resume;
  } catch { return resume; }
}

function downloadText(filename: string, text: string, type = "application/json") {
  const blob = new Blob([text], { type });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
}

function StoryDetails({ collapsed, label, children }: {
  readonly collapsed: boolean;
  readonly label: string;
  readonly children: ReactNode;
}) {
  if (!collapsed) return <>{children}</>;
  return (
    <details className="mt-4 rounded-xl border border-line bg-panel/40">
      <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{label}</summary>
      <div className="border-t border-line p-3 sm:p-4">{children}</div>
    </details>
  );
}

function adaptationWarningText(warning: string, bt: (ko: string, en: string) => string): string {
  const code = warning.split(":")[0];
  switch (code) {
    case "empty-scene": return bt("내용이 없는 장면은 컷 계획에서 제외했어요.", "Scenes without content were left out of the panel plan.");
    case "source-empty": return bt("대본을 입력하면 새 컷 구성을 미리 볼 수 있어요.", "Enter a script to preview a new panel plan.");
    case "source-truncated": return bt("분석할 수 있는 글자 수를 넘은 부분은 이번 분석에 포함되지 않았어요.", "Text beyond the analysis limit was not included.");
    case "scene-limit-reached": return bt("한 번에 분석할 수 있는 장면 수에 도달했어요. 대본을 나누어 확인하세요.", "The scene limit was reached. Review the script in smaller sections.");
    case "beat-limit-reached": return bt("한 번에 분석할 수 있는 컷 수에 도달했어요. 대본을 나누어 확인하세요.", "The panel limit was reached. Review the script in smaller sections.");
    case "no-beats": return bt("컷으로 나눌 내용을 찾지 못했어요. 대본 내용을 확인하세요.", "No panel content was found. Check the script.");
    case "long-dialogue": return bt("대사가 긴 장면이 있어요. 말풍선을 나누면 읽기 쉬워져요.", "Some dialogue is long. Splitting the balloons can improve readability.");
    case "character-missing": return bt("등장인물이 지정되지 않은 장면이 있어요. 컷 계획에서 확인하세요.", "Some scenes have no assigned characters. Check the panel plan.");
    case "episode-mixed": return bt("여러 회차의 장면이 섞여 있어요. 회차 순서를 확인하세요.", "Scenes from several episodes are mixed. Check their order.");
    default: return bt("분석한 컷의 순서와 내용을 한 번 더 확인하세요.", "Review the order and content of the analyzed panels.");
  }
}

export interface ChapterPanelTarget {
  readonly chapter: StudioStoryChapter;
  readonly titles: ReadonlyMap<string, string>;
  readonly addPanel: (beat: Omit<StudioStoryBeat, "order">) => boolean;
}

function unplannedForEpisode(chapter: StudioStoryChapter, beats: readonly StudioStoryBeat[] | undefined, linked: number) {
  return Boolean(chapter.sequenceId && !linked && chapter.episodeId && beats?.some(beat => beat.episodeId === chapter.episodeId));
}

interface StoryDevelopmentProps {
  readonly projectId: string;
  readonly focused?: boolean;
  readonly fromSeason?: { readonly throughEpisode?: number; readonly editingPanel: boolean };
  readonly currentPanelCount?: number;
  readonly currentBeats?: readonly StudioStoryBeat[];
  readonly children?: (target: ChapterPanelTarget) => ReactNode;
  readonly onApplyBeats: (beats: readonly StudioStoryBeat[], mode: "replace" | "append") => boolean | void;
}

export function StudioStoryDevelopmentPanel(props: StoryDevelopmentProps) {
  return <ProjectScript key={props.projectId} {...props} />;
}

function ProjectScript({ projectId, onApplyBeats, focused = false, fromSeason, currentBeats, currentPanelCount = currentBeats?.length ?? 0, children }: StoryDevelopmentProps) {
  const bt = useBilingual("StudioStoryDevelopmentPanel");
  const [initial] = useState(() => ({
    ...loadDevelopment(projectId), owner: getAuthUserId(), revision: getAuthSessionRevision(),
    preview: Boolean(fromSeason), throughEpisode: fromSeason?.throughEpisode,
  }));
  const { throughEpisode } = initial;
  const [development, setDevelopment] = useState(initial.development);
  const lastStored = useRef(initial.raw);
  const ko = useI18n(state => state.lang).startsWith("ko");
  const [adjusting, setAdjusting] = useState(false);
  const [draftCounts, setDraftCounts] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [targetError, setTargetError] = useState("");
  const [drafting, setDrafting] = useState(false);
  const nextNumber = nextChapterNumber(development.chapters);
  const remaining = MAX_STORY_CHAPTERS - development.chapters.length;
  // 첫 진입에만 저장한 기획의 범위를 연다. 닫거나 저장한 뒤에는 일반 편수로 시작한다.
  const [sequence, setSequence] = useState<{ throughEpisode?: number } | null>(() =>
    throughEpisode !== undefined && throughEpisode >= nextNumber && remaining > 0 && initial.raw !== undefined
      ? { throughEpisode } : null);
  const sequencing = sequence !== null;
  const draftingEpisode = drafting || sequencing;
  const [sequenceError, setSequenceError] = useState("");
  const [chapterNotice, setChapterNotice] = useState(() => throughEpisode !== undefined && throughEpisode < nextNumber
    ? bt(`내 대본은 ${nextNumber}화부터 이어져요. 앞 회차의 대본은 그대로예요.`,
      `Your scripts continue at episode ${nextNumber}. Earlier scripts are unchanged.`) : "");
  const scriptRef = useRef<HTMLTextAreaElement>(null);
  const scriptCountRef = useRef<HTMLInputElement>(null);
  const [selectedChapterId, setSelectedChapterId] = useState(() => currentStoryChapter(projectId, development));
  const [notice, setNotice] = useState<string | null>(null);
  // 기획을 살펴볼 때는 빈 첫 회차를 만들거나 기존 대본을 다시 쓰지 않는다.
  const [saveState, setSaveState] = useState<"saving" | "saved" | "failed">(
    !initial.preview ? "saving" : initial.raw === undefined ? "failed" : "saved");
  const blankPreview = initial.preview && initial.raw === null && development === initial.development;
  const hasDraftTarget = (item: StudioStoryChapter) => draftCounts.has(item.id) && Number(draftCounts.get(item.id)) !== item.targetCutCount;
  const seasonEditor = useSeasonScriptEditor(Boolean(fromSeason) && (
    saveState !== "saved" || draftingEpisode || adjusting || fromSeason?.editingPanel || development.chapters.some(hasDraftTarget)
  ));
  const [confirmation, setConfirmation] = useState<{
    action: ScriptPlanAction; beats: readonly StudioStoryBeat[] | undefined; count: number;
  } | null>(null);
  const setPending = (action: ScriptPlanAction | null) =>
    setConfirmation(action ? { action, beats: currentBeats, count: currentPanelCount } : null);
  // 같은 컷 수로 대사만 고쳐도 다른 탭에서 받은 계획에는 이전 확인을 적용하지 않는다.
  const pending = confirmation?.count === currentPanelCount && confirmation.beats === currentBeats
    ? confirmation.action : null;
  const [removing, setRemoving] = useState<StudioStoryChapter | null>(null);
  const [replan, setReplan] = useState<{ before: readonly StudioStoryBeat[]; after: readonly StudioStoryBeat[]; sequenceId?: string } | null>(null);
  const [planRevision, setPlanRevision] = useState(0);
  const canUndoReplan = useMemo(() => replan && JSON.stringify(currentBeats) === JSON.stringify(replan.after), [currentBeats, replan]);

  // 새 회차는 저장이 성공한 뒤에만 선택한다. 다른 탭에서 바뀐 대본은 덮어쓰지 않는다.
  const persist = useCallback((document: StudioStoryDevelopmentDocument) => {
    try {
      if (initial.owner !== getAuthUserId() || initial.revision !== getAuthSessionRevision()) return false;
      if (window.localStorage.getItem(storyDevelopmentStorageKey(projectId)) !== lastStored.current) return false;
      const raw = document === initial.development && initial.raw ? initial.raw : JSON.stringify(document);
      window.localStorage.setItem(storyDevelopmentStorageKey(projectId), raw);
      lastStored.current = raw;
      return true;
    } catch { return false; }
  }, [initial, projectId]);
  useEffect(() => {
    if (saveState === "saving") setSaveState(persist(development) ? "saved" : "failed");
  }, [development, persist, saveState]);

  const chapter = development.chapters.find((item) => item.id === selectedChapterId)
    ?? development.chapters[0];
  const selectedCards = typeof window === "undefined" ? [] : new URLSearchParams(window.location.search).getAll("boardCard");
  const rawPlan = useMemo(() => buildStudioStoryAdaptationPlan(chapter?.body ?? ""), [chapter?.body]);
  const complete = !incompleteStoryPlan(rawPlan);
  const analysisCount = chapter && draftCounts.get(chapter.id);
  const target = analysisCount ?? String(chapter?.targetCutCount ?? rawPlan.beats.length);
  const preview = useMemo(() => previewStoryPanelCount(rawPlan.beats, Number(target), ko), [rawPlan, target, ko]);
  const plan = useMemo(() => preview && preview.beats.length !== rawPlan.beats.length
    ? resizeAdaptationPlan(rawPlan, preview) : rawPlan, [preview, rawPlan]);
  if (!chapter) return null;
  // 작품 전체에 추가한 컷을 첫 회차로 간주하면 조절·재분할 대상과 화면에 표시한 개수가 달라진다.
  const counts = new Map<string, number>();
  for (const beat of currentBeats ?? []) {
    if (beat.sourceChapterId) counts.set(beat.sourceChapterId, (counts.get(beat.sourceChapterId) ?? 0) + 1);
  }
  const chapterCount = counts.get(chapter.id) ?? 0;
  const waiting = currentBeats ? unplannedSequence(development.chapters, currentBeats, chapter.sequenceId) : [];
  const otherPlan = unplannedForEpisode(chapter, currentBeats, chapterCount);
  const waitingPanels = waiting.reduce((total, item) => total + (item.targetCutCount ?? 0), 0);
  const recoveryOnly = remaining === 0 && Boolean(interruptedSequence(sequenceScope(projectId, chapter.id, false)));
  const unplanned = currentBeats !== undefined && chapterCount === 0;
  const unsaved = waiting.filter(hasDraftTarget);
  // 일괄 추가는 이 묶음만 검사하지만, 기획으로 돌아갈 때는 다른 회차의 입력도 보호한다.
  const targetsToReview = fromSeason ? development.chapters.filter(hasDraftTarget) : unsaved;
  const nextUnsaved = unsaved.find(item => item !== chapter) ?? targetsToReview.find(item => item !== chapter);
  const preferAppend = unplanned && currentPanelCount > 0;
  const insertAt = currentBeats ? chapterPanelPosition(currentBeats, development.chapters, chapter.id) : currentPanelCount;
  const beforePanel = insertAt < currentPanelCount ? insertAt + 1 : null;
  const displayTitle = (item: StudioStoryChapter) => item.episodeNumber === undefined
    ? item.title.trim() : episodeDisplayTitle({ episodeNumber: item.episodeNumber, title: item.title }, ko);
  const titles = new Map(development.chapters.map((item, index) => [item.id, displayTitle(item) || bt(`${index + 1}화`, `Chapter ${index + 1}`)]));
  const available = currentBeats?.flatMap((beat, index) => canLinkPanel(beat, chapter, titles) ? [index] : []) ?? [];
  const openScriptCount = () => {
    const input = scriptCountRef.current;
    if (!input) { scriptRef.current?.focus(); return; }
    const details = input.closest("details");
    if (details) details.open = true;
    setPending(null);
    setAdjusting(false);
    input.focus({ preventScroll: true });
    input.scrollIntoView?.({ block: "center" });
  };

  const setAnalysisCount = (value: string | null) => {
    setTargetError("");
    setDraftCounts(counts => {
      const next = new Map(counts);
      if (value === null) next.delete(chapter.id);
      else next.set(chapter.id, value);
      return next;
    });
    setPending(null);
    setNotice(null);
    setSequenceError("");
  };

  const patchDevelopment = (patch: Partial<StudioStoryDevelopmentDocument>) => {
    setSaveState("saving");
    setPending(null);
    setDevelopment((current) => ({ ...current, ...patch, updatedAt: new Date().toISOString() }));
    setNotice(null);
  };
  const withChapterEdit = (current: StudioStoryDevelopmentDocument, patch: Partial<StudioStoryChapter>) => ({
    ...current,
    chapters: current.chapters.map(item => item.id === chapter.id ? { ...item, ...patch } : item),
    lastEditedChapterId: chapter.id,
    updatedAt: new Date().toISOString(),
  });
  const patchChapter = (patch: Partial<StudioStoryChapter>) => {
    setTargetError("");
    setChapterNotice("");
    setSaveState("saving");
    setPending(null);
    setDevelopment(current => withChapterEdit(current, patch));
    setNotice(null);
  };

  const scriptIsCurrent = () => {
    try {
      if (saveState === "saved" && initial.owner === getAuthUserId() && initial.revision === getAuthSessionRevision()
        && window.localStorage.getItem(storyDevelopmentStorageKey(projectId)) === lastStored.current) return true;
    } catch { /* 저장본을 확인하지 못하면 회차에 연결된 컷도 바꾸지 않는다. */ }
    setSaveState("failed");
    return false;
  };
  const savePanelTarget = (value: number | undefined) => {
    if (chapter.status === "locked") return;
    if (value === undefined && (chapter.sequenceId || hasDraftTarget(chapter))) return;
    if (value !== undefined && (!complete || !preview)) return;
    setTargetError("");
    setNotice(null);
    if (!scriptIsCurrent()) return;
    // 저장 실패 시 입력값과 이전 목표를 둘 다 유지해야 같은 숫자로 재시도할 수 있다.
    const next = withChapterEdit(development, { targetCutCount: value });
    if (!persist(next)) {
      setTargetError(bt("목표 컷 수를 저장하지 못했어요. 다른 탭의 변경과 저장 공간을 확인한 뒤 다시 시도하세요.",
        "Could not save the target. Check other tabs and device storage, then retry."));
      return;
    }
    setDevelopment(next);
    setAnalysisCount(null);
    setChapterNotice("");
    setNotice(value === undefined
      ? bt("대본에 맞춰 컷 수를 자동으로 계산해요. 기존 컷은 그대로예요.", "Panel counts now follow the script. Existing panels are unchanged.")
      : bt(`목표를 ${value}컷으로 저장했어요. 기존 컷은 그대로예요.`, `Saved a target of ${value} panels. Existing panels are unchanged.`));
  };
  const appendToCurrentChapter = (body: string) => {
    if (chapter.status === "locked" || body.length > MAX_STORY_SCRIPT_CHARS || !scriptIsCurrent()) return false;
    patchChapter({ body });
    return true;
  };

  const selectChapter = (id: string) => {
    setTargetError("");
    setRemoving(null);
    setDrafting(false);
    setSequence(null);
    setSequenceError("");
    setAdjusting(false);
    setChapterNotice("");
    setSelectedChapterId(id);
    setReplan(previous => previous?.sequenceId ? previous : null);
    try { window.sessionStorage.setItem(storyDevelopmentStorageKey(projectId) + ":chapter", id); }
    catch { /* 탭의 선택을 기억하지 못해도 현재 대본은 계속 작업할 수 있다. */ }
    setPending(null);
    setNotice(null);
  };
  const appendChapters = (input: StoryDraft | readonly EpisodeSequenceDraft[]) => {
    const drafts = "title" in input ? [input] : input;
    if (saveState !== "saved" || !drafts.length || drafts.length > remaining) return false;
    const linked = new Set(development.chapters.map(item => item.episodeId));
    const sequenceId = "title" in input ? undefined : crypto.randomUUID();
    const additions: StudioStoryChapter[] = [];
    for (const draft of drafts) {
      if (draft.title.length > 240 || draft.body.length > MAX_STORY_SCRIPT_CHARS) return false;
      if (draft.episodeId) {
        if (linked.has(draft.episodeId)) return false;
        linked.add(draft.episodeId);
      }
      if (sequenceId && (!draft.title.trim() || !draft.body.trim()
        || !("episodeNumber" in draft) || draft.episodeNumber !== nextNumber + additions.length)) return false;
      additions.push({ ...draft, ...(sequenceId && { sequenceId }), id: `chapter-${crypto.randomUUID()}`, status: "draft" });
    }
    const next = additions.at(-1);
    if (!next) return false;
    const document = {
      ...development, chapters: [...development.chapters, ...additions],
      lastEditedChapterId: next.id, updatedAt: new Date().toISOString(),
    };
    if (!normalizeStored(document) || !persist(document)) return false;
    setDevelopment(document);
    selectChapter(next.id);
    if (sequenceId) setChapterNotice(bt(`대본 ${drafts.length}편과 각 화의 목표 컷 수를 저장했어요.${currentBeats ? " 컷 계획에는 아직 추가하지 않았어요." : ""}`,
      `Saved ${drafts.length} scripts and their panel targets.${currentBeats ? " The panel plan is unchanged." : ""}`));
    else if (next.body) setChapterNotice(bt("새 회차에 초안을 저장했어요. 대본을 고치거나 컷으로 나눠 보세요.", "Draft saved as a new episode. Edit the script or split it into panels."));
    scriptRef.current?.focus();
    return true;
  };
  const addChapter = () => {
    if (!appendChapters({ title: bt(`${nextNumber}화`, `Chapter ${nextNumber}`), body: "" })) {
      setChapterNotice(bt("회차를 추가하지 못했어요. 저장 공간이나 다른 탭의 변경을 확인해 주세요.", "Unable to add a chapter. Check storage or edits in another tab."));
    }
  };
  const removeChapter = () => {
    if (removing !== chapter || development.chapters.length <= 1 || chapter.status === "locked") return;
    setRemoving(null);
    const remaining = development.chapters.filter((item) => item.id !== chapter.id);
    const document = {
      ...development, chapters: remaining,
      lastEditedChapterId: development.lastEditedChapterId === chapter.id ? undefined : development.lastEditedChapterId,
      updatedAt: new Date().toISOString(),
    };
    if (saveState !== "saved" || !persist(document)) {
      setSaveState("failed");
      return;
    }
    setDevelopment(document);
    setAnalysisCount(null);
    selectChapter(remaining[0]?.id ?? "");
  };

  const savePlan = (beats: readonly StudioStoryBeat[], mode: "replace" | "append") => {
    setPending(null);
    setNotice(null);
    if (!scriptIsCurrent() || onApplyBeats(beats, mode) === false) return false;
    setChapterNotice("");
    setReplan(null);
    return true;
  };
  const replacePlan = (beats: readonly StudioStoryBeat[]) => {
    if (!savePlan(beats, "replace")) return false;
    setPlanRevision(value => value + 1);
    setAdjusting(false);
    return true;
  };
  const applySequence = () => {
    if (!chapter.sequenceId || !currentBeats || unsaved.length || saveState !== "saved") return;
    const result = planStudioSequence(development.chapters, currentBeats, chapter.sequenceId, ko);
    if (!result) return;
    if (result.error) {
      setSequenceError(bt(`‘${displayTitle(result.error)}’의 장면 수와 목표 컷 수를 확인해 주세요. 아직 추가한 컷은 없어요.`,
        `Check the scenes and target for “${displayTitle(result.error)}”. No panels were added.`));
      return;
    }
    if (!replacePlan(result.beats)) {
      setSequenceError(bt("컷 계획을 저장하지 못했어요. 대본은 남아 있어요. 다른 탭의 변경이나 저장 공간을 확인해 주세요.",
        "Panel plan not saved. Your scripts are safe. Check edits in another tab or available storage."));
      return;
    }
    setReplan({ before: currentBeats, after: result.beats, sequenceId: chapter.sequenceId });
    setSequenceError("");
    setChapterNotice(bt(`${waiting.length}편의 ${waitingPanels}컷을 추가했어요. 기존 컷은 그대로예요.`, `Added ${waitingPanels} panels for ${waiting.length} episodes. Existing panels are intact.`));
  };
  const apply = (mode: ScriptPlanAction) => {
    if (!complete || !preview) return;
    const source = panelSourceForChapter(chapter);
    const beats = plan.beats.map(beat => ({ ...beat, ...source }));
    if (mode === "chapter") {
      if (!currentBeats) return;
      const after = replanStudioChapter(currentBeats, chapter.id, beats, crypto.randomUUID());
      if (!after || !savePlan(after, "replace")) return;
      setReplan({ before: currentBeats, after });
      setNotice(bt(`이 회차만 ${beats.length}컷으로 다시 나눴어요. 작품 전체는 ${after.length}컷이에요.`,
        `Replanned this chapter as ${beats.length} panels. The project now has ${after.length}.`));
    } else if (mode === "append" && currentBeats && beforePanel !== null) {
      const added = updateStudioStoryPlan([], beats, mode, crypto.randomUUID());
      if (!savePlan(insertStudioPanels(currentBeats, added, insertAt), "replace")) return;
      setNotice(bt(`기존 ${beforePanel}번째 컷 앞에 이 회차 ${added.length}컷을 넣었어요.`,
        `Inserted ${added.length} panels before the former panel ${beforePanel}.`));
    } else {
      if (!savePlan(beats, mode)) return;
      setNotice(mode === "replace"
        ? bt("현재 프로젝트 컷 계획을 이 변환 초안으로 교체했어요.", "Replaced the project beat plan with this adaptation draft.")
        : bt("현재 프로젝트 컷 계획 뒤에 변환 초안을 추가했어요.", "Appended the adaptation draft to the project beat plan."));
    }
    setPlanRevision(value => value + 1);
  };
  const undoReplan = replan && canUndoReplan ? () => {
    if (!savePlan(replan.before, "replace")) {
      setNotice(bt("컷 계획을 되돌리지 못했어요. 다른 탭에서 바뀐 내용과 저장 공간을 확인해 주세요.", "Could not undo. Check storage and changes in other tabs."));
      return;
    }
    setPlanRevision(value => value + 1);
    if (replan.sequenceId) setChapterNotice(bt("추가한 컷만 되돌렸어요. 회차와 대본은 그대로예요.", "Removed the new panels. Scripts are intact."));
    else setNotice(bt("이 회차의 컷 계획을 되돌렸어요. 고친 대본은 그대로예요.", "Restored this chapter’s panel plan. Script edits are intact."));
  } : undefined;

  const exportWriterRoom = () => {
    if (!complete || !preview) return;
    const writerRoom = buildWriterRoomFromStoryAdaptation({ development, plan, chapterId: chapter.id });
    downloadText(
      `${(development.title || chapter.title || "story").replace(/[^a-z0-9가-힣_-]+/giu, "-")}-writer-room.json`,
      serializeStudioWriterRoomDocument(writerRoom),
    );
    setNotice(bt("Writer Room 호환 JSON을 내보냈어요.", "Exported a Writer Room compatible JSON file."));
  };

  const chapterStatusLabel = (status: StudioStoryChapter["status"]) =>
    status === "draft" ? bt("초안", "Draft") : status === "review" ? bt("검토", "Review") : bt("확정", "Locked");
  const chapterList = (
    <aside className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <b className="text-sm text-fg">{bt("회차", "Chapters")}</b>
            <button type="button" disabled={draftingEpisode || remaining === 0} onClick={addChapter} className={buttonClass({ variant: "quiet", size: "icon", className: "size-11" })} aria-label={bt("회차 추가", "Add chapter")}>
              <FilePlus2 size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="mt-3 max-h-64 space-y-1 overflow-y-auto xl:max-h-[60dvh]">
            {development.chapters.map((item) => (
              <button key={item.id} type="button" disabled={draftingEpisode} onClick={() => selectChapter(item.id)} className={cn(
                "min-h-11 w-full rounded-xl border px-3 text-left text-xs font-bold",
                item.id === chapter.id ? "border-accent bg-accent-soft text-accent" : "border-transparent text-fg-2 hover:bg-raised",
              )}>
                <span className="block truncate">{displayTitle(item) || bt("제목 없음", "Untitled")}</span>{" "}
                <span className="mt-0.5 block text-xs font-medium">{chapterStatusLabel(item.status)} · {bt(`${formatNumber(item.body.length)}자`, `${formatNumber(item.body.length)} characters`)}</span>
                {item.targetCutCount && <span className="block text-xs font-medium">{" "}{counts.has(item.id)
                  ? bt(`컷 계획 ${counts.get(item.id)}컷`, `${counts.get(item.id)} planned panels`)
                  : bt(`목표 ${item.targetCutCount}컷`, `Target: ${item.targetCutCount} panels`)}</span>}
              </button>
            ))}
          </div>
        </aside>
  );
  const chapterFields = (
          <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
            <input className={FIELD} readOnly={chapter.status === "locked"} value={chapter.title} maxLength={240} onChange={(event) => patchChapter({ title: event.target.value })} aria-label={bt("회차 제목", "Chapter title")} />
            <select className={FIELD} value={chapter.status} onChange={(event) => patchChapter({ status: event.target.value as StudioStoryChapter["status"] })} aria-label={bt("회차 상태", "Chapter status")}>
              <option value="draft">{bt("초안", "Draft")}</option>
              <option value="review">{bt("검토", "Review")}</option>
              <option value="locked">{bt("확정", "Locked")}</option>
            </select>
            {focused && development.chapters.length === 1 ? <button type="button" onClick={addChapter} disabled={draftingEpisode} className={buttonClass({ variant: "quiet", className: "min-h-11" })}>
              <FilePlus2 size={16} aria-hidden="true" /> {bt("회차 추가", "Add chapter")}
            </button> : <button type="button" disabled={draftingEpisode || development.chapters.length <= 1 || chapter.status === "locked" || saveState !== "saved"}
              aria-expanded={removing === chapter} onClick={() => { setPending(null); setRemoving(removing === chapter ? null : chapter); }}
              className={buttonClass({ variant: "quiet", size: "icon", className: "size-11" })} aria-label={bt("회차 삭제", "Delete chapter")}>
              <Trash2 size={16} aria-hidden="true" />
            </button>}
            {removing === chapter && <div role="group" aria-label={bt("회차 삭제 확인", "Confirm chapter deletion")} data-studio-remove-chapter
              className="min-w-0 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm leading-6 text-fg [overflow-wrap:anywhere] sm:col-span-3">
              <p>{bt(`‘${titles.get(chapter.id)}’ 대본을 삭제할까요? 삭제한 대본은 되돌릴 수 없어요.`,
                `Delete the script for “${titles.get(chapter.id)}”? You cannot undo this.`)}</p>
              <p>{chapterCount > 0 ? bt(`연결된 ${chapterCount}컷은 컷 계획에 남아요. 원고 그림도 그대로예요.`,
                `The ${chapterCount} linked panels and your artwork will stay in the project.`)
                : bt("컷 계획과 원고 그림은 그대로예요.", "Your panel plan and artwork will stay in the project.")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
                  onClick={() => setRemoving(null)}>{bt("취소", "Cancel")}</button>
                <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11 border-danger/50" })}
                  onClick={removeChapter}>{bt("대본만 삭제", "Delete script only")}</button>
              </div>
            </div>}
          </div>
  );

  return <>
    <section ref={seasonEditor} tabIndex={-1} aria-labelledby="story-development-title" className="min-w-0 scroll-mt-20 [word-break:keep-all]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="story-development-title" className="text-lg font-bold text-fg">{bt("내 대본", "My script")}</h2>
        <span className="flex flex-wrap gap-x-3 text-sm font-semibold text-fg-2">
          {focused ? <span>{currentPanelCount > 0
            ? bt(`컷 계획 ${currentPanelCount}컷 준비됨`, `${currentPanelCount}-panel plan ready`)
            : bt("컷 계획 전", "No panel plan yet")}</span> : null}
          <span>
          {saveState === "saved" && blankPreview
            ? bt("새 대본 · 아직 저장 전", "New script · Not saved yet")
            : saveState === "saved" ? bt("이 기기에 대본 저장됨", "Script saved on this device") : saveState === "failed" ? bt("이 기기 저장 실패", "Device save failed") : bt("대본 저장 중…", "Saving script…")}
          </span>
        </span>
      </div>

      {saveState === "failed" ? (
        <div role="alert" className="mt-3 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm text-fg">
          <p>{bt("대본을 저장하지 못했어요. 이 화면의 내용은 유지돼요. 브라우저 저장 공간을 확인하고, 이동하기 전 대본을 복사해 두세요.", "The script could not be saved. Your text stays on this screen. Check browser storage and copy the script before leaving.")}</p>
          <button type="button" className={buttonClass({ variant: "outline", className: "mt-2 min-h-11" })} onClick={() => setSaveState("saving")}>{bt("저장 다시 시도", "Retry saving")}</button>
        </div>
      ) : null}
      <StoryDetails collapsed label={bt("작품 정보·줄거리 수정", "Edit project details and synopsis")}>
      <div className="grid gap-3 lg:grid-cols-3">
        <label className="text-xs font-bold text-fg-2">
          {bt("원천 형식", "Source format")}
          <select className={`${FIELD} mt-1`} value={development.sourceKind} onChange={(event) => patchDevelopment({ sourceKind: event.target.value as StudioStoryDevelopmentDocument["sourceKind"] })}>
            <option value="web-novel">{bt("웹소설", "Web novel")}</option>
            <option value="webtoon-script">{bt("웹툰 대본", "Webtoon script")}</option>
            <option value="original">{bt("오리지널 기획", "Original concept")}</option>
          </select>
        </label>
        <label className="text-xs font-bold text-fg-2 lg:col-span-2">
          {bt("작품명", "Project title")}
          <input className={`${FIELD} mt-1`} value={development.title} maxLength={240} onChange={(event) => patchDevelopment({ title: event.target.value })} />
        </label>
        <label className="text-xs font-bold text-fg-2 lg:col-span-3">
          {bt("한 줄 소개", "Logline")}
          <input className={`${FIELD} mt-1`} value={development.logline} maxLength={1000} onChange={(event) => patchDevelopment({ logline: event.target.value })} placeholder={bt("주인공·목표·갈등을 한 문장으로", "One sentence covering protagonist, goal and conflict")} />
        </label>
        <label className="text-xs font-bold text-fg-2 lg:col-span-3">
          {bt("시놉시스", "Synopsis")}
          <textarea className={cn(FIELD, "mt-1 min-h-28 resize-y")} value={development.synopsis} maxLength={12000} onChange={(event) => patchDevelopment({ synopsis: event.target.value })} placeholder={bt("전체 줄거리, 핵심 반전, 결말 방향을 정리하세요.", "Summarize the arc, major turns and ending direction.")} />
        </label>
      </div>

      </StoryDetails>
      <div className={cn("mt-4 grid gap-5", focused && development.chapters.length > 1 ? "xl:grid-cols-[16rem_minmax(0,1fr)]" : "")}>
        {focused && development.chapters.length > 1 ? chapterList : null}

        <div className="min-w-0">
          {focused ? chapterFields : (
            <details className="rounded-xl border border-line bg-panel/40">
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-semibold text-fg">
                <span className="min-w-0 truncate">{displayTitle(chapter) || bt("제목 없음", "Untitled")}</span>
                <span className="shrink-0 text-xs font-medium text-fg-3">{chapterStatusLabel(chapter.status)}</span>
                <ChevronDown size={16} aria-hidden="true" className="ml-auto shrink-0 text-fg-3" />
              </summary>
              <div className="space-y-3 border-t border-line p-3">{chapterFields}{chapterList}</div>
            </details>
          )}
          <div role="group" aria-label={bt("회차 초안과 컷 계획", "Episode drafts and panels")} className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
              aria-expanded={drafting} disabled={sequencing || remaining === 0}
              onClick={() => { setDrafting(!drafting); setRemoving(null); setAdjusting(false); setChapterNotice(""); setPending(null); }}>
              <FilePlus2 size={16} aria-hidden="true" />{bt("다음 화 초안 만들기", "Draft next episode")}
            </button>
            {!sequencing && <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
              disabled={drafting || (remaining === 0 && !recoveryOnly)}
              onClick={() => { setSequence({}); setRemoving(null); setAdjusting(false); setPending(null); setChapterNotice(""); }}>
              {recoveryOnly ? bt("작성 중인 초안 보기", "View unsaved drafts") : bt("여러 화 미리 짜기", "Plan several episodes")}
            </button>}
            {unplanned && rawPlan.beats.length > 0 && <button type="button" onClick={openScriptCount}
              className={buttonClass({ variant: "outline", className: "min-h-11" })}>
              {bt("이 회차 컷 나누기", "Plan this chapter")}
            </button>}
            {currentBeats && currentBeats.length > 0 && <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
              aria-expanded={adjusting} onClick={() => { setAdjusting(!adjusting); setPending(null); }}>
              {unplanned ? bt("작품 전체 컷 수 조절", "Adjust the entire project") : bt("컷 수 조절", "Adjust panel count")}
            </button>}
          </div>
          {currentBeats && <StudioChapterPanelLink key={chapter.id} chapter={chapter} beats={currentBeats}
            available={available} onReplace={replacePlan} />}
          {currentBeats && currentBeats.length > 0 && <div hidden={!adjusting}><StudioCurrentPanelCount key={JSON.stringify([chapter.id, planRevision])} beats={currentBeats} chapterId={chapter.id} chapterTitle={chapter.title}
            onReplace={beats => savePlan(beats, "replace")} /></div>}
          {remaining === 0 && <p className="mt-2 text-sm text-fg-2">{bt("한 작품에 회차를 100개까지 저장할 수 있어요.", "Each project holds up to 100 chapters.")}</p>}
          {chapterNotice && <p role="status" className="mt-2 text-sm text-fg">{chapterNotice}</p>}
          {sequencing && <Suspense fallback={<p role="status">{bt("전개 도구를 여는 중…", "Opening the episode planner…")}</p>}>
            <EpisodeSequence key={chapter.id} sourceId={chapter.id} projectId={projectId} available={remaining} throughEpisode={sequence.throughEpisode}
              source={{ title: chapter.title, body: chapter.body, logline: development.logline, synopsis: development.synopsis, number: nextNumber }}
              canAppend={remaining > 0 && saveState === "saved"} onCancel={() => setSequence(null)} onCreate={appendChapters} />
          </Suspense>}
          {drafting && <Suspense fallback={<p role="status">{bt("초안 도구를 여는 중…", "Opening draft tools…")}</p>}>
            <NextEpisodeDraft key={chapter.id} projectId={projectId}
              source={{ title: chapter.title, body: chapter.body, logline: development.logline, synopsis: development.synopsis, number: nextNumber }}
              onCancel={() => setDrafting(false)} onCreate={appendChapters} />
          </Suspense>}
          {!draftingEpisode && otherPlan && <p className="mt-3 text-sm text-fg-2">
            {bt("이 화의 기존 컷은 일괄 추가에서 제외했어요. 컷 계획에서 연결할 컷을 골라 주세요.", "This episode already has panels. Link them separately instead of adding duplicates.")}
          </p>}
          {!draftingEpisode && waiting.length > 0 && <div className="mt-3 space-y-2 border-s-2 border-accent ps-3 text-sm text-fg">
            <p>{bt("함께 짠 회차 중 컷이 없는 대본만 회차 순서대로 넣어요. 기존 컷과 그림은 그대로예요.",
              "Add only the scripts in this group without panels, in episode order. Existing panels and artwork stay intact.")}</p>
            <details>
              <summary className="min-h-11 cursor-pointer py-3 font-semibold">{bt("추가할 회차와 목표 컷 수", "Episodes and targets to add")}</summary>
              <ol className="max-h-48 overflow-auto [overflow-wrap:anywhere]">
                {waiting.map(item => <li key={item.id}>{displayTitle(item)} · {bt(`${item.targetCutCount}컷`, `${item.targetCutCount} panels`)}</li>)}
              </ol>
            </details>
            <button type="button" disabled={saveState !== "saved" || unsaved.length > 0}
              className={buttonClass({ className: "min-h-11 h-auto whitespace-normal py-2" })} onClick={applySequence}>
              {bt(`${waiting.length}편 · ${waitingPanels}컷을 계획에 추가`, `Add ${waitingPanels} panels for ${waiting.length} episodes`)}
            </button>
            {sequenceError && <p role="alert">{sequenceError}</p>}
          </div>}
          {!draftingEpisode && hasDraftTarget(chapter) && <div className="mt-3 space-y-2 text-sm text-fg">
            {chapter.targetCutCount !== undefined && <p>{chapter.status === "locked"
              ? bt("확정한 회차예요. 목표 컷 수를 바꾸려면 회차 상태를 초안으로 바꿔 주세요.", "Switch this locked episode to draft to save a different target.")
              : !rawPlan.beats.length ? bt("대본을 입력하면 새 목표 컷 수를 저장할 수 있어요.", "Enter the script to save a new panel target.")
              : bt("이 회차의 바뀐 목표 컷 수를 먼저 저장해 주세요.", "Save this episode’s new target first.")}</p>}
            <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })} onClick={() => setAnalysisCount(null)}>
              {chapter.targetCutCount === undefined
                ? bt("대본에서 계산한 컷 수로 되돌리기", "Use the automatic panel count")
                : bt(`저장한 ${chapter.targetCutCount}컷으로 되돌리기`, `Restore saved target of ${chapter.targetCutCount} panels`)}
            </button>
          </div>}
          {!draftingEpisode && nextUnsaved && <div className="mt-3 space-y-2 text-sm text-fg [overflow-wrap:anywhere]">
            <p>{bt(`목표 컷 수를 저장하지 않은 회차가 ${targetsToReview.length}편 있어요.`,
              `Episodes with unsaved panel targets: ${targetsToReview.length}`)}</p>
            <button type="button" className={buttonClass({ variant: "outline", className: "h-auto min-h-11 max-w-full whitespace-normal" })}
              onClick={() => { selectChapter(nextUnsaved.id); requestAnimationFrame(openScriptCount); }}>
              {bt(`목표 확인 · ${titles.get(nextUnsaved.id)}`, `Review target for ${titles.get(nextUnsaved.id)}`)}
            </button>
          </div>}
          {replan?.sequenceId && replan.sequenceId === chapter.sequenceId && undoReplan && <button type="button" onClick={undoReplan}
            className={buttonClass({ variant: "outline", className: "mt-2 min-h-11" })}>
            {bt("여러 화 컷 추가 취소", "Undo group panel addition")}
          </button>}
          <textarea
            readOnly={chapter.status === "locked"}
            className={cn(FIELD, "mt-2 min-h-64 resize-y font-serif leading-7")}
            value={chapter.body}
            ref={scriptRef}
            rows={focused ? 10 : 6}
            aria-label={bt("대본", "Script")}
            maxLength={MAX_STORY_SCRIPT_CHARS}
            onChange={(event) => patchChapter({ body: event.target.value })}
            placeholder={bt("웹소설 본문 또는 웹툰으로 전환할 대본을 붙여 넣으세요.", "Paste the web-novel chapter or script you want to adapt.")}
          />

          <Suspense fallback={null}>
            <SceneOutline key={JSON.stringify([projectId, chapter.id])} body={chapter.body} locked={chapter.status === "locked"}
              onAppend={appendToCurrentChapter} onSelect={(start, end) => {
                scriptRef.current?.focus();
                scriptRef.current?.setSelectionRange(start, end);
              }} />
          </Suspense>
          {selectedCards.length === 2 && (
            <Suspense fallback={<p role="status">연결한 카드를 여는 중…</p>}>
              <MoodboardExcerpt key={JSON.stringify([projectId, chapter.id, ...selectedCards])}
                projectId={projectId} from={selectedCards[0]!} to={selectedCards[1]!} chapter={chapter} onAppend={appendToCurrentChapter} />
            </Suspense>
          )}
          <StoryDetails collapsed label={bt("대본을 새 컷 계획으로 나누기 (선택)", "Split the script into a new panel plan (optional)")}>
          {preferAppend ? <p className="text-sm leading-6 text-fg-2">
            {beforePanel !== null
              ? bt(`기존 ${beforePanel}번째 컷 앞에 이 회차를 넣어요. 다른 회차의 내용은 그대로예요.`,
                `Insert this chapter before panel ${beforePanel}. Other chapters keep their content.`)
              : bt(`‘기존 계획 뒤에 추가’를 누르면 앞의 ${currentPanelCount}컷을 그대로 두고 이 회차만 이어 붙여요.`,
              `Append to current plan keeps your first ${currentPanelCount} panels and adds this chapter after them.`)}
          </p> : focused ? <p className="text-sm leading-6 text-fg-2">{bt(`현재 ${currentPanelCount}컷은 그대로 유지돼요. 아래 ${plan.estimatedPanels}컷은 대본을 다시 분석한 제안이며, 교체를 확인하기 전에는 적용되지 않아요.`, `Your current ${currentPanelCount} panels stay unchanged. The ${plan.estimatedPanels} panels below are a new analysis and are not applied until you confirm replacement.`)}</p> : null}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [bt("원문", "Source"), formatNumber(chapter.body.length)],
              [bt("장면", "Scenes"), plan.scenes.length],
              [bt("스토리 비트", "Story beats"), plan.beats.length],
              [focused ? bt("새 분석의 예상 컷", "New estimated panels") : bt("예상 컷", "Est. panels"), plan.estimatedPanels],
            ].map(([label, value]) => (
              <div key={String(label)} className="border-s-2 border-line-strong ps-3">
                <p className="text-xs font-bold text-fg-3">{label}</p>
                <b className="mt-1 block text-lg text-fg">{value}</b>
              </div>
            ))}
          </div>

          {rawPlan.beats.length > 0 && <div className="mt-4">
            <StudioStoryPanelCount inputRef={scriptCountRef} label={bt("이 대본으로 만들 컷 수", "Panels for this script")} count={target}
              beats={rawPlan.beats} preview={preview}
              onChange={setAnalysisCount} />
            {chapter.status !== "locked" && <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={buttonClass({ variant: "outline", className: "min-h-11" })}
                disabled={!complete || !preview || Number(target) === chapter.targetCutCount || saveState !== "saved"}
                onClick={() => savePanelTarget(Number(target))}>
                {bt("목표 컷 수 저장", "Save panel target")}
              </button>
              {!chapter.sequenceId && chapter.targetCutCount !== undefined && !hasDraftTarget(chapter) && <button type="button"
                className={buttonClass({ variant: "outline", className: "min-h-11" })}
                disabled={saveState !== "saved"} onClick={() => savePanelTarget(undefined)}>
                {bt("자동 계산으로 저장", "Save automatic count")}
              </button>}
            </div>}
            {targetError && <p role="alert" className="mt-2 text-sm text-bad">{targetError}</p>}
          </div>}
          {!complete && <p role="alert" className="mt-2 text-sm text-fg">
            {bt("대본 뒷부분이 컷 계획에서 빠져요. 대본을 나눈 뒤 다시 시도해 주세요.",
              "The entire script does not fit the panel plan. Split the script before applying it.")}
          </p>}
          {plan.warnings.length > 0 ? (
            <p className="mt-3 text-xs leading-5 text-warning">
              {bt("자동 변환 확인 항목", "Adaptation review")}: {Array.from(new Set(plan.warnings.map((warning) => adaptationWarningText(warning, bt)))).slice(0, 5).join(" ")}
            </p>
          ) : null}
          {notice ? <p role="status" className="mt-3 rounded-xl border border-success/30 bg-success-soft/15 px-3 py-2 text-xs font-semibold text-success">{notice}</p> : null}

          {confirmation && !pending && <p role="status" className="mt-2 text-sm text-fg">
            {bt("확인하는 동안 컷 계획이 바뀌었어요. 최신 내용을 확인하고 다시 선택해 주세요.",
              "The panel plan changed. Review the latest edits and choose the action again.")}
          </p>}
          <StudioScriptPlanActions current={currentPanelCount} chapterCount={chapterCount} target={complete && preview ? plan.beats.length : null}
            insertBefore={beforePanel} available={available.length} focused={focused} preferAppend={preferAppend} pending={pending} setPending={setPending}
            onApply={apply} onUndo={replan?.sequenceId ? undefined : undoReplan} onExport={exportWriterRoom} />
          </StoryDetails>
        </div>
      </div>
    </section>
    {children?.({
      chapter,
      titles,
      addPanel: beat => {
        if (!currentBeats) return false;
        const panel = { ...beat, ...panelSourceForChapter(chapter), order: insertAt };
        return replacePlan(insertStudioPanels(currentBeats, [panel], insertAt));
      },
    })}
  </>;
}
