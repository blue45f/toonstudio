import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { drawingStyleRecipeSchema, type DrawingStyleRecipe } from "../../ai/studio-drawing-style-model";
import type { createDrawingStyleLibrary, SavedDrawingStyle } from "../../ai/studio-drawing-style-library";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyImageFingerprint } from "./story-image-generation";
import { storyDocumentContentKey } from "./story-document-validation";
import { storyImageText as t } from "./story-image-copy";
import { storyStyleAnalyzer, storyStyleAnalysisFingerprint, type StoryStyleAnalyzer } from "./story-style-analysis";
import { applyStoryStyleRecipe, type StoryStyleAnalysisReceipt, type StoryStyleDocumentChange } from "./story-style-recipe";

type Library = ReturnType<typeof createDrawingStyleLibrary>;
type AcquireLibrary = (ownerId: string | null, retry?: boolean) => Promise<Library>;
const acquireLibrary: AcquireLibrary = async (ownerId, retry) => (await import("../../ai/studio-drawing-style-library")).getScopedDrawingStyleLibrary(ownerId, retry);
interface Preview {
  readonly recipe: DrawingStyleRecipe;
  readonly origin: "analysis" | "library";
  readonly receipt?: StoryStyleAnalysisReceipt;
  readonly boundary: string;
  readonly styleFingerprint: string;
}
interface Input {
  readonly document: PlotrDocumentState;
  readonly actorId: string | null;
  readonly authRevision: number;
  readonly revision: number;
  readonly language: "ko" | "en";
  readonly disabled?: boolean;
  readonly onChange: StoryStyleDocumentChange;
  readonly readCurrent?: () => PlotrDocumentState;
  readonly analyzer?: StoryStyleAnalyzer;
  readonly library?: AcquireLibrary;
}
const boundaryOf = (input: Pick<Input, "actorId" | "authRevision" | "revision" | "document">) => JSON.stringify([input.actorId, input.authRevision, input.document.projectId, input.revision]);
function failure(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : "";
  if (message === "style-name-in-use") return t("같은 이름의 화풍이 있어요. 이름을 바꿔 사본으로 저장해 주세요.", "A style already has this name. Choose another name to save a copy.");
  if (message === "style-library-full") return t("개인 화풍 보관함은 200개까지 저장할 수 있어요.", "The personal style library holds up to 200 entries.");
  if (message.startsWith("style-")) return t("화풍 보관함을 읽거나 저장하지 못했어요. 분석 미리보기는 유지했으니 저장 상태를 다시 확인해 주세요.", "The style library could not be read or saved. The analysis preview was retained; check the saved state again.");
  return message || t("화풍 작업을 완료하지 못했어요.", "The style operation could not be completed.");
}

