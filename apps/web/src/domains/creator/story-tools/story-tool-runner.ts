import type { StudioServerAiCompletion, StudioServerAiResult } from "../workspace/server-ai-client";
import { buildStoryToolPrompt, normalizeStoryToolInput, StoryToolPromptLimitError, type StoryToolInputIssue, type StoryToolPrompt } from "./story-tool-prompts";
import { StoryToolHistoryError, type LegacyStoryToolEntry, type StoryToolResult } from "./story-tool-history";

export interface StoryToolProblem { readonly ko: string; readonly en: string }
export interface StoryToolRunnerState {
  readonly phase: "idle" | "generating" | "complete" | "error";
  readonly result: StoryToolResult | null;
  readonly draftText: string;
  readonly error: StoryToolProblem | null;
  readonly issues: readonly StoryToolInputIssue[];
  readonly history: readonly StoryToolResult[];
  readonly historyLoading: boolean;
  readonly historySaving: boolean;
  readonly historySaved: boolean;
  readonly historyError: StoryToolProblem | null;
  readonly legacyHistory: readonly LegacyStoryToolEntry[];
  readonly legacyHistoryStatus: "idle" | "loading" | "ready" | "error";
  readonly composeSaving: boolean;
  readonly composeError: StoryToolProblem | null;
}
export interface StoryToolRunnerDependencies {
  readonly isCurrent: () => boolean;
  readonly complete: (system: string, user: string, signal: AbortSignal) => Promise<StudioServerAiResult<StudioServerAiCompletion>>;
  readonly readHistory: (canRead: () => boolean) => Promise<readonly StoryToolResult[]>;
  readonly readLegacyHistory: (canRead: () => boolean) => Promise<readonly LegacyStoryToolEntry[]>;
  readonly appendHistory: (entry: StoryToolResult, canWrite: () => boolean) => Promise<readonly StoryToolResult[]>;
  readonly createComposeHandoff: (entry: StoryToolResult, canWrite: () => boolean) => () => Promise<string>;
  readonly createId: () => string;
  readonly now: () => string;
}

function historyProblem(error: unknown): StoryToolProblem {
  if (error instanceof StoryToolHistoryError && error.code === "invalid") return {
    ko: "기기의 기존 기록을 읽지 못했어요. 이전 기록을 덮어쓰지 않았어요. 결과를 복사해 보관한 뒤 기록 읽기를 다시 시도해 주세요.",
    en: "Existing device history could not be read and was preserved. Copy the result, then retry reading history.",
  };
  if (error instanceof StoryToolHistoryError && error.code === "too-large") return {
    ko: "기록 저장 크기 제한을 넘었어요. 원문은 화면에 유지돼요. 복사하거나 파일로 저장해 주세요.",
    en: "The result exceeds the history storage limit. The full text remains on screen; copy or download it.",
  };
  return {
    ko: "기기 기록 저장소를 확인하지 못했어요. 결과는 화면에 유지돼요. 저장 공간을 확인한 뒤 저장만 다시 시도할 수 있어요.",
    en: "Device history is unavailable. The result remains on screen. Check storage and retry saving without another AI request.",
  };
}

