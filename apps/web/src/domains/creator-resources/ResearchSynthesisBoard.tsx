import { Download, Eye, LayoutGrid, Lightbulb, Save, Search } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import type {
  ChangeEvent,
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { RESOURCE_BUTTON, RESOURCE_INPUT } from "./navigation";
import { resourceStatusText } from "./resource-status-i18n"; import { r44ResourcesStatusText } from "./r44-cat1-status-i18n";
import {
  addResearchNotebookEntry,
  isResearchNoteTextValid,
  parseResearchNotebook,
  RESEARCH_NOTE_KINDS,
  RESEARCH_NOTE_LIMIT,
  RESEARCH_NOTE_SOURCE_LIMIT,
  RESEARCH_NOTE_TEXT_LIMIT,
  removeResearchNotebookEntry,
  researchNotebookEntryId,
  researchNotebookSearchQuery,
  serializeResearchNotebook,
  summarizeResearchNotebook,
  updateResearchNotebookEntry,
} from "./research-notebook";
import type {
  ResearchNotebook,
  ResearchNoteKind,
} from "./research-notebook";
import type { ResearchNotebookRestoreMode } from "./useResearchNotebook";
import { downloadText } from "./workspace";

import type { CreatorResource } from "@/shared/lib/creator-resources";

const NOTE_DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function noteTimeLabel(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? NOTE_DATE_FORMATTER.format(date) : "시간 확인 필요";
}

function sourceSearchText(resource: CreatorResource): string {
  return [resource.title, resource.creator, resource.description, resource.isbn]
    .filter(Boolean)
    .join(" ")
    .normalize("NFKC")
    .toLocaleLowerCase("ko-KR");
}

const KIND_ICONS: Readonly<Record<ResearchNoteKind, typeof Eye>> = {
  observation: Eye,
  question: Lightbulb,
  decision: LayoutGrid,
};

export function ResearchSynthesisBoard({
  notebook,
  resources,
  ready,
  writable,
  error,
  onChange,
  onReset,
  onRestore,
  onInvestigate,
}: {
  notebook: ResearchNotebook;
  resources: readonly CreatorResource[];
  ready: boolean;
  writable: boolean;
  error: string;
  onChange: (updater: (current: ResearchNotebook) => ResearchNotebook) => void;
  onReset: () => void;
  onRestore: (raw: string, mode: ResearchNotebookRestoreMode) => boolean;
  onInvestigate: (query: string) => void;
}) {
  const cycleTitleId = useId();
  const [kind, setKind] = useState<ResearchNoteKind>("observation");
  const [text, setText] = useState("");
  const [sourceQuery, setSourceQuery] = useState("");
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [restoreMode, setRestoreMode] = useState<ResearchNotebookRestoreMode>("merge");
  const [restoring, setRestoring] = useState(false);
  const [notice, setNotice] = useState("");
  const summary = useMemo(() => summarizeResearchNotebook(notebook), [notebook]);
  const resourceMap = useMemo(() => new Map(resources.map((resource) => [resource.id, resource])), [resources]);
  const indexedResources = useMemo(
    () => resources.map((resource) => ({ resource, searchText: sourceSearchText(resource) })),
    [resources],
  );
  const normalizedSourceQuery = sourceQuery.normalize("NFKC").trim().toLocaleLowerCase("ko-KR");
  const sourceCandidates = useMemo(() => {
    const matched: CreatorResource[] = [];
    for (let index = indexedResources.length - 1; index >= 0 && matched.length < 8; index -= 1) {
      const entry = indexedResources[index]!;
      if (!normalizedSourceQuery || entry.searchText.includes(normalizedSourceQuery)) {
        matched.push(entry.resource);
      }
    }
    return matched;
  }, [indexedResources, normalizedSourceQuery]);
  const entriesByKind = useMemo(() => {
    const grouped = new Map<ResearchNoteKind, ResearchNotebook["entries"][number][]>();
    for (const lane of RESEARCH_NOTE_KINDS) grouped.set(lane.id, []);
    for (const entry of notebook.entries) grouped.get(entry.kind)?.push(entry);
    return grouped;
  }, [notebook.entries]);
  const selectedKind = RESEARCH_NOTE_KINDS.find((entry) => entry.id === kind) ?? RESEARCH_NOTE_KINDS[0];
  const canAdd = isResearchNoteTextValid(text) && summary.total < RESEARCH_NOTE_LIMIT;

  const addEntry = () => {
    if (!isResearchNoteTextValid(text)) {
      setNotice(`노트는 2~${RESEARCH_NOTE_TEXT_LIMIT}자로 입력하세요.`);
      return;
    }
    if (summary.total >= RESEARCH_NOTE_LIMIT) {
      setNotice(`판단 노트는 최대 ${RESEARCH_NOTE_LIMIT}개까지 보관할 수 있어요.`);
      return;
    }
    const id = researchNotebookEntryId();
    onChange((current) => addResearchNotebookEntry(current, {
      id,
      kind,
      text,
      sourceIds: selectedSourceIds,
    }));
    setText("");
    setSelectedSourceIds([]);
    setNotice(`${selectedKind.label} 노트를 저장했어요.`);
  };

  const submitEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addEntry();
  };

  const toggleSource = (sourceId: string, checked: boolean) => {
    if (!checked) {
      setSelectedSourceIds((current) => current.filter((id) => id !== sourceId));
      return;
    }
    setSelectedSourceIds((current) => {
      if (current.includes(sourceId)) return current;
      if (current.length >= RESEARCH_NOTE_SOURCE_LIMIT) {
        setNotice(resourceStatusText("resources.status.researchBoard.sourceLimitReached", { limit: RESEARCH_NOTE_SOURCE_LIMIT }, "노트 하나에 자료를 최대 {limit}개까지 연결할 수 있어요."));
        return current;
      }
      return [...current, sourceId];
    });
  };

  const importNotebook = async (file: File | undefined) => {
    if (!file || restoring) return;
    setRestoring(true);
    try {
      if (file.size > 1_000_000) throw new Error("1 MB 이하의 판단 노트 백업을 선택하세요.");
      const raw = await file.text();
      parseResearchNotebook(raw);
      if (restoreMode === "replace" && !window.confirm("현재 관찰·질문·결정 노트를 모두 이 백업으로 대체할까요?")) return;
      setNotice(onRestore(raw, restoreMode)
        ? restoreMode === "replace" ? "판단 노트를 백업으로 대체했어요." : "현재 판단 노트를 유지하고 백업을 합쳤어요."
        : resourceStatusText("resources.status.researchBoard.backupApplyFailed", "판단 노트 백업을 적용하지 못했어요."));
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : resourceStatusText("resources.status.researchBoard.backupReadFailed", "판단 노트 백업을 읽지 못했어요."));
    } finally {
      setRestoring(false);
    }
  };

  return <section id="research-synthesis" className="scroll-mt-24 space-y-5" aria-labelledby="research-synthesis-title">
    <header className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
      <div>
        <p className="text-xs font-medium text-accent">근거 → 질문 → 결정</p>
        <h2 id="research-synthesis-title" className="mt-1 text-2xl font-semibold">자료를 장면 선택으로 바꾸는 판단 노트</h2>
        <p className="mt-2 max-w-4xl leading-7 text-fg-2">저장 자료에서 직접 확인한 관찰, 아직 풀리지 않은 질문, 실제 장면에 반영할 결정을 분리해 기록하세요. 연결 자료는 출처 추적을 돕지만 사실이나 권리를 자동 보증하지 않아요.</p>
      </div>
      <span className="w-fit rounded-md border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 tabular-nums">브라우저 로컬 · 최대 {RESEARCH_NOTE_LIMIT}개</span>
    </header>

    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <div className="rounded-xl border border-line bg-panel p-4"><dt className="inline-flex items-center gap-1.5 text-xs text-fg-2"><LayoutGrid size={13} className="text-accent" aria-hidden="true" />전체 판단 노트</dt><dd className="mt-2 text-2xl font-semibold tabular-nums">{summary.total}<span className="ml-1 text-sm font-normal text-fg-2">개</span></dd></div>
      <div className="rounded-xl border border-line bg-panel p-4"><dt className="inline-flex items-center gap-1.5 text-xs text-fg-2"><Eye size={13} className="text-cool" aria-hidden="true" />확인한 관찰</dt><dd className="mt-2 text-2xl font-semibold tabular-nums">{summary.observationCount}<span className="ml-1 text-sm font-normal text-fg-2">개</span></dd></div>
      <div className="rounded-xl border border-line bg-panel p-4"><dt className="inline-flex items-center gap-1.5 text-xs text-fg-2"><Lightbulb size={13} className="text-warn" aria-hidden="true" />남은 질문</dt><dd className="mt-2 text-2xl font-semibold tabular-nums">{summary.questionCount}<span className="ml-1 text-sm font-normal text-fg-2">개</span></dd></div>
      <div className="rounded-xl border border-line bg-panel p-4"><dt className="inline-flex items-center gap-1.5 text-xs text-fg-2"><Search size={13} className="text-good" aria-hidden="true" />장면 결정</dt><dd className="mt-2 text-2xl font-semibold tabular-nums">{summary.decisionCount}<span className="ml-1 text-sm font-normal text-fg-2">개</span></dd></div>
      <div className="rounded-xl border border-line bg-panel p-4 sm:col-span-2 xl:col-span-1"><dt className="text-xs text-fg-2">자료가 연결된 노트</dt><dd className="mt-2 text-2xl font-semibold tabular-nums">{summary.linkedCount}<span className="ml-1 text-sm font-normal text-fg-2">개</span></dd>{summary.unlinkedDecisionCount > 0 && <dd className="mt-1 text-xs text-fg-2 tabular-nums">근거 미연결 결정 {summary.unlinkedDecisionCount}개</dd>}</div>
    </dl>

    <svg viewBox="0 0 600 72" className="w-full rounded-xl border border-line bg-panel" role="img" aria-labelledby={cycleTitleId}>
      <title id={cycleTitleId}>4단계 탐구 순환: 질문 → 원문 관찰 → 가설 → 5컷 실험</title>
      <rect x="0" y="0" width="600" height="72" rx="10" fill="var(--color-panel)" />
      {[
        { step: "01", label: "질문", active: summary.questionCount > 0 },
        { step: "02", label: "원문 관찰", active: summary.observationCount > 0 },
        { step: "03", label: "가설", active: summary.linkedCount > 0 },
        { step: "04", label: "5컷 실험", active: summary.decisionCount > 0 },
      ].map((node, idx) => {
        const x = 16 + idx * 146;
        return (
          <g key={node.step}>
            {idx > 0 && (
              <path d={`M${x - 16} 36 L${x - 4} 36 M${x - 9} 31 L${x - 4} 36 L${x - 9} 41`} fill="none" stroke="var(--color-line-strong)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            )}
            <rect
              x={x} y="12" width="124" height="48" rx="9"
              fill={node.active ? "var(--color-accent)" : "var(--color-card)"}
              fillOpacity={node.active ? 0.14 : 1}
              stroke={node.active ? "var(--color-accent)" : "var(--color-line-strong)"}
              strokeWidth={node.active ? 1.8 : 1.2}
            />
            <text x={x + 62} y="31" textAnchor="middle" fill={node.active ? "var(--color-accent)" : "var(--color-fg-2)"} fontSize="10" fontWeight="700">{node.step}</text>
            <text x={x + 62} y="48" textAnchor="middle" fill="var(--color-fg)" fontSize="12" fontWeight="700">{node.label}</text>
          </g>
        );
      })}
    </svg>

    <form className="grid gap-6 rounded-2xl border border-line bg-panel p-5 sm:p-6 xl:grid-cols-5" onSubmit={submitEntry} noValidate>
      <div className="space-y-4 xl:col-span-3">
        <div>
          <p className="text-xs font-medium text-accent">새 판단 노트</p>
          <h3 className="mt-1 text-lg font-semibold">한 문장으로 기록하고 근거를 연결하세요</h3>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="판단 노트 유형">
          {RESEARCH_NOTE_KINDS.map((entry) => {
            const KindIcon = KIND_ICONS[entry.id];
            return <button
              key={entry.id}
              type="button"
              aria-pressed={kind === entry.id}
              className={`${RESOURCE_BUTTON} inline-flex items-center gap-1.5 ${kind === entry.id ? "border-accent bg-accent-soft text-accent" : "bg-canvas"}`}
              onClick={() => {
                setKind(entry.id);
                setNotice("");
              }}
            ><KindIcon size={14} aria-hidden="true" />{entry.label}</button>;
          })}
        </div>
        <p className="text-sm leading-6 text-fg-2">{selectedKind.description}</p>
        <label htmlFor="research-note-text" className="block text-sm font-semibold">{selectedKind.eyebrow}
          <textarea
            id="research-note-text"
            rows={4}
            maxLength={RESEARCH_NOTE_TEXT_LIMIT}
            value={text}
            className={`${RESOURCE_INPUT} mt-2 min-h-28 resize-y`}
            placeholder={kind === "observation"
              ? "예: 역무실 벽시계는 승강장과 같은 방향에서 보이도록 배치되어 있다."
              : kind === "question"
                ? "예: 겨울 야간 근무 때 역무원이 휴대한 조명은 어떤 연료를 사용했을까?"
                : "예: 1화 역무실 장면은 천장등 대신 손전등의 좁은 빛으로 인물의 불안을 강조한다."}
            aria-describedby="research-note-help research-note-status"
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
              setText(event.target.value);
              if (notice) setNotice("");
            }}
            onKeyDown={(event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
              if (event.nativeEvent.isComposing) return;
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                addEntry();
              }
            }}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id="research-note-help" className="text-xs text-fg-2">⌘/Ctrl + Enter로 저장 · {text.length}/{RESEARCH_NOTE_TEXT_LIMIT}자 · 연결 자료 {selectedSourceIds.length}/{RESEARCH_NOTE_SOURCE_LIMIT}개</p>
          <button type="submit" className={`${RESOURCE_BUTTON} inline-flex items-center gap-1.5 border-accent bg-accent-soft text-accent`} disabled={!canAdd || !ready}><Save size={15} aria-hidden="true" />노트 저장</button>
        </div>
      </div>

      <aside className="space-y-4 border-t border-line pt-4 xl:col-span-2 xl:border-t-0 xl:border-l xl:pl-6 xl:pt-0" aria-labelledby="research-note-sources-title">
        <div>
          <p className="text-xs font-medium text-accent">출처 연결</p>
          <h3 id="research-note-sources-title" className="mt-1 font-semibold">저장 보드의 근거 선택</h3>
          <p className="mt-2 text-xs leading-5 text-fg-2">현재 저장된 자료만 연결해요. 자료가 보드에서 삭제되어도 노트 자체는 유지돼요.</p>
        </div>
        {resources.length ? <>
          <label htmlFor="research-note-source-search" className="block text-sm font-medium">연결할 저장 자료 검색
            <input
              id="research-note-source-search"
              type="search"
              value={sourceQuery}
              className={`${RESOURCE_INPUT} mt-2`}
              placeholder="제목·저작자·설명·ISBN"
              onChange={(event: ChangeEvent<HTMLInputElement>) => setSourceQuery(event.target.value)}
            />
          </label>
          <div className="max-h-64 space-y-1.5 overflow-y-auto overscroll-contain pr-1" aria-label="연결 가능한 저장 자료">
            {sourceCandidates.map((resource) => <label key={resource.id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-canvas p-3 text-sm hover:bg-raised">
              <span className="sr-only">연결 자료 선택</span>
              <input
                type="checkbox"
                className="mt-0.5 size-5 shrink-0"
                checked={selectedSourceIds.includes(resource.id)}
                onChange={(event: ChangeEvent<HTMLInputElement>) => toggleSource(resource.id, event.target.checked)}
              />
              <span className="min-w-0"><span className="block truncate font-medium">{resource.title}</span><span className="block truncate text-xs text-fg-2">{resource.creator || resource.credit}</span></span>
            </label>)}
            {!sourceCandidates.length && <p className="rounded-lg border border-dashed border-line p-4 text-sm text-fg-2">{resourceStatusText("resources.status.researchBoard.sourceSearchEmpty", "검색과 일치하는 저장 자료가 없어요.")}</p>}
          </div>
        </> : <p className="rounded-lg border border-dashed border-line p-4 text-sm leading-6 text-fg-2">{resourceStatusText("resources.status.researchBoard.sourceEmptyGuide", "먼저 시각 레퍼런스나 판본 자료를 저장하면 판단 노트에 출처를 연결할 수 있어요.")}</p>}
      </aside>
      <p id="research-note-status" role="status" aria-live="polite" className="text-sm text-fg-2 xl:col-span-5">{error || notice || (!ready ? resourceStatusText("resources.status.researchBoard.notesLoading", "판단 노트를 불러오는 중이에요.") : writable ? r44ResourcesStatusText("r44cat1.creatorResources.researchBoard.localOnlyNote", "노트는 이 브라우저에만 저장되며 계정과 동기화되지 않아요.") : "이 환경에서는 저장할 수 없어 현재 탭에서만 유지돼요.")}</p>
    </form>

    <div className="grid gap-4 xl:grid-cols-3" aria-label="판단 노트 보드">
      {RESEARCH_NOTE_KINDS.map((lane) => {
        const entries = entriesByKind.get(lane.id) ?? [];
        return <section key={lane.id} className="min-w-0 rounded-xl border border-line bg-panel p-4" aria-labelledby={`research-note-lane-${lane.id}`}>
          <header className="flex items-start justify-between gap-3 border-b border-line pb-3.5">
            <div><p className="text-xs font-medium text-accent">{lane.eyebrow}</p><h3 id={`research-note-lane-${lane.id}`} className="mt-1 text-lg font-semibold">{lane.label}</h3></div>
            <span className="rounded-md border border-line bg-canvas px-2 py-0.5 text-xs text-fg-2 tabular-nums">{entries.length}</span>
          </header>
          <div className="mt-4 space-y-3">
            {entries.map((entry) => {
              const linkedResources = entry.sourceIds
                .map((sourceId) => resourceMap.get(sourceId))
                .filter((resource): resource is CreatorResource => Boolean(resource));
              const missingSourceCount = entry.sourceIds.length - linkedResources.length;
              const searchQuery = researchNotebookSearchQuery(entry.text);
              return <article key={entry.id} className="rounded-lg border border-line bg-canvas p-4">
                <p className="whitespace-pre-wrap break-words text-sm leading-6">{entry.text}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {linkedResources.map((resource) => <a
                    key={resource.id}
                    href={resource.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="max-w-full truncate rounded-md border border-line bg-panel px-2.5 py-1 text-xs text-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  >{resource.title} ↗</a>)}
                  {missingSourceCount > 0 && <span className="rounded-md border border-line px-2 py-1 text-xs text-fg-2 tabular-nums">보드에서 제거된 자료 {missingSourceCount}개</span>}
                  {!entry.sourceIds.length && <span className="rounded-md border border-dashed border-line px-2 py-1 text-xs text-fg-2">근거 미연결</span>}
                </div>
                <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-3">
                  <label className="text-xs text-fg-2">유형
                    <select
                      value={entry.kind}
                      className="ml-2 min-h-9 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                      aria-label={`${entry.text} 노트 유형`}
                      onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange((current) => updateResearchNotebookEntry(current, entry.id, { kind: event.target.value as ResearchNoteKind }))}
                    >
                      {RESEARCH_NOTE_KINDS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                    </select>
                  </label>
                  <span className="text-xs text-fg-2">{noteTimeLabel(entry.updatedAt)}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {entry.kind === "question" && <button type="button" className={`${RESOURCE_BUTTON} inline-flex items-center gap-1.5`} disabled={searchQuery.length < 2} onClick={() => onInvestigate(searchQuery)}><Search size={14} aria-hidden="true" />이 질문 조사</button>}
                  {entry.kind === "decision" && <Link className={RESOURCE_BUTTON} to="/story-lab">스토리 연구실에 반영</Link>}
                  <button type="button" className={RESOURCE_BUTTON} onClick={() => {
                    if (!window.confirm("이 판단 노트를 삭제할까요?")) return;
                    onChange((current) => removeResearchNotebookEntry(current, entry.id));
                    setNotice("판단 노트를 삭제했어요.");
                  }}>삭제</button>
                </div>
              </article>;
            })}
            {!entries.length && <p className="rounded-xl border border-dashed border-line bg-canvas p-4 text-sm leading-6 text-fg-2">{lane.empty}</p>}
          </div>
        </section>;
      })}
    </div>

    <details className="rounded-2xl border border-line bg-panel p-5">
      <summary className="cursor-pointer font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">판단 노트 휴대·복구 · JSON 내보내기와 가져오기</summary>
      <div className="mt-4 space-y-4 border-t border-line pt-4">
        <p className="text-sm leading-6 text-fg-2">판단 노트는 기존 자료와 기획서 백업과는 따로 저장되는 버전형 JSON이에요. 합치기는 현재 노트를 먼저 보존하고, 완전 대체는 명시적으로 확인한 뒤 실행해요.</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={`${RESOURCE_BUTTON} inline-flex items-center gap-1.5`} disabled={!notebook.entries.length} onClick={() => downloadText("toonstudio-research-notes.json", serializeResearchNotebook(notebook), "application/json")}><Download size={15} aria-hidden="true" />판단 노트 백업</button>
          <button type="button" className={RESOURCE_BUTTON} disabled={!notebook.entries.length} onClick={() => {
            if (!window.confirm("현재 관찰·질문·결정 노트를 모두 초기화할까요? 저장 자료와 기획서는 유지돼요.")) return;
            onReset();
            setNotice("판단 노트를 초기화했어요.");
          }}>판단 노트 초기화</button>
        </div>
        <label htmlFor="research-notebook-replace" className="flex min-h-11 items-center gap-3 text-sm">
          <input
            id="research-notebook-replace"
            type="checkbox"
            className="size-5"
            checked={restoreMode === "replace"}
            disabled={!ready || restoring}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setRestoreMode(event.target.checked ? "replace" : "merge")}
          />
          현재 판단 노트를 유지하지 않고 백업으로 완전히 대체
        </label>
        <label htmlFor="research-notebook-import" className="block text-sm font-semibold">{restoreMode === "merge" ? "판단 노트 백업 합치기" : "판단 노트 백업으로 대체"}
          <input
            id="research-notebook-import"
            className="mt-2 block max-w-full text-sm"
            type="file"
            accept="application/json,.json"
            disabled={!ready || restoring}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              void importNotebook(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
      </div>
    </details>
  </section>;
}