export function useStoryStyleRecipe(input: Input) {
  const latest = useRef(input); latest.current = input;
  const boundary = boundaryOf(input);
  const mounted = useRef(false);
  const active = useRef<{ controller: AbortController; boundary: string; kind: "analysis" | "apply" | "save" } | null>(null);
  const [operation, setOperation] = useState<{ boundary: string; kind: "analysis" | "apply" | "save" } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState<{ boundary: string; error: boolean; text: string } | null>(null);
  const [libraryState, setLibraryState] = useState<{ boundary: string; entries: readonly SavedDrawingStyle[]; phase: "loading" | "ready" | "failed"; error?: string }>({ boundary, entries: [], phase: "loading" });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const readDocument = useCallback(() => latest.current.readCurrent?.() ?? latest.current.document, []);
  const contextCurrent = useCallback((expected: string) => mounted.current && boundaryOf(latest.current) === expected
    && getAuthUserId() === latest.current.actorId && getAuthSessionRevision() === latest.current.authRevision && getUserAiSnapshot().revision === latest.current.revision
    && readDocument().projectId === latest.current.document.projectId && !latest.current.disabled, [readDocument]);
  const cancel = useCallback(() => {
    const pending = active.current;
    if (!pending) return;
    active.current = null; pending.controller.abort(); setOperation(null);
    if (mounted.current && boundaryOf(latest.current) === pending.boundary) setMessage({ boundary: pending.boundary, error: false,
      text: pending.kind === "analysis"
        ? t("화풍 분석을 중단했어요. 이미 전송한 분석은 공급자 사용량에 포함될 수 있어요.", "Style analysis stopped. An analysis already sent may count toward provider usage.")
        : t("화풍 작업을 중단했어요. 이미 완료된 저장은 원고와 보관함을 다시 읽어 확인해 주세요.", "The style operation stopped. Check the artwork and reload the library for any save already completed.") });
  }, []);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.controller.abort(); active.current = null; };
  }, [boundary]);
  useLayoutEffect(() => { if (input.disabled) cancel(); }, [input.disabled, cancel]);
  useEffect(() => {
    let cancelled = false;
    const owner = input.actorId; const authRevision = input.authRevision; const loadBoundary = boundary;
    setLibraryState({ boundary: loadBoundary, entries: [], phase: "loading" });
    const library = input.library ?? acquireLibrary;
    void library(owner, loadAttempt > 0).then((store) => store.list()).then((entries) => {
      if (!cancelled && mounted.current && getAuthUserId() === owner && getAuthSessionRevision() === authRevision && boundaryOf(latest.current) === loadBoundary) setLibraryState({ boundary: loadBoundary, entries, phase: "ready" });
    }).catch((cause: unknown) => {
      if (!cancelled && mounted.current && getAuthUserId() === owner && getAuthSessionRevision() === authRevision && boundaryOf(latest.current) === loadBoundary) setLibraryState({ boundary: loadBoundary, entries: [], phase: "failed", error: failure(cause) });
    });
    return () => { cancelled = true; };
  }, [boundary, input.actorId, input.authRevision, input.library, loadAttempt]);

  const start = useCallback((kind: "analysis" | "apply" | "save") => {
    const scope = boundaryOf(latest.current);
    if (active.current || !contextCurrent(scope)) return null;
    const pending = { controller: new AbortController(), boundary: scope, kind };
    active.current = pending; setOperation({ boundary: scope, kind }); setMessage(null);
    return pending;
  }, [contextCurrent]);
  const finish = useCallback((pending: NonNullable<typeof active.current>, cause?: unknown) => {
    if (active.current !== pending) return;
    active.current = null;
    if (mounted.current && boundaryOf(latest.current) === pending.boundary) {
      setOperation(null);
      if (cause !== undefined && !pending.controller.signal.aborted) setMessage({ boundary: pending.boundary, error: true, text: failure(cause) });
    }
  }, []);
  const analyze = useCallback(async (routeId: string, consentConfirmed: boolean) => {
    const pending = start("analysis"); if (!pending) return;
    const initial = readDocument(); const settings = latest.current;
    const styleFingerprint = storyImageFingerprint(initial.artStyle);
    const request = { references: [...(initial.artStyle.referenceImages ?? [])], actorId: settings.actorId, authRevision: settings.authRevision, revision: settings.revision, routeId, consentConfirmed, language: settings.language };
    try {
      const result = await (settings.analyzer ?? storyStyleAnalyzer).analyze(request, pending.controller.signal);
      if (active.current !== pending || pending.controller.signal.aborted || !contextCurrent(pending.boundary)) return;
      if (styleFingerprint !== storyImageFingerprint(readDocument().artStyle) || result.inputFingerprint !== storyStyleAnalysisFingerprint(request)) {
        throw new Error(t("분석 중 화풍 입력이 바뀌었어요. 이전 결과를 적용하지 않았어요.", "The style input changed during analysis. The old result was not applied."));
      }
      const recipe = drawingStyleRecipeSchema.parse(result.recipe);
      setPreview({ recipe, origin: "analysis", receipt: result, boundary: pending.boundary, styleFingerprint });
      setMessage({ boundary: pending.boundary, error: false, text: t("분석한 특징을 확인해 주세요. 적용 버튼을 누르기 전까지 원고는 그대로예요.", "Review the analyzed traits. The artwork stays unchanged until you apply them.") });
      finish(pending);
    } catch (cause) { finish(pending, cause); }
    finally { finish(pending); }
  }, [contextCurrent, finish, readDocument, start]);

  const visibleStyleFingerprint = useMemo(() => storyImageFingerprint(input.document.artStyle), [input.document.artStyle]);
  const visiblePreview = preview?.boundary === boundary && preview.styleFingerprint === visibleStyleFingerprint ? preview : null;
  const selectSaved = useCallback((entry: SavedDrawingStyle) => {
    const scope = boundaryOf(latest.current);
    if (active.current || !contextCurrent(scope)) return;
    const recipe = drawingStyleRecipeSchema.parse(entry.recipe);
    setPreview({ recipe, origin: "library", boundary: scope, styleFingerprint: storyImageFingerprint(readDocument().artStyle) });
    setMessage({ boundary: scope, error: false, text: t("특징 설명만 불러왔어요. 참조 이미지는 포함하지 않으며 현재 프로젝트 참조는 유지해요. 적용 여부를 선택해 주세요.", "Only the trait recipe was loaded. It contains no reference images; current project references stay in place. Choose whether to apply it.") });
  }, [contextCurrent, readDocument]);
  const changeName = useCallback((name: string) => setPreview((current) => current?.boundary === boundaryOf(latest.current) ? { ...current, recipe: { ...current.recipe, name } } : current), []);
  const actOnPreview = async (kind: "save" | "apply") => {
    if (!visiblePreview) return;
    const pending = start(kind); if (!pending) return;
    const snapshot = visiblePreview;
    const unchanged = () => active.current === pending && !pending.controller.signal.aborted && contextCurrent(pending.boundary)
      && storyImageFingerprint(readDocument().artStyle) === snapshot.styleFingerprint;
    try {
      const recipe = drawingStyleRecipeSchema.parse(snapshot.recipe);
      if (!unchanged()) throw new Error(t("화풍 입력이 바뀌었어요. 미리보기를 다시 준비해 주세요.", "The style input changed. Prepare the preview again."));
      if (kind === "save") {
        const store = await (latest.current.library ?? acquireLibrary)(latest.current.actorId);
        if (!unchanged()) return;
        const result = await store.save(recipe, undefined, { signal: pending.controller.signal, isCurrent: unchanged });
        if (!unchanged()) return;
        setLibraryState({ boundary: pending.boundary, entries: result.entries, phase: "ready" });
        setMessage({ boundary: pending.boundary, error: false, text: t("이 계정의 기기 보관함에 특징 설명만 저장했어요. 다른 프로젝트에서도 가져올 수 있어요.", "The trait recipe was saved to this account's device library. Other projects can import it.") });
      } else {
        const before = readDocument(); const beforeKey = storyDocumentContentKey(before);
        const next = applyStoryStyleRecipe(before, recipe);
        const guard = () => unchanged() && storyDocumentContentKey(readDocument()) === beforeKey;
        const accepted = await latest.current.onChange(next, guard);
        if (accepted === false) throw new Error(t("화풍 변경을 원고에 저장하지 못했어요. 분석 미리보기는 유지했어요.", "The style change could not be saved to the artwork. The analysis preview was retained."));
        if (active.current !== pending || pending.controller.signal.aborted || !contextCurrent(pending.boundary)) return;
        setPreview({ ...snapshot, recipe, styleFingerprint: storyImageFingerprint(next.artStyle) });
        setMessage({ boundary: pending.boundary, error: false, text: t("작품의 이후 생성에 화풍 특징을 적용했어요. 기존 그림을 바꾸려면 화풍 변경을 따로 실행해 주세요.", "The traits now guide future generation in this project. Restyle existing images separately.") });
      }
      finish(pending);
    } catch (cause) { finish(pending, cause); }
    finally { finish(pending); }
  };
  return {
    preview: visiblePreview,
    busy: operation?.boundary === boundary ? operation.kind : null,
    message: message?.boundary === boundary ? message : null,
    library: libraryState.boundary === boundary ? libraryState : { boundary, entries: [], phase: "loading" as const },
    analyze, cancel, selectSaved, changeName,
    apply: () => actOnPreview("apply"), save: () => actOnPreview("save"), reloadLibrary: () => setLoadAttempt((attempt) => attempt + 1),
  };
}
