import {
  ArrowRight,
  Bot,
  Boxes,
  Bug,
  CloudCog,
  Code2,
  ExternalLink,
  FileCode2,
  FileText,
  Globe2,
  Layers3,
  NotebookTabs,
  PlugZap,
  RefreshCw,
  Search,
  ShieldCheck,
  TestTube2,
  Workflow,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  ENGINEERING_FIELD_CATEGORY_META,
  type EngineeringFieldCategory,
  type EngineeringFieldNote,
} from "./engineering-field-notes-content";
import {
  buildEngineeringFieldNotesCsv,
  downloadEngineeringFieldNotesCsv,
  parseFieldNotesCategoryParam,
  parseFieldNotesQueryParam,
  type FieldNotesCategoryFilter,
} from "./engineering-field-notes-csv";
import { fromArchiveIncident, fromFieldIncident } from "./engineering-incidents";
import type { EngineeringEvidenceKind } from "./engineering-story-content";
import {
  useEngineeringFieldNotesData,
  useEngineeringStoryData,
} from "./engineering-technology-hooks";
import { EngineeringIncidentCard } from "./EngineeringIncidents";
import { EngineeringFilterRow } from "./EngineeringFilterRow";
import { EngineeringFold } from "./EngineeringFold";
import { EngineeringFindBar } from "./EngineeringFindBar";
import { csvItem } from "./engineering-page-menu";
import {
  EngineeringLongformLayout,
  type EngineeringTocGroup,
} from "./EngineeringLongform";
import {
  EngineeringPageFrame,
  EngineeringPageIntro,
  EngineeringStatusBadge,
  EngineeringStatusMark,
} from "./EngineeringStoryUi";

