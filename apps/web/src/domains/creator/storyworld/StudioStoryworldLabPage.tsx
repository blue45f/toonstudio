import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  CircleDot,
  Download,
  FileJson,
  Import,
  RefreshCcw,
  ShieldCheck,
  TimerReset,
} from "lucide-react";
import {
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";

import { loadStoryworldIssueDispositions, saveStoryworldIssueDispositions } from "./disposition-store";
import { frozenStatus2Text } from "../status-i18n/studio-collaboration-publish-status-i18n";
import { storyworldDraftStore } from "./draft-store";
import { IssuesTab } from "./StudioStoryworldIssues";
import {
  CapabilitiesTab,
  ContractsTab,
  JsonTab,
  KnowledgeTab,
  MultiverseTab,
  OverviewTab,
} from "./StudioStoryworldLabTabs";
import { StoryworldCausalityVisualHud, type StoryworldSummaryTarget } from "./StoryworldCausalityVisualHud";
import { StudioIpExpansionPanel } from "./StudioIpExpansionPanel";
import { StudioStoryPreRenderContiGate } from "./StudioStoryPreRenderContiGate";
import { StudioStoryworldSettings, type StoryworldSettingsFocus } from "./StudioStoryworldSettings";
import { StudioStoryworldUniverse } from "./StudioStoryworldUniverse";
import { analyzeStoryworldContinuity } from "./studio-storyworld-continuity";
import {
  clearStoryworldIssueDisposition,
  upsertStoryworldIssueDisposition,
  type StoryworldIssueDispositionDocument,
  type StoryworldIssueDispositionStatus,
} from "./studio-storyworld-issue-dispositions";
import {
  friendlyStoryworldFileError,
  parseStoryworldProject,
} from "./studio-storyworld-document";
import { projectStoryworldToStudioProjectStory } from "./studio-storyworld-project-projection";
import { updateStudioProjectStory } from "../project/project-feature-adapters";
import {
  STORYWORLD_DEMO_PROJECT,
  analyzeStoryworldProject,
  type StoryworldProject,
} from "./studio-storyworld-causality";
import "./studio-storyworld-lab.css";
import "../studio-shell/creator-workflow-surfaces.css";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { StoryworldNavigation, StoryworldSubtabs } from "./StoryworldNavigation";
import { useStoryworldSections, type StoryworldTab } from "./use-storyworld-sections";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const CHECKER_LENSES = [
  { id: "timeline-paradox-guard", ko: "시간 순서", en: "Timeline" },
  { id: "faction-relation-matrix", ko: "세력 관계", en: "Factions" },
  { id: "dialogue-45char-pacing", ko: "말풍선 45자", en: "45-character bubbles" },
] as const;

const CANON_SCOPES = [
  { id: "season1-main-arc", ko: "시즌 1 본편", en: "Season 1" },
  { id: "spinoff-multiverse", ko: "외전·다른 전개", en: "Side stories" },
  { id: "foreshadow-payoff-ledger", ko: "복선 회수", en: "Payoffs" },
] as const;

// 개연성 점검 허브는 처음 열 때 내려받는다. 랩의 다른 탭을 쓰는 사람의 첫 화면을 무겁게 하지 않기 위해서다.
const StudioStoryPlausibilityHub = lazyRetry(
  () => import("./plausibility/StudioStoryPlausibilityHub").then((module) => ({ default: module.StudioStoryPlausibilityHub })),
  "StudioStoryPlausibilityHub",
);

export interface StudioStoryworldLabPageProps {
  readonly workId: string | null;
  readonly remixSourceWorkId: string | null;
  /** 주소의 ?view=(plausibility|settings) 로 들어왔을 때 해당 탭에서 시작한다. */
  readonly initialView?: "plausibility" | "settings" | null;
}

type SaveState = "idle" | "saved" | "error";

const STORYWORLD_DEMO_SEED_FLAG = "toonSpectrumDemoSeed";

function cloneDemoProject(): StoryworldProject {
  const project = JSON.parse(JSON.stringify(STORYWORLD_DEMO_PROJECT)) as StoryworldProject;
  return { ...project, metadata: { ...project.metadata, [STORYWORLD_DEMO_SEED_FLAG]: true } };
}

function authoredStoryworldProject(project: StoryworldProject): StoryworldProject {
  const metadata = { ...project.metadata, [STORYWORLD_DEMO_SEED_FLAG]: false };
  return { ...project, metadata };
}

function isDemoStoryworldSeed(project: StoryworldProject): boolean {
  return project.metadata?.[STORYWORLD_DEMO_SEED_FLAG] === true;
}

function projectStorageKey(workId: string | null, remixSourceWorkId: string | null): string {
  const scope = workId !== null
    ? `work:${workId}`
    : remixSourceWorkId !== null
      ? `remix:${remixSourceWorkId}`
      : "draft";
  return `toonspectrum:storyworld-lab:v1:${scope}`;
}

function editorHref(workId: string | null, remixSourceWorkId: string | null): string {
  if (workId !== null) return `/studio/work/${encodeURIComponent(workId)}/canvas`;
  if (remixSourceWorkId !== null) return `/studio/remix/${encodeURIComponent(remixSourceWorkId)}/canvas`;
  return "/studio";
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([`${JSON.stringify(value, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

type CheckerLensId = (typeof CHECKER_LENSES)[number]["id"];
type CanonScopeId = (typeof CANON_SCOPES)[number]["id"];

function StoryworldReaContinuityBar({
  checkerLens,
  setCheckerLens,
  canonScope,
  setCanonScope,
}: {
  readonly checkerLens: CheckerLensId;
  readonly setCheckerLens: (next: CheckerLensId) => void;
  readonly canonScope: CanonScopeId;
  readonly setCanonScope: (next: CanonScopeId) => void;
}) {
  const t = useBilingual("storyworld");
  const activeLens = CHECKER_LENSES.find((item) => item.id === checkerLens) ?? CHECKER_LENSES[0];
  const activeScope = CANON_SCOPES.find((item) => item.id === canonScope) ?? CANON_SCOPES[0];
  const optionClass = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg-2 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  return (
    <details
      data-testid="storyworld-rea-continuity-bar"
      data-own-control-size=""
      className="mb-4 break-keep rounded-xl border border-line bg-panel px-3 text-sm [overflow-wrap:anywhere]"
    >
      <summary className="min-h-11 cursor-pointer py-3">
        <strong className="mr-2">{t("콘티 점검 기준", "Storyboard checks")}</strong>
        <span className="text-fg-2" data-testid="storyworld-rea-status" aria-live="polite">
          {t(activeLens.ko, activeLens.en)} · {t(activeScope.ko, activeScope.en)}
        </span>
      </summary>
      <p className="mt-1 text-sm leading-relaxed text-fg-2">
        {t("선택한 항목과 범위는 콘티에서 캔버스나 3D 배경을 열 때 링크에 담겨요.", "Your selections are included in the canvas and 3D links from the storyboard.")}
      </p>
      <div role="group" aria-label={t("점검 항목", "Check type")} className="my-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-fg">{t("항목", "Check")}</span>
        {CHECKER_LENSES.map((item) => (
          <button key={item.id} type="button" className={optionClass} data-testid={`storyworld-rea-lens-${item.id}`}
            aria-pressed={checkerLens === item.id} onClick={() => setCheckerLens(item.id)}>
            {t(item.ko, item.en)}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t("이야기 범위", "Story scope")} className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-fg">{t("범위", "Scope")}</span>
        {CANON_SCOPES.map((item) => (
          <button key={item.id} type="button" className={optionClass} data-testid={`storyworld-rea-scope-${item.id}`}
            aria-pressed={canonScope === item.id} onClick={() => setCanonScope(item.id)}>
            {t(item.ko, item.en)}
          </button>
        ))}
      </div>
    </details>
  );
}

export function StudioStoryworldLabPage(props: StudioStoryworldLabPageProps) {
  useDocumentTitle("스토리월드 인과관계 랩 · Studio");
  const key = projectStorageKey(props.workId, props.remixSourceWorkId);
  const [loaded, setLoaded] = useState<{ key: string; project: StoryworldProject } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [checkerLens, setCheckerLens] = useState<CheckerLensId>("timeline-paradox-guard");
  const [canonScope, setCanonScope] = useState<CanonScopeId>("season1-main-arc");
  useEffect(() => {
    let active = true;
    setLoaded(null);
    setError(null);
    void storyworldDraftStore.load(key, parseStoryworldProject).then((project) => {
      if (active) setLoaded({ key, project: project ?? cloneDemoProject() });
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : frozenStatus2Text("studio.frozenStatus2.world.storageOpenFailed", "저장소를 열 수 없어요."));
    });
    return () => { active = false; };
  }, [key, attempt]);
  const reaBar = (
    <StoryworldReaContinuityBar
      checkerLens={checkerLens}
      setCheckerLens={setCheckerLens}
      canonScope={canonScope}
      setCanonScope={setCanonScope}
    />
  );
  if (loaded === null || loaded.key !== key) {
    return (
      <div className="storyworld-main storyworld-recovery [word-break:keep-all]" data-own-control-size="" aria-busy={error === null}>
        <h1>스토리월드 인과관계 랩</h1>
        <p role={error === null ? "status" : "alert"}>
          {error === null ? frozenStatus2Text("studio.frozenStatus2.world.loadingSettings", "저장된 세계관 설정을 불러오는 중이에요.") : frozenStatus2Text("studio.frozenStatus2.world.loadSettingsFailed", "저장된 설정을 불러오지 못했어요. 저장된 내용은 그대로 뒀어요. 아래 ‘다시 불러오기’를 눌러 주세요. 계속 실패하면 편집기로 돌아가 다시 시작할 수 있어요.")}
        </p>
        {error !== null ? <button className="storyworld-button min-h-11 min-w-11" type="button" onClick={() => setAttempt((value) => value + 1)}>다시 불러오기</button> : null}
        <Link className="storyworld-button min-h-11 min-w-11" href={editorHref(props.workId, props.remixSourceWorkId)}>Studio 편집기로 돌아가기</Link>
      </div>
    );
  }
  return (
    <StudioStoryworldLabEditor
      key={key}
      {...props}
      canonScope={canonScope}
      checkerLens={checkerLens}
      initialProject={loaded.project}
      reaBar={reaBar}
    />
  );
}

function StudioStoryworldLabEditor({
  workId,
  remixSourceWorkId,
  initialProject,
  initialView = null,
  checkerLens,
  canonScope,
  reaBar,
}: StudioStoryworldLabPageProps & {
  readonly initialProject: StoryworldProject;
  readonly checkerLens: CheckerLensId;
  readonly canonScope: CanonScopeId;
  readonly reaBar: ReactNode;
}) {
  const storageKey = useMemo(() => projectStorageKey(workId, remixSourceWorkId), [workId, remixSourceWorkId]);
  const [project, setProject] = useState<StoryworldProject>(initialProject);
  const [activeTab, setActiveTab] = useState<StoryworldTab>(
    initialView === "plausibility" || initialView === "settings" ? initialView : "overview",
  );
  const [settingsFocus, setSettingsFocus] = useState<StoryworldSettingsFocus | null>(null);
  const [issueDispositions, setIssueDispositions] = useState<StoryworldIssueDispositionDocument | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [statusText, setStatusText] = useState(frozenStatus2Text("studio.frozenStatus2.world.initialStatus", "세계관 점검 준비됨"));
  const [importWizardOpen, setImportWizardOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const t = useBilingual("storyworld");
  const contentId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const importTitleRef = useRef<HTMLHeadingElement>(null);
  const fileMenu = useRef<HTMLDivElement>(null);
  const { group, groups, tabs, current } = useStoryworldSections(activeTab);
  useEffect(() => {
    if (importWizardOpen) importTitleRef.current?.focus();
  }, [importWizardOpen]);
  const importRef = useRef<HTMLInputElement>(null);
  const result = useMemo(() => analyzeStoryworldProject(project), [project]);
  const continuityIssues = useMemo(() => analyzeStoryworldContinuity(project), [project]);
  const issueCount = result.issues.length + continuityIssues.length;
  const backHref = editorHref(workId, remixSourceWorkId);
  const documentScope = workId !== null ? t(`작품 ${workId}`, `Work ${workId}`) : remixSourceWorkId !== null ? t(`리믹스 ${remixSourceWorkId}`, `Remix ${remixSourceWorkId}`) : t("로컬 초안", "Local draft");

  useEffect(() => {
    const previous = document.title;
    document.title = t(`${project.title} · 스토리월드`, `${project.title} · Storyworld`);
    return () => { document.title = previous; };
  }, [project.title, t]);

  useEffect(() => {
    let active = true;
    setSaveState("idle");
    // Complete settings edits queue immediately; only obsolete UI receipts are cancelled.
    void storyworldDraftStore.save(storageKey, project).then(() => {
      let readinessProjected: boolean | null = workId && !isDemoStoryworldSeed(project) ? true : null;
      if (readinessProjected !== null && workId && typeof window !== "undefined") {
        try {
          updateStudioProjectStory(
            window.localStorage,
            workId,
            projectStoryworldToStudioProjectStory(project, workId),
            { target: window },
          );
        } catch {
          readinessProjected = false;
        }
      }
      if (!active) return;
      setSaveState("saved");
      setStatusText(readinessProjected === null ? (workId ? frozenStatus2Text("studio.frozenStatus2.world.savedExampleNotProjected", "예시 세계관은 저장했지만 실제 작품 준비도에는 반영하지 않았어요.") : frozenStatus2Text("studio.frozenStatus2.world.savedToDevice", "이 기기에 세계관 설정을 저장했어요.")) : readinessProjected ? frozenStatus2Text("studio.frozenStatus2.world.savedAndProjected", "이 기기에 세계관 설정을 저장하고 작품 준비도에 반영했어요.") : frozenStatus2Text("studio.frozenStatus2.world.savedNotProjected", "세계관 설정은 저장했지만 작품 준비도에는 반영하지 못했어요. 편집기로 돌아가 작품을 다시 연 뒤 확인해 주세요."));
    }).catch(() => {
      if (!active) return;
      setSaveState("error");
      setStatusText(frozenStatus2Text("studio.frozenStatus2.world.saveFailed", "설정을 저장하지 못했어요. 지금 고친 내용은 이 화면에만 남아 있으니, 화면을 닫기 전에 ‘설정 파일로 저장’으로 보관해 주세요."));
    });
    return () => { active = false; };
  }, [project, storageKey, workId]);

  useEffect(() => {
    let active = true;
    void loadStoryworldIssueDispositions(storageKey).then((loaded) => {
      if (active) setIssueDispositions(loaded);
    }).catch(() => {
      // 처리 기록을 열 수 없어도 진단 자체는 계속 보여 준다. 기록만 비어 있는 것으로 취급한다.
      if (active) setIssueDispositions({ version: 1, scopeKey: storageKey, dispositions: [] });
    });
    return () => { active = false; };
  }, [storageKey]);

  const persistDispositions = (next: StoryworldIssueDispositionDocument) => {
    setIssueDispositions(next);
    void saveStoryworldIssueDispositions(next).catch(() => {
      setStatusText(frozenStatus2Text("studio.frozenStatus2.world.dispositionSaveFailed", "이슈 처리 상태를 저장하지 못했어요. 현재 표시는 이 탭에만 남아 있어요. 잠시 뒤 다시 눌러 주세요."));
    });
  };

  const setDisposition = (issueKey: string, status: StoryworldIssueDispositionStatus, note?: string) => {
    const base = issueDispositions ?? { version: 1 as const, scopeKey: storageKey, dispositions: [] };
    persistDispositions(upsertStoryworldIssueDisposition(base, {
      issueKey,
      status,
      ...(note ? { note } : {}),
      updatedAtIso: new Date().toISOString(),
    }));
  };

  const clearDisposition = (issueKey: string) => {
    if (!issueDispositions) return;
    persistDispositions(clearStoryworldIssueDisposition(issueDispositions, issueKey));
  };

  const focusHeading = () => window.requestAnimationFrame(() => headingRef.current?.focus());
  const openInSettings = (kind: StoryworldSettingsFocus["kind"], id: string) => {
    setSettingsFocus({ kind, id, nonce: Date.now() });
    setActiveTab("settings");
    focusHeading();
  };

  const openSummaryItem = (target: StoryworldSummaryTarget) => {
    if (target === "issues") {
      setActiveTab("issues");
      focusHeading();
    } else {
      const entries = { scene: project.scenes, fact: project.facts, character: project.characters };
      openInSettings(target, entries[target][0]?.id ?? "");
    }
  };
  const closeImport = () => {
    setImportWizardOpen(false);
    fileMenu.current?.querySelector("button")?.focus();
  };
  const reset = () => {
    setProject(cloneDemoProject());
    setStatusText(frozenStatus2Text("studio.frozenStatus2.world.resetToExample", "예시 세계관으로 되돌렸어요."));
  };
  const exportProject = () => {
    downloadJson(`${project.id}.storyworld.json`, project);
    setStatusText(frozenStatus2Text("studio.frozenStatus2.world.fileSaved", "설정 파일을 저장했어요. ‘설정 불러오기’에서 같은 파일을 골라 다시 불러올 수 있어요."));
  };
  const exportReceipt = () => {
    downloadJson(`${project.id}.storyworld-receipt.json`, result.receipt);
    setStatusText(frozenStatus2Text("studio.frozenStatus2.world.receiptSaved", "점검 기록 파일을 저장했어요."));
  };
  const importProject = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw new Error(frozenStatus2Text("studio.frozenStatus2.world.fileTooLarge", "스토리월드 JSON은 1MB 이하여야 해요."));
      const next = authoredStoryworldProject(parseStoryworldProject(await file.text()));
      setProject(next);
      setActiveTab("overview");
      setStatusText(frozenStatus2Text("studio.frozenStatus2.world.importedSettings", { title: next.title }, "‘{title}’ 설정을 불러와 다시 점검했어요. 대시보드에서 결과를 확인하세요."));
    } catch (caught) {
      setImportError(frozenStatus2Text("studio.frozenStatus2.world.importFailed", { detail: friendlyStoryworldFileError(caught) }, "불러오지 못했어요. {detail}"));
    }
  };

  return (
    <div className="storyworld-shell [word-break:keep-all]" data-creator-workflow="storyworld">
      <header className="storyworld-topbar" data-own-control-size="">
        <div className="storyworld-topbar__brand">
          <Link aria-label={t("Studio 편집기로 돌아가기", "Back to Studio")} className="storyworld-icon-button min-h-11 min-w-11" href={backHref}>
            <ArrowLeft aria-hidden size={19} />
          </Link>
          <strong>{t("스토리월드", "Storyworld")}</strong>
        </div>
        <div ref={fileMenu} className="storyworld-topbar__actions" role="group" aria-label={t("세계관 설정 파일 작업", "Storyworld files")}>
          <span className={`storyworld-save-state storyworld-save-state--${saveState}`}>
            {saveState === "error" ? <AlertTriangle aria-hidden size={14} /> : <ShieldCheck aria-hidden size={14} />}
            {saveState === "error" ? frozenStatus2Text("studio.frozenStatus2.world.saveFailedBadge", "저장 실패") : saveState === "saved" ? frozenStatus2Text("studio.frozenStatus2.world.savedBadge", "로컬 저장됨") : frozenStatus2Text("studio.frozenStatus2.world.analyzingBadge", "분석 중")}
          </span>
          <MoreMenu
            label={t("세계관 파일", "Story files")}
            text={t("파일", "Files")}
            icon={FileJson}
            items={[
              { id: "open", label: t("설정 불러오기", "Import settings"), icon: Import, onSelect: () => { setImportError(null); setImportWizardOpen(true); }, opensPanel: true },
              { id: "save", label: t("설정 파일로 저장", "Save settings file"), icon: Download, onSelect: exportProject },
              { id: "receipt", label: t("점검 기록 저장", "Save check report"), icon: BadgeCheck, onSelect: exportReceipt },
            ]}
          />
          <input aria-label={t("세계관 설정 파일 고르기", "Select a story file")} accept="application/json,.json" hidden onChange={importProject} ref={importRef} type="file" />
        </div>
      </header>

      <div className="storyworld-body">
        <aside className="storyworld-sidebar" data-own-control-size="">
          <div className="storyworld-project-card">
            <span>{documentScope}</span>
            <strong>{project.title}</strong>
            <small>{isDemoStoryworldSeed(project) ? "예시 데이터 · " : "이 기기에서 작업 중 · "}{project.scenes.length}개 장면 · {project.characters.length}명 · {project.facts.length}개 사실</small>
          </div>
          <StoryworldNavigation active={activeTab} groups={groups} tabs={tabs} issueCount={issueCount} onSelect={setActiveTab} />
          <div className="storyworld-sidebar__footer">
            <button className="min-h-11" onClick={reset} type="button"><RefreshCcw aria-hidden size={15} /> 데모 초기화</button>
            <p><TimerReset aria-hidden size={14} /> 분석은 네트워크 없이 이 탭에서 실행돼요.</p>
          </div>
        </aside>

        <div className="storyworld-main">
          {importError && (
            <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm text-fg">
              <p className="m-0">{importError}</p>
              <button className="storyworld-button min-h-11" type="button" onClick={() => { setImportError(null); setImportWizardOpen(true); }}>
                {t("다시 고르기", "Choose again")}
              </button>
            </div>
          )}
          {saveState === "error" && (
            <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm text-fg">
              <p className="m-0">{t("저장에 실패했어요. 이 탭을 닫기 전에 설정 파일을 보관하세요.", "Save failed. Save a settings file before closing this tab.")}</p>
              <button className="storyworld-button min-h-11" type="button" onClick={exportProject}>{t("설정 파일로 저장", "Save settings file")}</button>
            </div>
          )}
          {importWizardOpen ? (
            <section aria-labelledby="storyworld-import-wizard-title" className="storyworld-checkup" data-own-control-size="">
              <div className="storyworld-checkup__heading">
                <h2 tabIndex={-1} ref={importTitleRef} id="storyworld-import-wizard-title">{t("설정 불러오기", "Import settings")}</h2>
                <p>{t("JSON 파일을 열면 지금 설정이 바뀌어요. 필요한 설정은 먼저 파일로 저장하세요.", "Opening a JSON file replaces your settings. Save a copy first if you need one.")}</p>
              </div>
              <div className="storyworld-branch-controls" role="group" aria-label="설정 불러오기 작업">
                <button className="storyworld-button storyworld-button--primary min-h-11" onClick={() => { closeImport(); importRef.current?.click(); }} type="button">
                  <Import aria-hidden size={16} /> {t("파일 고르기", "Choose file")}
                </button>
                <button className="storyworld-button min-h-11" onClick={exportProject} type="button">
                  <Download aria-hidden size={16} /> {t("지금 설정 파일로 저장", "Save current settings")}
                </button>
                <button className="storyworld-button min-h-11" onClick={closeImport} type="button">{t("취소", "Cancel")}</button>
              </div>
            </section>
          ) : null}
          <div className="storyworld-page-heading">
            <div className="min-w-0">
              <span className="storyworld-eyebrow">
                {isDemoStoryworldSeed(project) ? t("예시 작품", "Example") : t("내 작품", "My story")} · {project.title}
              </span>
              <h1 ref={headingRef} tabIndex={-1}>{current.label}</h1>
              {workId && activeTab === "overview" && (
                <p className="mb-0 mt-2 text-sm leading-relaxed text-fg-2">
                  {isDemoStoryworldSeed(project)
                    ? t("이 예시는 작품 준비도에 반영되지 않아요.", "This example does not count toward your project’s readiness.")
                    : t("원고와 별도로 저장하며 작품 준비도를 점검할 때 사용해요.", "These settings are saved separately and used for readiness checks.")}
                </p>
              )}
            </div>
          </div>

          {group && group.tabs.length > 1 && (
            <StoryworldSubtabs
              active={activeTab}
              contentId={contentId}
              group={group}
              tabs={tabs}
              issueCount={issueCount}
              onSelect={setActiveTab}
            />
          )}
          <div
            id={contentId}
            role={group && group.tabs.length > 1 ? "tabpanel" : undefined}
            aria-labelledby={group && group.tabs.length > 1 ? `${contentId}-${activeTab}` : undefined}
          >
            {activeTab === "overview" && (
              <StoryworldCausalityVisualHud
                sceneCount={project.scenes.length}
                characterCount={project.characters.length}
                factCount={project.facts.length}
                issueCount={issueCount}
                onOpen={openSummaryItem}
              />
            )}
            {(activeTab === "overview" || activeTab === "plausibility") && reaBar}
            {activeTab === "plausibility" ? (
              <Suspense fallback={<p className="storyworld-empty" role="status">{frozenStatus2Text("studio.frozenStatus2.world.plausibilityLoading", "개연성 점검을 여는 중이에요.")}</p>}>
                <StudioStoryPlausibilityHub
                  analysis={result}
                  continuityIssues={continuityIssues}
                  dispositions={issueDispositions}
                  isExampleSeed={isDemoStoryworldSeed(project)}
                  onClearDisposition={clearDisposition}
                  onExportProject={exportProject}
                  onOpenSettings={openInSettings}
                  onProjectChange={(next, message, options) => { setProject(options?.restore === true ? next : authoredStoryworldProject(next)); setStatusText(message); }}
                  onSetDisposition={setDisposition}
                  project={project}
                  scopeKey={storageKey}
                  workId={workId}
                />
              </Suspense>
            ) : null}
            {activeTab === "overview" ? <OverviewTab onEditElement={openInSettings} onOpenData={() => setActiveTab("json")} onOpenIssues={() => setActiveTab("issues")} project={project} result={result} /> : null}
            {activeTab === "overview" || activeTab === "plausibility" ? (
              <StudioStoryPreRenderContiGate
                canonScope={canonScope}
                checkerLens={checkerLens}
                onOpenSettings={openInSettings}
                project={project}
                remixSourceWorkId={remixSourceWorkId}
                result={result}
                workId={workId}
              />
            ) : null}
            {activeTab === "settings" ? (
              <StudioStoryworldSettings
                focusRequest={settingsFocus}
                onChange={(next) => { setProject(authoredStoryworldProject(next)); setStatusText(frozenStatus2Text("studio.frozenStatus2.world.settingsSaved", "설정을 저장했어요.")); }}
                project={project}
              />
            ) : null}
            {activeTab === "universe" ? <StudioStoryworldUniverse project={project} scopeKey={storageKey} workId={workId} onProjectChange={(next) => { setProject(authoredStoryworldProject(next)); setStatusText("조직 세계관 캐릭터를 로컬 설정으로 복사했어요."); }} /> : null}
            {activeTab === "issues" ? (
              <IssuesTab
                continuityIssues={continuityIssues}
                dispositions={issueDispositions}
                onClearDisposition={clearDisposition}
                onFixContinuity={(issue) => openInSettings(issue.target.kind, issue.target.id)}
                onSetDisposition={setDisposition}
                result={result}
              />
            ) : null}
            {activeTab === "multiverse" ? <MultiverseTab project={project} result={result} /> : null}
            {activeTab === "knowledge" ? <KnowledgeTab project={project} result={result} /> : null}
            {activeTab === "contracts" ? <ContractsTab result={result} /> : null}
            {activeTab === "ip-expansion" ? (
              <StudioIpExpansionPanel
                initialProfile={{
                  workTitle: project.title,
                  genre: "스토리월드 연동 웹툰",
                  publishedEpisodes: Math.max(1, project.scenes.length),
                  cumulativeViews: 1_200_000,
                  hasCharacterSheets: project.characters.length > 0,
                  hasStoryBible: project.facts.length > 0,
                  hasCleanRightsBom: true,
                  has3dWorldAssets: true,
                  hasVoiceCastPlan: false,
                }}
                onExportPitchBible={(markdown) => {
                  downloadJson(`${project.id}.ip-pitch-bible.json`, { title: project.title, markdown });
                  setStatusText("IP 확장 피치 바이블을 내보냈어요.");
                }}
              />
            ) : null}
            {activeTab === "capabilities" ? <CapabilitiesTab /> : null}
            {activeTab === "json" ? <JsonTab onApply={(next) => { setProject(authoredStoryworldProject(next)); setStatusText(frozenStatus2Text("studio.frozenStatus2.world.appliedSettings", "설정 변경을 적용해 다시 점검했어요. 대시보드에서 결과를 확인하세요.")); }} project={project} /> : null}
          </div>
        </div>
      </div>
      <div aria-live="polite" className="storyworld-statusbar">
        <CircleDot aria-hidden size={13} />
        <span>{statusText}</span>

      </div>
    </div>
  );
}