/** 실행·보관·기기 인계를 분리한다. 저장 재시도에서는 모델을 호출하지 않는다. */
export function createStoryToolRunner(deps: StoryToolRunnerDependencies) {
  let disposed = false;
  let operation = 0;
  let historyOperation = 0;
  let legacyHistoryOperation = 0;
  let active: AbortController | null = null;
  let composeHandoff: { id: string; content: string; save: () => Promise<string> } | null = null;
  const listeners = new Set<() => void>();
  let state: StoryToolRunnerState = {
    phase: "idle", result: null, draftText: "", error: null, issues: [], history: [], historyLoading: false,
    historySaving: false, historySaved: false, historyError: null, legacyHistory: [], legacyHistoryStatus: "idle",
    composeSaving: false, composeError: null,
  };
  const current = () => !disposed && deps.isCurrent();
  const update = (patch: Partial<StoryToolRunnerState>) => {
    if (!current()) return;
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const cancel = () => {
    operation += 1;
    active?.abort();
    active = null;
    if (state.phase === "generating") update({ phase: state.result ? "complete" : "idle", error: {
      ko: "생성을 취소했어요. 늦게 도착하는 응답은 반영하지 않아요.",
      en: "Generation was cancelled. Late responses will not be applied.",
    } });
  };
  const saveHistory = async (entry: StoryToolResult) => {
    if (!current()) return;
    const serial = ++historyOperation;
    update({ historySaving: true, historyLoading: false, historyError: null });
    try {
      const history = await deps.appendHistory(entry, current);
      if (serial !== historyOperation || !current()) return;
      update({ history, historySaving: false, historySaved: state.result?.id === entry.id, historyError: null });
    } catch (error) {
      if (serial !== historyOperation || !current()) return;
      update({ historySaving: false, historySaved: false, historyError: historyProblem(error) });
    }
  };
  return {
    activate() { disposed = false; },
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async loadHistory() {
      if (!current()) return;
      const serial = ++historyOperation;
      update({ historyLoading: true, historyError: null });
      try {
        const history = await deps.readHistory(current);
        if (serial === historyOperation) update({ history, historyLoading: false });
      } catch (error) {
        if (serial === historyOperation) update({ historyLoading: false, historyError: historyProblem(error) });
      }
    },
    async loadLegacyHistory() {
      if (!current()) return;
      const serial = ++legacyHistoryOperation;
      update({ legacyHistoryStatus: "loading" });
      try {
        const legacyHistory = await deps.readLegacyHistory(current);
        if (serial === legacyHistoryOperation) update({ legacyHistory, legacyHistoryStatus: "ready" });
      } catch {
        if (serial === legacyHistoryOperation) update({ legacyHistoryStatus: "error" });
      }
    },
    async run(presetId: string, input: unknown) {
      if (!current() || active || state.composeSaving) return;
      const normalized = normalizeStoryToolInput(presetId, input);
      if (!normalized.ok) { update({ issues: normalized.issues, error: null }); return; }
      let prompt: StoryToolPrompt;
      try { prompt = buildStoryToolPrompt(normalized.value); }
      catch (error) {
        update({ phase: "error", issues: [], error: error instanceof StoryToolPromptLimitError ? {
          ko: "AI가 받을 수 있는 요청 크기를 넘었어요. 입력을 직접 줄여 다시 시도해 주세요. 원문은 변경하지 않았어요.",
          en: "The compiled request exceeds the AI input limit. Shorten the source and try again; your text was not changed.",
        } : { ko: "집필 요청을 구성하지 못했어요. 입력 항목을 확인해 주세요.", en: "The writing request could not be compiled. Check the input fields." } });
        return;
      }
      const serial = ++operation;
      const controller = new AbortController();
      active = controller;
      update({ phase: "generating", error: null, issues: [], composeError: null });
      try {
        const response = await deps.complete(prompt.system, prompt.user, controller.signal);
        if (!current() || serial !== operation || controller.signal.aborted) return;
        active = null;
        if (!response.ok) { update({ phase: "error", error: { ko: response.error, en: response.error } }); return; }
        if (!response.data.content.trim()) {
          update({ phase: "error", error: { ko: "AI가 빈 응답을 보냈어요. 입력과 연결 상태를 확인해 주세요.", en: "The AI returned no text. Check the brief and connection." } });
          return;
        }
        const entry: StoryToolResult = {
          id: deps.createId(), createdAt: deps.now(), input: normalized.value,
          content: response.data.content, provider: response.data.provider, model: response.data.model,
          ...(response.data.requestId ? { requestId: response.data.requestId } : {}),
        };
        composeHandoff = null;
        update({ phase: "complete", result: entry, draftText: entry.content, historySaved: false, composeError: null });
        await saveHistory(entry);
      } catch (error) {
        if (!current() || serial !== operation || controller.signal.aborted) return;
        active = null;
        update({ phase: "error", error: { ko: error instanceof Error ? error.message : "생성 요청을 완료하지 못했어요.", en: error instanceof Error ? error.message : "The generation request did not complete." } });
      }
    },
    cancel,
    retryHistorySave() {
      return state.result && !state.historySaving ? saveHistory(state.result) : Promise.resolve();
    },
    selectHistory(id: string) {
      if (!current() || active || state.composeSaving) return;
      const result = state.history.find((entry) => entry.id === id);
      if (!result) return;
      composeHandoff = null;
      update({ result, draftText: result.content, phase: "complete", historySaved: true, error: null, issues: [], composeError: null });
    },
    updateDraftText(draftText: string) {
      if (!current() || !state.result || state.composeSaving || active) return;
      update({ draftText, composeError: null });
    },
    async prepareCompose(): Promise<string | null> {
      const result = state.result;
      if (!current() || !result || active || state.composeSaving) return null;
      const content = state.draftText;
      update({ composeSaving: true, composeError: null });
      const canWrite = () => current() && state.result?.id === result.id && state.draftText === content;
      try {
        if (composeHandoff?.id !== result.id || composeHandoff.content !== content) {
          composeHandoff = { id: result.id, content, save: deps.createComposeHandoff({ ...result, content }, canWrite) };
        }
        const href = await composeHandoff.save();
        if (!canWrite()) return null;
        update({ composeSaving: false });
        return href;
      } catch (error) {
        if (canWrite()) update({ composeSaving: false, composeError: {
          ko: error instanceof Error ? error.message : "새 코믹 대본을 저장하지 못했어요. 원문은 화면에 유지돼요.",
          en: error instanceof Error ? error.message : "The new comic draft was not saved. The full result remains on screen.",
        } });
        return null;
      }
    },
    dispose() { disposed = true; operation += 1; historyOperation += 1; legacyHistoryOperation += 1; active?.abort(); active = null; listeners.clear(); },
  };
}
export type StoryToolRunner = ReturnType<typeof createStoryToolRunner>;