import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import {
  formatI18nTemplate,
  getActiveI18nLocale,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringFieldNotesPage", ko, en);

const BODY_ID = "engineering-field-notes-body";

type CategoryFilter = FieldNotesCategoryFilter;

const CATEGORY_FILTERS: readonly { readonly id: CategoryFilter; readonly ko: string; readonly en: string }[] = [
  { id: "all", ko: "전체", en: "All" },
  { id: "workers-pwa", ko: "Worker · PWA", en: "Workers · PWA" },
  { id: "ai-cost", ko: "무료 AI · 인프라", en: "Free AI · infra" },
  { id: "three-d-dcc", ko: "Blender · 3D", en: "Blender · 3D" },
  { id: "open-data", ko: "Open API", en: "Open APIs" },
  { id: "reliability", ko: "복구 · 문제 해결", en: "Recovery" },
];

const FIELD_CATEGORY_ICONS: Record<EngineeringFieldCategory, typeof NotebookTabs> = {
  "workers-pwa": Workflow,
  "ai-cost": CloudCog,
  "three-d-dcc": Layers3,
  "open-data": Globe2,
  reliability: ShieldCheck,
};

const EVIDENCE_ICONS: Record<EngineeringEvidenceKind, typeof Code2> = {
  code: FileCode2,
  test: TestTube2,
  workflow: Workflow,
  document: FileText,
};

const WORKER_PIPELINE = [
  { ko: "화면에서 작업 요청과 최소한의 부가 정보 생성", en: "Create intent and small metadata in the UI" },
  { ko: "전달 데이터, 용량 한도, 요청 번호 검증", en: "Validate payload, byte budget and request ID" },
  { ko: "대용량 메모리 버퍼(ArrayBuffer) 복사 없이 소유권 이전", en: "Transfer ArrayBuffer ownership" },
  { ko: "백그라운드 워커에서 계산·WASM·파일 변환 실행", en: "Run compute, WASM or file conversion in the worker" },
  { ko: "취소·시간 초과·뒤늦은 응답 차단", en: "Fence abort, timeout and late responses" },
  { ko: "데이터 형식 검증 후 문서에 최종 반영", en: "Validate schema, then commit to the document" },
] as const;

const PWA_PIPELINE = [
  { ko: "웹 앱 매니페스트와 사용자 직접 설치 선택", en: "Web App Manifest and explicit install choice" },
  { ko: "빌드 목록에서 오프라인 사전 캐시 계획 생성", en: "Generate a precache plan from the build manifest" },
  { ko: "API·페이지 이동·정적 파일마다 캐시 전략 분리", en: "Separate API, navigation and hashed-asset strategies" },
  { ko: "데이터 형식과 파일 지문(해시)이 일치할 때만 활성화", en: "Activate only when schema and content hashes match" },
  { ko: "서비스 워커 전환 시 1회 새로고침 안전장치", en: "Guard controllerchange with a one-shot reload" },
  { ko: "반복 오류 시 워커 등록 해제 및 캐시 자동 정리", en: "Unregister and clean caches after repeated failure" },
] as const;

function ProcessRail({
  title,
  description,
  steps,
  icon: Icon,
}: {
  readonly title: string;
  readonly description: string;
  readonly steps: readonly { readonly ko: string; readonly en: string }[];
  readonly icon: typeof Workflow;
}) {
  useBilingualI18nRevision();
  return (
    <article>
      <h3 className="flex items-center gap-2 text-base font-bold text-fg">
        <Icon size={18} className="shrink-0 text-accent" aria-hidden="true" />
        {title}
      </h3>
      <p className="mt-2 text-sm leading-7 text-fg-2">{description}</p>
      <ol className="mt-5 grid gap-2.5 sm:grid-cols-2">
        {steps.map((step, index) => (
          <li key={step.en} className="flex items-start gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{index + 1}</span>
            <span className="pt-0.5 text-xs leading-6 text-fg-2">{bi(step.ko, step.en)}</span>
          </li>
        ))}
      </ol>
    </article>
  );
}

function FieldNoteArticle({ note, open }: { readonly note: EngineeringFieldNote; readonly open: boolean }) {
  useBilingualI18nRevision();
  const Icon = FIELD_CATEGORY_ICONS[note.category];
  const category = ENGINEERING_FIELD_CATEGORY_META[note.category];
  return (
    <EngineeringFold
      as="article"
      nested
      id={note.id}
      titleId={`${note.id}-title`}
      level={3}
      icon={Icon}
      title={bi(note.title.ko, note.title.en)}
      badge={<EngineeringStatusMark status={note.status} />}
      open={open}
    >
      <div data-engineering-field-note={note.category} data-engineering-field-note-id={note.id}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-bold text-fg-3">{note.eyebrow} · {bi(category.label.ko, category.label.en)}</p>
          <EngineeringStatusBadge status={note.status} />
        </div>
        <p className="m-0 max-w-5xl text-sm leading-7 text-fg-2 sm:text-base sm:leading-8">{bi(note.summary.ko, note.summary.en)}</p>

        <dl className="mt-5 grid gap-3 lg:grid-cols-3">
          {([
            ["problem", bi("문제", "Problem"), "text-bad", note.problem],
            ["pattern", bi("적용 패턴", "Pattern"), "text-accent", note.pattern],
            ["boundary", bi("경계와 한계", "Boundary"), "text-warn", note.boundary],
          ] as const).map(([key, label, tone, text]) => (
            <div key={key}>
              <dt className={`text-xs font-bold tracking-[0.025em] ${tone}`}>{label}</dt>
              <dd className="mt-2 text-sm leading-7 text-fg-2">{bi(text.ko, text.en)}</dd>
            </div>
          ))}
        </dl>

        <ul className="mt-4 flex flex-wrap gap-2" aria-label={bi("관련 기술", "Related technologies")}>
          {note.technologies.map((technology) => (
            <li key={technology} className="rounded-full border border-line bg-card px-3 py-1.5 font-display text-xs font-semibold text-fg-2">{technology}</li>
          ))}
        </ul>

        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          <section aria-labelledby={`${note.id}-reuse-title`}>
            <h4 id={`${note.id}-reuse-title`} className="text-sm font-bold text-fg">{bi("다른 프로젝트 적용 순서", "Reuse sequence")}</h4>
            <ol className="mt-3 grid gap-2.5">
              {note.reuseSteps.map((step, index) => (
                <li key={step.en} className="flex items-start gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{index + 1}</span>
                  <span className="pt-0.5 text-xs leading-6 text-fg-2">{bi(step.ko, step.en)}</span>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby={`${note.id}-evidence-title`}>
            <h4 id={`${note.id}-evidence-title`} className="text-sm font-bold text-fg">{bi("코드, 테스트, 공식 자료", "Code, tests and official sources")}</h4>
            <ul className="mt-3 grid gap-2.5">
              {note.evidence.map((item) => {
                const EvidenceIcon = EVIDENCE_ICONS[item.kind];
                return (
                  <li key={`${item.kind}-${item.path}`} className="flex items-start gap-3">
                    <EvidenceIcon size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-fg">{bi(item.label.ko, item.label.en)}</span>
                      <code className="eng-code mt-1 block max-w-full break-all rounded-lg px-2 py-1 font-mono text-xs">{item.path}</code>
                    </span>
                  </li>
                );
              })}
            </ul>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {note.references.map((reference) => (
                <li key={reference.id}>
                  <a
                    href={reference.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex h-full min-h-14 items-start justify-between gap-3 rounded-2xl border border-line/65 bg-panel/65 p-3 text-xs font-bold text-fg-2 transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span>
                      {reference.title}
                      <span className="mt-1 block text-xs font-normal leading-5 text-fg-3">{bi(reference.note.ko, reference.note.en)}</span>
                    </span>
                    <ExternalLink size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </EngineeringFold>
  );
}

export function EngineeringFieldNotesPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<CategoryFilter>(
    () => parseFieldNotesCategoryParam(searchParams.get("category")),
  );
  const [query, setQuery] = useState(() => parseFieldNotesQueryParam(searchParams.get("q")));

  const syncUrlParams = (nextCategory: CategoryFilter, nextQuery: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextCategory === "all") next.delete("category");
    else next.set("category", nextCategory);
    if (nextQuery.trim()) next.set("q", nextQuery.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleSelectCategory = (nextCategory: CategoryFilter) => {
    setFilter(nextCategory);
    syncUrlParams(nextCategory, query);
  };

  const handleQueryChange = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    syncUrlParams(filter, cleaned);
  };

  const handleResetFilters = () => {
    setQuery("");
    setFilter("all");
    syncUrlParams("all", "");
  };

  const {
    fieldNotes,
    openApis,
    troubleshootingCases: fieldIncidents,
    implementationInventory,
  } = useEngineeringFieldNotesData();
  const { troubleshootingCases: archiveIncidents } = useEngineeringStoryData();
  const incidents = useMemo(
    () => [...fieldIncidents.map(fromFieldIncident), ...archiveIncidents.map(fromArchiveIncident)],
    [archiveIncidents, fieldIncidents],
  );

  const normalizedQuery = query.trim().toLocaleLowerCase(getActiveI18nLocale());
  const notes = useMemo(() => {
    const candidates: readonly EngineeringFieldNote[] = filter === "all"
      ? fieldNotes
      : fieldNotes.filter((note) => note.category === filter);
    if (!normalizedQuery) return candidates;
    return candidates.filter((note) => [
      note.eyebrow,
      bi(note.title.ko, note.title.en),
      bi(note.summary.ko, note.summary.en),
      bi(note.problem.ko, note.problem.en),
      bi(note.pattern.ko, note.pattern.en),
      bi(note.boundary.ko, note.boundary.en),
      bi(ENGINEERING_FIELD_CATEGORY_META[note.category].label.ko, ENGINEERING_FIELD_CATEGORY_META[note.category].label.en),
      ...note.technologies,
    ].join(" ").toLocaleLowerCase(getActiveI18nLocale()).includes(normalizedQuery));
  }, [fieldNotes, filter, normalizedQuery]);

  const handleExportFieldNotesCsv = () => {
    downloadEngineeringFieldNotesCsv(
      `toonstudio-field-notes-${locale}.csv`,
      buildEngineeringFieldNotesCsv(notes, locale),
    );
  };

  const inventoryCards = [
    { icon: Workflow, value: implementationInventory.workerEntries, label: bi("전용 Worker 엔트리", "Dedicated worker entries") },
    { icon: Code2, value: implementationInventory.workerClients, label: bi("Worker 클라이언트", "Worker clients") },
    { icon: RefreshCw, value: implementationInventory.serviceWorkerRuntimeFiles, label: bi("Service Worker 런타임 모듈", "Service-worker runtime modules") },
    { icon: Bot, value: implementationInventory.localInferenceRuntimes.length, label: bi("브라우저 로컬 AI 런타임", "Browser-local AI runtimes") },
    { icon: Boxes, value: implementationInventory.blenderMcpCommands, label: bi("Blender MCP 허용 명령", "Allowlisted Blender MCP commands") },
    { icon: PlugZap, value: implementationInventory.openApiProviders, label: bi("문서화된 Open API 공급자", "Documented Open API providers") },
  ] as const;

  useDocumentTitle(
    bi("ToonStudio 기술 심화 노트 · 깊은 구현 판단과 장애에서 얻은 교훈", "ToonStudio field notes · Deep implementation notes, incidents and lessons"),
  );

  const tocGroups: readonly EngineeringTocGroup[] = [
    {
      id: "notes-group",
      label: formatI18nTemplate(String(bi("심화 노트 {value0}개", "{value0} field notes")), { value0: notes.length }),
      items: notes.map((note, index) => ({
        id: note.id,
        label: bi(note.title.ko, note.title.en),
        marker: String(index + 1).padStart(2, "0"),
      })),
    },
    {
      id: "patterns-group",
      label: bi("실행 청사진과 데이터", "Blueprints and data"),
      items: [
        { id: "execution-blueprints", label: bi("Worker·PWA 실행 경계", "Worker and PWA boundaries") },
        { id: "open-api", label: bi("Open API 어댑터", "Open API adapters") },
      ],
    },
    {
      id: "incidents-group",
      items: [{ id: "incidents", label: formatI18nTemplate(String(bi("장애와 교훈 {value0}건", "{value0} incidents and lessons")), { value0: incidents.length }) }],
    },
  ];

  return (
    <EngineeringPageFrame pageId="field-notes" more={[csvItem(handleExportFieldNotesCsv)]}>
      <div className="[word-break:keep-all]">
      <EngineeringPageIntro
        pageId="field-notes"
        title={bi("실제 구현에서 남은 기술 판단과 실패 복구 과정을 더 깊게 공개합니다.", "Deeper implementation decisions and recovery lessons from the real product.")}
        description={bi(
          "구현 판단과 장애 복구 기록을 근거 경로와 함께 공개합니다.",
          "Implementation decisions and incident recovery records published with evidence paths.",
        )}
        aside={(
          <>
            <p className="m-0 leading-relaxed text-fg-2">
              {bi(
                "Worker·PWA, 무료 우선 AI·인프라, Blender·3D, Open API의 깊은 기술 노트와, 실제로 겪은 장애를 증상부터 재발 방지까지 기록했습니다.",
                "Deep notes on Workers and PWA, free-first AI and infrastructure, Blender and 3D and Open APIs, plus real incidents traced from symptom to prevention.",
              )}
            </p>
            <ul className="m-0 grid list-none gap-1.5 pl-0 text-xs leading-6 text-fg-2">
              {[
                bi("노트마다 문제, 적용 패턴, 경계와 한계를 차례로 적었고, 펼치면 다른 프로젝트에 적용하는 순서와 코드 근거가 나옵니다.", "Each note reads problem → pattern → boundary; expand it for reuse steps and code evidence."),
                bi("장애 기록은 증상, 원인, 수정, 재발 방지까지 잇고, 일부는 잘못된 접근과 거기서 얻은 교훈도 남깁니다. 회귀 테스트 경로도 함께 적었습니다.", "Incidents connect symptom → cause → fix → prevention (or wrong turn → lesson) with regression-test paths."),
                bi("구현 수치는 저장소를 직접 세어 확인하며, 값이 바뀌면 콘텐츠 계약 테스트가 실패합니다.", "Implementation figures are counted from the repository; content-contract tests fail when they drift."),
                bi("무료 티어와 API 약관, 브라우저 지원은 바뀔 수 있으므로 도입할 때 공식 문서를 다시 확인해야 합니다.", "Free tiers, API terms and browser support change; recheck official docs before adopting."),
              ].map((point) => (
                <li key={point} className="flex gap-2.5">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent-2" aria-hidden="true" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <section className="pt-2" aria-labelledby="implementation-inventory-title">
              <h2 id="implementation-inventory-title" className="mb-2 text-xs font-bold text-fg">
                {bi("저장소로 검증한 구현 수치", "Repository-verified implementation figures")}
              </h2>
              <ul className="m-0 grid list-none gap-2.5 pl-0 sm:grid-cols-3">
                {inventoryCards.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.label}>
                      <Icon size={16} className="text-accent" aria-hidden="true" />
                      <p className="mt-2 font-display text-2xl font-bold tracking-tight text-fg tabular-nums">{item.value}</p>
                      <p className="mt-0.5 text-xs leading-5 text-fg-3">{item.label}</p>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
      />

      <EngineeringFindBar
        id="engineering-field-note-search"
        className="mt-6"
        label={bi("기술 노트 검색", "Search field notes")}
        value={query}
        onChange={handleQueryChange}
        filtered={filter !== "all"}
      >
        <EngineeringFilterRow
          label={bi("노트 분야 필터", "Field-note category filter")}
          value={filter}
          onSelect={handleSelectCategory}
          options={CATEGORY_FILTERS.map((item) => ({
            id: item.id,
            label: bi(item.ko, item.en),
            count: item.id === "all" ? fieldNotes.length : fieldNotes.filter((note) => note.category === item.id).length,
          }))}
        />
      </EngineeringFindBar>

      <EngineeringLongformLayout groups={tocGroups} bodyId={BODY_ID} tocLabel={bi("심화 노트 목차", "Field notes contents")}>
        <div className="grid gap-3">
          <section
            id="field-notes"
            aria-labelledby="field-note-list-title"
            className="min-w-0 scroll-mt-32 rounded-3xl border border-line bg-card/55 p-4 sm:p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="field-note-list-title" className="m-0 flex items-center gap-2 text-base font-bold leading-snug text-fg">
                <NotebookTabs size={18} className="shrink-0 text-accent" aria-hidden="true" />
                {bi("심화 노트", "Field notes")}
              </h2>
              <span className="shrink-0 text-sm font-bold tabular-nums text-fg-3">{notes.length}</span>
            </div>
            <p className="text-xs text-fg-3 tabular-nums" role="status">
              {formatI18nTemplate(String(bi("{value0}개 / 전체 {value1}개 노트", "{value0} of {value1} notes")), { value0: notes.length, value1: fieldNotes.length })}
            </p>
            <div aria-live="polite" className="mt-2">
              {notes.length === 0 ? (
                <ActionableEmptyState
                  icon={Search}
                  art="search"
                  title={bi("검색 조건과 일치하는 기술 노트가 없습니다.", "No field notes match the current search.")}
                  description={bi("검색어를 줄이거나 전체 분야를 고르면 다시 찾을 수 있습니다.", "Shorten the query or select all categories.")}
                  primary={{ href: "/about/technology", label: bi("기술 허브로 가기", "Go to the engineering hub") }}
                >
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 hover:border-accent/50 hover:text-accent"
                  >
                    {bi("검색·필터 초기화", "Reset search & filters")}
                  </button>
                </ActionableEmptyState>
              ) : notes.map((note) => <FieldNoteArticle key={note.id} note={note} open={normalizedQuery !== "" && notes.length <= 3} />)}
            </div>
          </section>

          <EngineeringFold id="incidents" titleId="troubleshooting-title" title={bi("장애와 교훈", "Incidents and lessons")} badge={incidents.length} icon={Bug}>
            <p className="mb-4 text-sm leading-7 text-fg-2">
              {bi(
                "단순 해결 팁이 아니라 같은 장애가 다시 생기지 않게 만든 코드와 테스트까지 기록합니다. 일부 기록은 처음 세운 잘못된 가설과 거기서 얻은 교훈도 함께 남깁니다.",
                "Each record includes the code or test that keeps the incident from returning; some also keep the wrong first hypothesis and the lesson learned.",
              )}
            </p>
            {incidents.map((incident, index) => (
              <EngineeringIncidentCard key={incident.id} incident={incident} index={index} />
            ))}
          </EngineeringFold>

          <EngineeringFold
            id="execution-blueprints"
            titleId="worker-pwa-pattern-title"
            title={bi("Worker·PWA 실행 경계", "Worker and PWA boundaries")}
            badge={WORKER_PIPELINE.length + PWA_PIPELINE.length}
            icon={Workflow}
            bodyClassName="grid gap-8 xl:grid-cols-2"
          >
            <ProcessRail
              title={bi("무거운 계산의 Worker 경계", "Worker boundary for heavy compute")}
              description={bi("메인 스레드의 펜 입력·캔버스 반응 속도를 지키면서도 계산 결과를 문서에 최종 반영하는 권한은 넘기지 않습니다.", "Protect main-thread pointer and canvas responsiveness without handing document commit authority to workers.")}
              steps={WORKER_PIPELINE}
              icon={Workflow}
            />
            <ProcessRail
              title={bi("PWA 설치, 오프라인, 업데이트 경계", "PWA install, offline and update boundary")}
              description={bi("설치 가능성과 캐시 편의보다 오래된 실행 코드가 작업 데이터를 손상시키지 않는 것을 우선합니다.", "Preventing stale runtime code from damaging work takes priority over install and cache convenience.")}
              steps={PWA_PIPELINE}
              icon={RefreshCw}
            />
          </EngineeringFold>

          <EngineeringFold id="open-api" titleId="open-api-title" title={bi("Open API 어댑터", "Open API adapters")} badge={openApis.length} icon={PlugZap}>
            <p className="text-sm leading-7 text-fg-2">
              {bi("API가 공개되어 있다는 사실과 결과물을 다시 배포할 수 있다는 사실은 다릅니다. 제공처마다 다른 공개 이용 표시(플래그), 상세 조회, 이미지 주소와 오류를 따로 검증합니다.", "Public API access does not automatically grant redistribution rights. Each adapter validates provider-specific rights flags, detail data, image hosts and errors independently.")}
            </p>
            <div className="mt-4 divide-y divide-line border-t border-line">
              {openApis.map((api) => (
                <article
                  key={api.id}
                  id={`open-api-${api.id}`}
                  aria-labelledby={`open-api-${api.id}-title`}
                  className="scroll-mt-32 py-5 first:pt-4 last:pb-0"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 id={`open-api-${api.id}-title`} className="m-0 text-base font-bold text-fg">
                      {api.provider}
                    </h3>
                    <EngineeringStatusBadge status={api.status} />
                  </div>
                  <p className="text-sm leading-7 text-fg-2">{bi(api.purpose.ko, api.purpose.en)}</p>
                  <dl className="mt-4 grid gap-3 text-xs leading-6 sm:grid-cols-3">
                    {([
                      [bi("접근 계약", "Access contract"), "text-fg", api.access],
                      [bi("권리 확인", "Rights gate"), "text-good", api.rightsGate],
                      [bi("실패·복구", "Failure and recovery"), "text-warn", api.resilience],
                    ] as const).map(([term, tone, value]) => (
                      <div key={term}>
                        <dt className={`font-bold ${tone}`}>{term}</dt>
                        <dd className="mt-1 text-fg-2">{bi(value.ko, value.en)}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3 grid gap-2">
                    {api.evidence.map((item) => (
                      <code key={item.path} className="eng-code block max-w-full break-all rounded-xl px-3 py-2 font-mono text-xs">{item.path}</code>
                    ))}
                  </div>
                  <a
                    href={api.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-panel px-3 py-2 text-xs font-bold text-fg-2 transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {bi("공식 API 문서", "Official API documentation")}
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                </article>
              ))}
            </div>
          </EngineeringFold>

          <EngineeringFold titleId="field-notes-review-title" title={bi("기준일과 이어 볼 자료", "Review date and next reading")} icon={ShieldCheck}>
            <p className="text-sm leading-7 text-fg-2">
              {formatI18nTemplate(String(bi(
                "이 페이지는 {value0} 저장소 구현과 공식 자료를 기준으로 합니다. 실제로 도입할 때는 공식 문서와 라이선스, 가격, 브라우저 호환성을 다시 확인해야 합니다.",
                "This page reflects repository implementation and official material reviewed on {value0}; recheck docs, licenses, pricing and compatibility before adopting.",
              )), { value0: implementationInventory.reviewedAt })}
            </p>
            <Link href="/about/technology/references#reference-products" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-accent hover:underline">
              {bi("참고한 제품 보기", "See reference products")}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </EngineeringFold>
        </div>
      </EngineeringLongformLayout>
      </div>
    </EngineeringPageFrame>
  );
}
