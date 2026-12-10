import { Download, Save, Scissors, Upload } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";

import {
  addTgConceptInstance, buildTgToTdExportPackage,
  exportTgStoryDocument, generateTgPlotSuggestionAndQuestions, recommendTgConceptValue,
  resetTgSplitCutDescription, splitTgStoryIntoCuts, TG_CONCEPT_FIELD_SPECS,
  TG_STARTER_PROMPT_SAMPLES, TG_SUPPORTED_FONTS, updateTgSplitCutDescription,
  type TgAgentCategory, type TgConceptEntryInstance, type TgFileType, type TgToTdExportPackage,
} from "./story-cut-splitter-suite";
import { STORY_BACKUP_MAX_BYTES, serializeStoryCuts, type StoryConversationIntent, type StoryConversationTurn } from "./story-workspace-document";
import { createPortableStoryBackup } from "./story-workspace-backup";
import { StudioStoryCover } from "./StudioStoryCover";
import { StudioStoryConversation } from "./StudioStoryConversation";
import { StudioStoryPublication } from "./StudioStoryPublication";
import { STORY_FIELD_CLASS as fieldClass, STORY_BUTTON_CLASS as buttonClass, STORY_PRIMARY_CLASS as primaryClass } from "./story-workspace-ui";
import { useStoryPublication, type StorySavedWork } from "./useStoryPublication";
import { useStoryWorkspace } from "./useStoryWorkspace";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useT } from "@/shared/lib/i18n";

export interface StoryGenerationRequest {
  readonly prompt: string;
  readonly agentCategory: TgAgentCategory;
  readonly concepts: readonly TgConceptEntryInstance[];
  readonly canvasText: string;
  readonly signal: AbortSignal;
  readonly intent?: StoryConversationIntent;
  readonly conversation?: readonly StoryConversationTurn[];
}

export interface StudioStoryWorkspaceProps {
  readonly workspaceId?: string;
  readonly scriptInput?: string;
  readonly onApplyScript?: (nextScript: string) => void;
  readonly onOpenScenes?: (story: TgToTdExportPackage) => boolean | Promise<boolean>;
  readonly onGenerateStory?: (request: StoryGenerationRequest) => Promise<string>;
  readonly onTextChange?: (text: string) => void;
  readonly actorId?: string | null;
  readonly authReady?: boolean;
  readonly workId?: string;
  readonly remixWorkId?: string;
  readonly onWorkSaved?: (work: StorySavedWork) => void;
}

const exportFormats: readonly TgFileType[] = ["PDF", "Docx", "Html", "Txt"];

async function downloadFile(content: Uint8Array | string, mimeType: string, fileName: string, canDownload: () => boolean): Promise<boolean> {
  if (!canDownload()) return false;
  const { downloadBlob } = await import("../export/studio-export");
  if (!canDownload()) return false;
  const bytes = typeof content === "string" ? content : new Uint8Array(content);
  downloadBlob(new Blob([bytes], { type: mimeType }), fileName);
  return true;
}

