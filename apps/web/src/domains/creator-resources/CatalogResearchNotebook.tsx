import { ChevronDown, Download, Eye, LayoutGrid, Lightbulb, Save, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { downloadResearchFile } from "./catalog-research-data";
import { dateLocale, researchPromptsEn, tx } from "./catalog-research-text";
import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { resourceStatusText } from "./resource-status-i18n";
import {
  getAuthUserId,
  listeners as authListeners,
  type Session,
} from "@/domains/auth/public/session/auth-session-state";
import { emptyResearchNotebook, parseResearchNotebook, RESEARCH_NOTE_KEY, researchMarkdown, researchNoteStorageKey, researchPrompts, saveResearchNotebook } from "@/shared/lib/catalog-research";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { ResearchNotebook, ResearchSnapshot, ResearchWork } from "@/shared/lib/catalog-research";

/**
 * 소유자 파티션의 저장 노트를 읽는다. 스코프 키가 없으면 레거시 기록을
 * 첫 계정이 claim 한다 — 읽은 자리에서 스코프 키로 옮기고 레거시를
 * 지운다. 게스트는 claim 하지 않는다(학습 기록·마켓 찜과 같은 계약).
 */
function readSaved(ownerKey: string) {
  const key = researchNoteStorageKey(ownerKey);
  try {
    let raw = localStorage.getItem(key);
    if (raw === null && ownerKey !== "guest") {
      const legacy = localStorage.getItem(RESEARCH_NOTE_KEY);
      if (legacy !== null) {
        raw = legacy;
        try {
          localStorage.setItem(key, legacy);
          localStorage.removeItem(RESEARCH_NOTE_KEY);
        } catch { /* 이관 쓰기가 실패하면 다음 읽기에서 다시 시도한다. */ }
      }
    }
    return { raw, note: parseResearchNotebook(raw), error: "" };
  }
  catch (error) { return { raw: null, note: emptyResearchNotebook(), error: error instanceof Error ? tx(error.message) : resourceStatusText("resources.status.notebook.storageAccessFailed", "브라우저 저장 공간에 접근할 수 없어요.") }; }
}
const FIELDS = [
  { key: "question", ko: "조사 질문", en: "Research question", hintKo: "무엇을 알아보기 위해 이 작품들을 골랐나요?", hintEn: "What did you pick these titles to find out?" },
  { key: "observation", ko: "직접 확인한 관찰", en: "What I saw", hintKo: "원문에서 직접 확인한 장면과 출처를 적으세요. 작품 내용은 자동 분석하지 않아요.", hintEn: "Write down scenes you checked in the original, with the source. Stories are not analyzed for you." },
  { key: "hypothesis", ko: "나의 가설", en: "My idea", hintKo: "관찰에서 추론한 내용이에요. 사실이나 흥행 예측으로 단정하지 마세요.", hintEn: "What you infer from what you saw. Do not treat it as fact or as a prediction of success." },
  { key: "experiment", ko: "나만의 5컷 실험", en: "My five-panel test", hintKo: "도입 → 단서 → 선택 → 대가 → 다음 질문. 기존 작품의 대사·장면을 복제하지 않고 설계하세요.", hintEn: "Opening → clue → choice → cost → next question. Plan it without copying lines or scenes from existing works." },
] as const;

const FIELD_ICONS = {
  question: Search,
  observation: Eye,
  hypothesis: Lightbulb,
  experiment: LayoutGrid,
} as const;

const NOTE_TOO_LARGE = "160KB 이하의 ToonStudio 노트 JSON만 가져올 수 있어요.";

const GUIDE_SUMMARY = "flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden";

const CYCLE_STEPS = [
  { key: "question", ko: "질문", en: "Question" },
  { key: "observation", ko: "원문 관찰", en: "Observe" },
  { key: "hypothesis", ko: "가설", en: "Idea" },
  { key: "experiment", ko: "5컷 실험", en: "5 panels" },
] as const;

export function CatalogResearchNotebook({ works, snapshot, onRestore }: { works: ResearchWork[]; snapshot: ResearchSnapshot; onRestore: (ids: string[]) => void }) {
  const bt = useBilingual("CatalogResearchNotebook");
  const cycleTitleId = useId();
  // 소유자 스코프: 생성 시점의 계정으로 시작하고, 세션 전환마다 저장
  // 키를 갈아끼운다. 게스트는 "guest" 파티션을 쓴다.
  const [ownerKey, setOwnerKey] = useState(() => getAuthUserId() ?? "guest");
  const [saved, setSaved] = useState(() => readSaved(ownerKey)); const [note, setNote] = useState<ResearchNotebook>(saved.note);
  const [feedback, setFeedback] = useState(saved.error); const [dirty, setDirty] = useState(false); const [saving, setSaving] = useState(false);
  const savedOwner = useRef(ownerKey);
  const canSave = typeof navigator !== "undefined" && Boolean(navigator.locks);
  useEffect(() => {
    const syncOwner = (session: Session) => {
      setOwnerKey(session?.user.id ?? "guest");
    };
    authListeners.add(syncOwner);
    return () => {
      authListeners.delete(syncOwner);
    };
  }, []);
  useEffect(() => {
    // 소유자가 바뀌면 그 파티션의 저장 노트로 갈아끼운다. 저장하지 않은
    // 편집은 이전 소유자의 것이라 새 파티션으로 넘어가지 않는다.
    if (savedOwner.current === ownerKey) return;
    savedOwner.current = ownerKey;
    const next = readSaved(ownerKey);
    setSaved(next); setNote(next.note); setDirty(false); setFeedback(next.error);
  }, [ownerKey]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const draft = (): ResearchNotebook => ({ ...note, selected: works.map((work) => work.id), sourceHash: snapshot.sourceHash, savedAt: new Date().toISOString() });
  async function save() {
    if (!canSave || saved.error || saving) return;
    setSaving(true);
    try {
      const next = draft();
      const key = researchNoteStorageKey(ownerKey);
      const raw = await navigator.locks.request(key, () => saveResearchNotebook(localStorage, saved.raw, next, ownerKey));
      setSaved({ raw, note: next, error: "" }); setNote(next); setDirty(false); setFeedback(bt("이 브라우저에 기획 노트를 저장했어요.", "Planning notes saved in this browser."));
    } catch (error) { setFeedback(error instanceof Error ? tx(error.message) : resourceStatusText("resources.status.notebook.saveFailed", "저장하지 못했어요. 내보내기로 보관하세요.")); }
    finally { setSaving(false); }
  }
  function restore() {
    if (dirty && !window.confirm(bt("현재 초안을 저장된 노트로 바꿀까요? 저장하지 않은 내용은 사라져요.", "Replace this draft with the saved notes? Unsaved changes will be lost."))) return;
    const next = readSaved(ownerKey); setSaved(next); setNote(next.note); setDirty(false); setFeedback(next.error || bt("저장된 노트를 불러왔어요.", "Saved notes loaded."));
    if (!next.error) onRestore(next.note.selected);
  }
  async function importNote(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 160000) throw new Error(NOTE_TOO_LARGE);
      const next = parseResearchNotebook(await file.text());
      if (dirty && !window.confirm(bt("현재 초안을 가져온 노트로 바꿀까요?", "Replace this draft with the imported notes?"))) return;
      setNote(next); setDirty(true); onRestore(next.selected); setFeedback(bt("노트를 가져왔어요. 저장 버튼을 눌러 이 브라우저에 보관하세요.", "Notes imported. Press Save to keep them in this browser."));
    } catch (error) { setFeedback(error instanceof Error ? tx(error.message) : resourceStatusText("resources.status.notebook.importReadFailed", "노트 파일을 읽지 못했어요.")); }
  }
  function exportFile(format: "md" | "json") {
    try { downloadResearchFile(`toonstudio-research-note.${format}`, format === "md" ? researchMarkdown(draft(), works, snapshot, tx) : JSON.stringify(draft(), null, 2), format === "md" ? "text/markdown;charset=utf-8" : "application/json"); }
    catch { setFeedback(resourceStatusText("resources.status.notebook.exportFailed", "파일을 내보내지 못했어요. 일반 브라우저에서 다시 시도하세요.")); }
  }
  const promptsEn = researchPromptsEn(works);
  return <section className="space-y-5 border-t border-line pt-6" aria-labelledby="research-notebook-title">
    <h2 id="research-notebook-title" className="m-0 text-2xl font-bold [word-break:keep-all]">{bt("비교에서 나만의 기획으로", "From comparison to your own plan")}</h2>
    <svg viewBox="0 0 560 76" className="w-full" role="img" aria-labelledby={cycleTitleId}>
      <title id={cycleTitleId}>{bt("4단계 탐구 순환 도식: 질문 → 원문 관찰 → 가설 → 5컷 실험", "Four research steps: question → observe → idea → five panels")}</title>
      {CYCLE_STEPS.map((step, idx) => {
        const x = 14 + idx * 138;
        const filled = Boolean(note[step.key].trim());
        return (
          <g key={step.key}>
            {idx > 0 && (
              <path d={`M${x - 18} 38 L${x - 4} 38 M${x - 9} 33 L${x - 4} 38 L${x - 9} 43`} fill="none" stroke="var(--color-line-strong)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            )}
            <rect
              x={x} y="14" width="116" height="48" rx="9"
              fill={filled ? "var(--color-accent)" : "var(--color-panel)"}
              fillOpacity={filled ? 0.14 : 1}
              stroke={filled ? "var(--color-accent)" : "var(--color-line-strong)"}
              strokeWidth={filled ? 1.8 : 1.2}
            />
            <text x={x + 58} y="34" textAnchor="middle" fill={filled ? "var(--color-accent)" : "var(--color-fg-2)"} fontSize="10" fontWeight="700">
              {`0${idx + 1}`}
            </text>
            <text x={x + 58} y="50" textAnchor="middle" fill="var(--color-fg)" fontSize="12" fontWeight="700">
              {bt(step.ko, step.en)}
            </text>
          </g>
        );
      })}
    </svg>
    {note.sourceHash && note.sourceHash !== snapshot.sourceHash && <p className="text-sm text-fg-2">{bt("노트 작성 이후 색인이 달라졌어요. 비교 작품의 정보와 출처를 다시 확인하세요.", "The index has changed since you wrote these notes. Check the details and sources of your picks again.")}</p>}
    <details className="group/prompts border-b border-line pb-2"><summary className={GUIDE_SUMMARY}>{bt("선택한 작품에서 출발하는 연출 질문", "Questions to start from your picks")}<ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open/prompts:rotate-180 motion-reduce:transition-none" /></summary>
      <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-7 text-fg-2">{researchPrompts(works).map((prompt, index) => <li key={prompt}>{bt(prompt, promptsEn[index] ?? prompt)}</li>)}</ol>
      <p className="mt-3 text-xs text-fg-3">{bt("장르·태그로 구성한 규칙 기반 질문이에요. AI 작품 분석이나 흥행 예측이 아니에요.", "These questions are filled in from genres and tags. They are not an AI analysis or a prediction of success.")}</p></details>
    <div className="grid gap-5 md:grid-cols-2">{FIELDS.map(({ key, ko, en, hintKo, hintEn }) => {
      const FieldIcon = FIELD_ICONS[key];
      return <label key={key} className="block text-sm font-semibold"><span className="inline-flex items-center gap-1.5"><FieldIcon size={15} className="text-accent" aria-hidden="true" /><span>{bt(ko, en)}</span></span>
      <textarea className={`${RESOURCE_INPUT} mt-2 min-h-36 font-normal leading-7`} value={note[key]} disabled={saving} maxLength={6000} placeholder={bt(hintKo, hintEn)}
        onChange={(event) => { setNote({ ...note, [key]: event.target.value }); setDirty(true); }} />
      <span className="mt-1 block text-right text-xs font-normal text-fg-3 tabular-nums">{note[key].length.toLocaleString("ko-KR")} / 6,000</span></label>;
    })}</div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={`${RESOURCE_BUTTON} inline-flex items-center gap-1.5 bg-accent text-on-accent`} onClick={() => void save()} disabled={!canSave || Boolean(saved.error) || saving}><Save size={15} aria-hidden="true" />{saving ? resourceStatusText("resources.status.notebook.saving", "저장 중…") : bt("기획 노트 저장", "Save notes")}</button>
      <button type="button" className={`${RESOURCE_BUTTON} inline-flex items-center gap-1.5`} onClick={() => exportFile("md")}><Download size={15} aria-hidden="true" />{bt("Markdown 내보내기", "Export Markdown")}</button>
      <button type="button" className={`${RESOURCE_BUTTON} inline-flex items-center gap-1.5`} onClick={() => exportFile("json")}><Download size={15} aria-hidden="true" />{bt("노트 JSON 백업", "Back up as JSON")}</button>
      <button type="button" className={RESOURCE_BUTTON} onClick={restore} disabled={saving}>{bt("저장된 노트 다시 불러오기", "Reload saved notes")}</button>
      <label className={`${RESOURCE_BUTTON} cursor-pointer focus-within:outline-2 focus-within:outline-accent`}>{bt("노트 JSON 가져오기", "Import JSON")}<input className="sr-only" type="file" disabled={saving} accept=".json,application/json" onChange={(event) => { void importNote(event.target.files?.[0]); event.target.value = ""; }} /></label>
    </div>
    <p className="text-sm text-fg-2">{dirty ? bt("저장하지 않은 변경사항이 있어요.", "You have unsaved changes.") : saved.note.savedAt ? `${bt("최근 노트 저장", "Last saved")}: ${new Date(saved.note.savedAt).toLocaleString(dateLocale())}` : resourceStatusText("resources.status.notebook.savedNoteEmpty", "아직 이 브라우저에 저장된 기획 노트가 없어요.")}</p>
    {!canSave && <p className="text-sm text-fg-2">{resourceStatusText("resources.status.notebook.concurrentSaveUnsupported", "이 환경은 안전한 동시 저장을 지원하지 않아요. Markdown·JSON 내보내기를 이용하세요.")}</p>}
    {feedback && <p role="status" className="m-0 text-sm leading-7">{feedback}</p>}
    <div className="flex flex-wrap gap-2 border-t border-line pt-5"><Link to="/story-lab" className={RESOURCE_BUTTON}>{bt("스토리 연구실로 이동", "Go to Story Lab")}</Link><Link to="/studio" className={RESOURCE_BUTTON}>{bt("스튜디오로 이동", "Go to the studio")}</Link></div>
    <details className="group/storage"><summary className={GUIDE_SUMMARY}>{bt("저장 안내", "About saving")}<ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open/storage:rotate-180 motion-reduce:transition-none" /></summary>
      <p className="mt-1 text-sm leading-7 text-fg-2 [word-break:keep-all]">{bt("노트는 이 브라우저에만 저장되며 공유 링크에 포함되지 않아요. 변경 후 저장 버튼을 누르세요. 계정 동기화는 하지 않아요.", "Notes stay in this browser and are not part of shared links. Press Save after a change. They are not synced to your account.")}</p>
      <p className="mt-1 text-sm leading-7 text-fg-2 [word-break:keep-all]">{bt("노트가 스튜디오에 자동 삽입되지는 않아요. 저장·내보내기 후 제작을 이어가세요.", "Notes are not placed in the studio for you. Save or export them, then carry on.")}</p></details>
  </section>;
}