async function generateStory(request: StoryGenerationRequest): Promise<string> {
  const { generateStoryWorkspaceText } = await import("./story-workspace-ai");
  return generateStoryWorkspaceText(request);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 프로젝트가 바뀌면 별도 상태를 읽는다. 임시 작업은 같은 탭 안에서만 유지한다. */
export function StudioStoryWorkspace(props: StudioStoryWorkspaceProps): ReactElement {
  const session = useSession();
  const authReady = props.authReady ?? (props.actorId === undefined ? session.ready : true);
  const actorId = props.actorId === undefined ? session.data?.user?.id ?? null : props.actorId;
  const key = JSON.stringify([props.workspaceId?.trim() || "session", actorId, props.workId, props.remixWorkId]);
  return <StoryWorkspaceContent key={key} {...props} actorId={actorId} authReady={authReady} />;
}

function StoryWorkspaceContent({ workspaceId, scriptInput = "", onApplyScript, onOpenScenes, onGenerateStory = generateStory, onTextChange,
  actorId = null, authReady = false, workId, remixWorkId, onWorkSaved }: StudioStoryWorkspaceProps): ReactElement {
  const t = useT();
  const id = useId();
  const workspace = useStoryWorkspace(workspaceId, scriptInput);
  const { document: story, update } = workspace;
  const publication = useStoryPublication({ workspace, actorId, authReady, workId, remixWorkId, onWorkSaved });
  const [fileType, setFileType] = useState<TgFileType>("Html");
  const [busy, setBusy] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const transferInFlight = useRef(false);
  const lifetime = useRef({ active: true, epoch: 0 });
  const importSequence = useRef(0);
  const latestDocument = useRef(story);
  latestDocument.current = story;
  const latestGeneration = useRef(workspace.generation);
  latestGeneration.current = workspace.generation;
  const [notice, setNotice] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  const staleCuts = story.canvasText !== story.splitSourceText;
  const scenePackage = useMemo(() => buildTgToTdExportPackage(story.id, story.title, story.cuts), [story.id, story.title, story.cuts]);
  const localIdea = useMemo(() => generateTgPlotSuggestionAndQuestions(story.agentCategory, story.canvasText, story.concepts), [story.agentCategory, story.canvasText, story.concepts]);
  const canTransfer = story.cuts.length > 0 && !staleCuts;

  useEffect(() => { onTextChange?.(story.canvasText); }, [onTextChange, story.canvasText]);
  useEffect(() => {
    const activeLifetime = lifetime.current;
    activeLifetime.active = true;
    activeLifetime.epoch += 1;
    return () => {
      activeLifetime.active = false;
      activeLifetime.epoch += 1;
    };
  }, []);

  const captureOperationScope = () => {
    const epoch = lifetime.current.epoch;
    const documentId = story.id;
    const documentGeneration = workspace.generation;
    const isCurrent = () => lifetime.current.active && lifetime.current.epoch === epoch;
    return { isCurrent, isDocumentCurrent: () => isCurrent() && latestDocument.current.id === documentId && latestGeneration.current === documentGeneration };
  };

  const showFailure = (error: unknown) => setNotice({ error: true, text: describeError(error) });

  const exportDocument = async () => {
    const scope = captureOperationScope();
    setBusy(true);
    setNotice(null);
    try {
      const file = await exportTgStoryDocument(story.title, story.canvasText, fileType, story.font);
      if (await downloadFile(file.content, file.mimeType, file.fileName, scope.isDocumentCurrent)) {
        setNotice({ error: false, text: t("studio.story.downloadStarted", { file: file.fileName }, "{file} 다운로드를 시작했습니다.") });
      }
    } catch (error) { if (scope.isDocumentCurrent()) showFailure(error); }
    finally { if (scope.isCurrent()) setBusy(false); }
  };

  const backupDocument = async () => {
    const scope = captureOperationScope();
    setNotice(null);
    try {
      const raw = await createPortableStoryBackup(story, scope.isDocumentCurrent);
      if (raw && await downloadFile(raw, "application/json;charset=utf-8", "story.toonstory.json", scope.isDocumentCurrent)) {
        setNotice({ error: false, text: t("studio.story.backupStarted", "본문·표지·설정·편집한 컷·대화·본문 버전이 담긴 백업 다운로드를 시작했습니다.") });
      }
    } catch (error) { if (scope.isDocumentCurrent()) showFailure(error); }
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const sequence = ++importSequence.current;
    const scope = captureOperationScope();
    const expectedDocument = story;
    const isLatest = () => scope.isCurrent() && importSequence.current === sequence;
    setNotice(null);
    try {
      if (file.size > STORY_BACKUP_MAX_BYTES) throw new Error(t("studio.story.largeBackup", "8MB 이하의 스토리 백업을 선택해 주세요."));
      const raw = await file.text();
      if (!isLatest()) return;
      if (latestDocument.current !== expectedDocument) {
        throw new Error(t("studio.story.importChanged", "백업을 읽는 동안 본문이나 설정이 바뀌었습니다. 현재 편집을 보존했습니다. 백업을 다시 선택해 주세요."));
      }
      workspace.importDocument(raw);
      setNotice({ error: false, text: t("studio.story.imported", "백업을 불러왔습니다. 본문과 편집한 컷을 확인해 주세요.") });
    } catch (error) { if (isLatest()) showFailure(error); }
  };

  const addConcept = (fieldId: string) => {
    const result = addTgConceptInstance(story.concepts, { fieldId, inputText: "" });
    if (result.added) update({ concepts: [...result.entries] });
  };

  const transfer = async (destination: "script" | "scenes") => {
    if (!canTransfer || transferInFlight.current) return;
    const scope = captureOperationScope();
    transferInFlight.current = true;
    setTransferring(true);
    setNotice(null);
    try {
      if (destination === "script" && onApplyScript) {
        onApplyScript(serializeStoryCuts(story.cuts));
        if (scope.isDocumentCurrent()) setNotice({ error: false, text: t("studio.story.appliedScript", "편집한 컷을 콘티 대본에 적용했습니다.") });
      } else if (destination === "scenes" && onOpenScenes) {
        const accepted = await onOpenScenes(scenePackage);
        if (!scope.isDocumentCurrent()) return;
        if (!accepted) throw new Error(t("studio.story.sceneTransferRejected", "스토리보드에 컷을 추가하지 못했습니다. 문서의 편집 권한과 잠금 상태를 확인해 주세요. 원문과 컷 편집은 보존했습니다."));
        setNotice({ error: false, text: t("studio.story.openedScenes", "편집한 컷으로 스토리보드를 만들었습니다.") });
      }
    } catch (error) { if (scope.isDocumentCurrent()) showFailure(error); }
    finally {
      transferInFlight.current = false;
      if (scope.isCurrent()) setTransferring(false);
    }
  };

  if (publication.entryState !== "ready") return <div className="flex min-w-0 flex-col gap-3 [word-break:keep-all]" data-testid="tooning-pillar-tg">
    <StudioStoryPublication publication={publication} actorId={actorId} authReady={authReady} provenance={story.provenance} onProvenanceChange={(provenance) => update({ provenance })} />
    <button type="button" className={buttonClass} onClick={() => { void backupDocument(); }}>{t("studio.story.backup", "스토리 백업")}</button>
    {notice && <p role={notice.error ? "alert" : "status"}>{notice.text}</p>}
  </div>;

  return (
    <div className="flex min-w-0 flex-col gap-3 [word-break:keep-all]" data-testid="tooning-pillar-tg">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-48 flex-1" htmlFor={`${id}-title`}>
          {t("studio.story.title", "작품 제목")}
          <input id={`${id}-title`} className={fieldClass} maxLength={120} value={story.title} onChange={(event) => update({ title: event.target.value })} />
        </label>
        <label htmlFor={`${id}-mode`}>
          {t("studio.story.mode", "작품 형식")}
          <select id={`${id}-mode`} className={fieldClass} value={story.agentCategory} onChange={(event) => {
            const value = event.target.value;
            if (value === "webtoon" || value === "novel" || value === "movie") update({ agentCategory: value });
          }}>
            <option value="webtoon">{t("studio.story.webtoon", "웹툰")}</option>
            <option value="novel">{t("studio.story.novel", "웹소설")}</option>
            <option value="movie">{t("studio.story.movie", "영화 시나리오")}</option>
          </select>
        </label>
        <button type="button" className={buttonClass} disabled={!workspace.key || workspace.blocked} onClick={() => workspace.saveNow()}>
          <Save size={13} aria-hidden />{t("studio.story.save", "지금 저장")}
        </button>
      </div>
      <p className="text-xs text-fg-3" role="status">
        {!workspace.key ? t("studio.story.sessionOnly", "임시 작업입니다. 다시 열려면 스토리 백업을 다운로드하세요.")
          : workspace.blocked ? t("studio.story.saveBlocked", "자동 저장이 중지되었습니다. 기존 저장 내용을 보존하고 있습니다.")
            : workspace.dirty ? t("studio.story.savePending", "이 브라우저에 자동 저장 대기 중…")
              : t("studio.story.saved", "이 브라우저에 저장됨")}
      </p>
      {workspace.blocked && (
        <div className="rounded border border-line p-2" role="alert">
          <p>{workspace.error}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {workspace.recoveryRaw !== null && <button type="button" className={buttonClass} onClick={() => {
              const scope = captureOperationScope();
              void downloadFile(workspace.recoveryRaw ?? "", "text/plain;charset=utf-8", "story-recovery.txt", scope.isDocumentCurrent)
                .catch((error: unknown) => { if (scope.isDocumentCurrent()) showFailure(error); });
            }}>{t("studio.story.downloadRecovery", "기존 저장 원본 다운로드")}</button>}
            <button type="button" className={buttonClass} onClick={() => workspace.recoverStorage()}>{t("studio.story.recoverStorage", "기존 원본을 별도 보존하고 현재 문서 저장")}</button>
          </div>
        </div>
      )}
      {!workspace.blocked && workspace.error && <p role="alert" className="text-danger">{workspace.error}</p>}

      <StudioStoryCover key={`${story.id}:${workspace.generation}:cover`} story={story} onUpdate={update} />
      <StudioStoryPublication key={`${story.id}:${workspace.generation}:publication`} publication={publication} actorId={actorId} authReady={authReady} provenance={story.provenance} onProvenanceChange={(provenance) => update({ provenance })} />
      {story.remixSource && <p className="rounded border border-line p-2">
        {t("studio.story.remixSource", { title: story.remixSource.title, author: story.remixSource.authorName }, "참조한 원작: {title} · {author}")}
      </p>}

      <details className="rounded-lg border border-line p-2">
        <summary className="min-h-11 cursor-pointer font-semibold">{t("studio.story.details", "이야기 설정과 생성 요청")}</summary>
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex flex-wrap gap-1">
            {TG_CONCEPT_FIELD_SPECS.map((field) => (
              <button key={field.id} type="button" className={buttonClass} onClick={() => addConcept(field.id)} disabled={story.concepts.filter((item) => item.fieldId === field.id).length >= field.maxConceptAddCnt}>
                + {t(`studio.story.concept.${field.id}`, field.labelKo)}
              </button>
            ))}
          </div>
          {story.concepts.map((concept) => {
            const field = TG_CONCEPT_FIELD_SPECS.find((item) => item.id === concept.fieldId);
            const label = t(`studio.story.concept.${concept.fieldId}`, field?.labelKo ?? concept.fieldId);
            const edit = (patch: Partial<TgConceptEntryInstance>) => update({ concepts: story.concepts.map((item) => item.instanceId === concept.instanceId ? { ...item, ...patch } : item) });
            return (
              <div key={concept.instanceId} className="flex flex-col gap-1 rounded border border-line p-2">
                <label htmlFor={`${id}-${concept.instanceId}`} className="font-semibold">{label}</label>
                {field?.dropdownOptions && <select className={fieldClass} aria-label={t("studio.story.conceptChoice", { label }, "{label} 유형")} value={concept.selectedOption ?? ""} onChange={(event) => edit({ selectedOption: event.target.value })}>
                  <option value="">{t("studio.story.choose", "직접 설정")}</option>
                  {field.dropdownOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>}
                <textarea id={`${id}-${concept.instanceId}`} className={fieldClass} rows={2} value={concept.inputText} onChange={(event) => edit({ inputText: event.target.value })} />
                <div className="flex gap-1">
                  <button type="button" className={buttonClass} onClick={() => edit({ inputText: recommendTgConceptValue(concept.fieldId, concept.genderHint, story.concepts.length) })}>{t("studio.story.ideaExample", "예시 넣기")}</button>
                  <button type="button" className={buttonClass} onClick={() => update({ concepts: story.concepts.filter((item) => item.instanceId !== concept.instanceId) })}>{t("studio.story.removeDetail", "설정 삭제")}</button>
                </div>
              </div>
            );
          })}
          <label htmlFor={`${id}-prompt`}>{t("studio.story.prompt", "생성 요청")}</label>
          <textarea id={`${id}-prompt`} className={fieldClass} rows={3} maxLength={6000} value={story.prompt} onChange={(event) => update({ prompt: event.target.value })} />
          <div className="flex flex-wrap gap-1">
            {TG_STARTER_PROMPT_SAMPLES.filter((sample) => sample.agentCategory === story.agentCategory).map((sample) => <button key={sample.id} type="button" className={buttonClass} onClick={() => update({ prompt: sample.promptText })}>{t("studio.story.sample", { title: sample.titleKo }, "예시: {title}")}</button>)}
          </div>
          <StudioStoryConversation key={`${story.id}:${workspace.generation}:conversation`} story={story} onUpdate={update} onGenerate={onGenerateStory} />
          <p className="rounded bg-accent-soft/30 p-2"><strong>{t("studio.story.localIdea", "로컬 전개 아이디어: ")}</strong>{localIdea.plotSuggestion}</p>
        </div>
      </details>

      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`${id}-body`} className="font-semibold">{t("studio.story.body", "스토리 본문")}</label>
        <span className="text-fg-3">{t("studio.story.characters", { count: story.canvasText.length }, "{count}자")}</span>
      </div>
      <textarea id={`${id}-body`} className={`${fieldClass} min-h-48 resize-y`} rows={10} value={story.canvasText} style={{ fontFamily: `'${story.font}', sans-serif` }} onChange={(event) => update({ canvasText: event.target.value })} />
      <div className="flex flex-wrap gap-1">
        {scriptInput.trim() && scriptInput !== story.canvasText && <button type="button" className={buttonClass} onClick={() => update({ canvasText: scriptInput })}>{t("studio.story.importScript", "현재 콘티 대본을 본문으로 가져오기")}</button>}
        <button type="button" className={primaryClass} onClick={() => update({ cuts: [...splitTgStoryIntoCuts(story.canvasText).cuts], splitSourceText: story.canvasText })}>
          <Scissors size={13} aria-hidden />{story.cuts.some((cut) => cut.isModified) ? t("studio.story.resplitReplaces", "본문에서 다시 분할 · 컷 편집 대체") : t("studio.story.resplit", "본문에서 컷 분할")}
        </button>
        <button type="button" className={buttonClass} disabled={!story.cuts.length} onClick={() => {
          const text = serializeStoryCuts(story.cuts);
          update({ canvasText: text, splitSourceText: text });
        }}>{t("studio.story.applyCutsToBody", "편집한 컷을 본문에 반영")}</button>
      </div>
      {staleCuts && <p role="status" className="rounded border border-accent/40 p-2 text-accent">{t("studio.story.staleCuts", "본문이 변경되었습니다. 이전 컷 편집은 보존했습니다. 본문에서 다시 분할하거나 편집한 컷을 본문에 반영한 뒤 전달해 주세요.")}</p>}
      <section aria-label={t("studio.story.cuts", "컷 편집")} className="flex flex-col gap-2 rounded-lg border border-line p-2">
        <p className="font-semibold">{t("studio.story.cutCount", { count: story.cuts.length }, "{count}개 컷 · 본문에서 ----- 또는 빈 줄로 구분")}</p>
        {story.cuts.map((cut) => <div key={cut.cutIndex} className="flex flex-wrap items-start gap-1">
          <label htmlFor={`${id}-cut-${cut.cutIndex}`} className="min-w-10 py-1 font-mono">{cut.markerCode}</label>
          <textarea id={`${id}-cut-${cut.cutIndex}`} aria-label={`${cut.markerCode} ${t("studio.story.editCut", "컷 지문 편집")}`} rows={2} className={`${fieldClass} min-w-40 flex-1`} value={cut.description} onChange={(event) => update({ cuts: [...updateTgSplitCutDescription(story.cuts, cut.cutIndex, event.target.value)] })} />
          {cut.isModified && <button type="button" className={buttonClass} onClick={() => update({ cuts: [...resetTgSplitCutDescription(story.cuts, cut.cutIndex)] })}>{t("studio.story.resetCut", "원복")}</button>}
        </div>)}
        <div className="flex flex-wrap gap-1">
          {onApplyScript && <button type="button" data-testid="tg-apply-split-cuts-to-storyboard-btn" disabled={!canTransfer || transferring} className={primaryClass} onClick={() => { void transfer("script"); }}>{t("studio.story.applyToScript", "편집한 컷을 콘티 대본에 적용")}</button>}
          {onOpenScenes && <button type="button" className={primaryClass} disabled={!canTransfer || transferring} onClick={() => { void transfer("scenes"); }}>{t("studio.story.openScenes", "스토리보드 컷 만들기")}</button>}
        </div>
      </section>

      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line p-2">
        <label htmlFor={`${id}-font`}>{t("studio.story.font", "본문 글꼴")}
          <select id={`${id}-font`} className={fieldClass} value={story.font} onChange={(event) => {
            const font = TG_SUPPORTED_FONTS.find((item) => item === event.target.value);
            if (font) update({ font });
          }}>{TG_SUPPORTED_FONTS.map((font) => <option key={font} value={font}>{font}</option>)}</select>
        </label>
        <label htmlFor={`${id}-format`}>{t("studio.story.exportFormat", "내보내기 형식")}
          <select id={`${id}-format`} className={fieldClass} value={fileType} onChange={(event) => {
            const format = exportFormats.find((item) => item === event.target.value);
            if (format) setFileType(format);
          }}>{exportFormats.map((format) => <option key={format} value={format}>{format}</option>)}</select>
        </label>
        <button type="button" className={primaryClass} disabled={busy || !story.canvasText.trim()} onClick={() => { void exportDocument(); }}><Download size={13} aria-hidden />{busy ? t("studio.story.exporting", "파일 만드는 중…") : t("studio.story.exportBody", "본문 다운로드")}</button>
        <button type="button" className={buttonClass} onClick={() => { void backupDocument(); }}><Download size={13} aria-hidden />{t("studio.story.backup", "스토리 백업")}</button>
        <label className={`${buttonClass} cursor-pointer`}><Upload size={13} aria-hidden />{t("studio.story.openBackup", "백업 열기")}
          <input type="file" accept=".json,.toonstory.json,application/json" className="sr-only" aria-label={t("studio.story.openBackup", "백업 열기")} onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void importFile(file);
          }} />
        </label>
      </div>
      {fileType === "PDF" && <p className="text-fg-3">{t("studio.story.pdfNote", "PDF는 브라우저에 표시되는 글꼴을 페이지 이미지로 저장합니다. 텍스트 선택과 문서 편집이 필요하면 DOCX를 사용하세요.")}</p>}
      {notice && <p role={notice.error ? "alert" : "status"} className={notice.error ? "text-bad" : "text-good"}>{notice.text}</p>}
    </div>
  );
}
