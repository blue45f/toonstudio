import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  BookOpenCheck,
  BrainCircuit,
  CircleDot,
  Compass,
  Download,
  FileJson,
  GitBranch,
  Globe2,
  Import,
  ListChecks,
  Network,
  RefreshCcw,
  Settings2,
  ShieldCheck,
  TimerReset,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  Suspense,
  useEffect,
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
import { StoryworldCausalityVisualHud } from "./StoryworldCausalityVisualHud";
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
  STUDIO_STORYWORLD_SCHEMA_VERSION,
  analyzeStoryworldProject,
  type StoryworldProject,
} from "./studio-storyworld-causality";
import "./studio-storyworld-lab.css";
import "../studio-shell/creator-workflow-surfaces.css";

import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const CHECKER_LENSES = [
  { id: "timeline-paradox-guard", ko: "타임라인 역설 가드", en: "Timeline Paradox Guard" },
  { id: "faction-relation-matrix", ko: "세력 관계 매트릭스", en: "Faction Relation Matrix" },
  { id: "dialogue-45char-pacing", ko: "말풍선 45자 호흡 점검", en: "45-Char Balloon Pacing" },
] as const;

const CANON_SCOPES = [
  { id: "season1-main-arc", ko: "시즌 1 본편 정사", en: "Season 1 Main Canon" },
  { id: "spinoff-multiverse", ko: "외전·멀티버스 분기", en: "Spinoff Multiverse" },
  { id: "foreshadow-payoff-ledger", ko: "복선 회수 원장", en: "Foreshadow Payoff Ledger" },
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

type StoryworldTab =
  | "plausibility"
  | "overview"
  | "settings"
  | "universe"
  | "issues"
  | "multiverse"
  | "knowledge"
  | "contracts"
  | "ip-expansion"
  | "capabilities"
  | "json";

type SaveState = "idle" | "saved" | "error";


type StoryworldCoreGroupId =
  | "plausibility"
  | "plot-timeline"
  | "characters-relations"
  | "world-foreshadow";

const TAB_ITEMS: readonly {
  readonly id: StoryworldTab;
  readonly label: string;
  readonly icon: typeof Network;
}[] = [
  { id: "plausibility", label: "개연성 점검", icon: ListChecks },
  { id: "overview", label: "대시보드", icon: Network },
  { id: "settings", label: "설정 관리", icon: Settings2 },
  { id: "universe", label: "공유 세계관", icon: Globe2 },
  { id: "issues", label: "모순·위험", icon: AlertTriangle },
  { id: "multiverse", label: "다른 전개", icon: GitBranch },
  { id: "knowledge", label: "인물 지식", icon: Users },
  { id: "contracts", label: "복선 약속", icon: BookOpenCheck },
  { id: "ip-expansion", label: "IP 확장 스튜디오", icon: TrendingUp },
  { id: "capabilities", label: "창의 기능 지도", icon: Compass },
  { id: "json", label: "설정 파일", icon: FileJson },
];

const CORE_GROUPS: readonly {
  readonly id: StoryworldCoreGroupId;
  readonly label: string;
  readonly icon: typeof Network;
  readonly defaultTab: StoryworldTab;
  readonly tabs: readonly StoryworldTab[];
}[] = [
  {
    id: "plausibility",
    label: "개연성 점검",
    icon: ListChecks,
    defaultTab: "plausibility",
    tabs: ["plausibility"],
  },
  {
    id: "plot-timeline",
    label: "플롯·타임라인",
    icon: Network,
    defaultTab: "overview",
    tabs: ["overview", "issues", "multiverse"],
  },
  {
    id: "characters-relations",
    label: "캐릭터·관계",
    icon: Users,
    defaultTab: "settings",
    tabs: ["settings", "knowledge"],
  },
  {
    id: "world-foreshadow",
    label: "세계관·복선",
    icon: Globe2,
    defaultTab: "contracts",
    tabs: ["contracts", "universe"],
  },
];

const ADVANCED_TABS: readonly StoryworldTab[] = ["json", "ip-expansion", "capabilities"];

function tabItemById(id: StoryworldTab) {
  return TAB_ITEMS.find((item) => item.id === id) ?? TAB_ITEMS[0]!;
}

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
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const activeLens = CHECKER_LENSES.find((item) => item.id === checkerLens) ?? CHECKER_LENSES[0];
  const activeScope = CANON_SCOPES.find((item) => item.id === canonScope) ?? CANON_SCOPES[0];

  return (
    <section
      data-testid="storyworld-rea-continuity-bar"
      data-own-control-size=""
      aria-label={pickLang("스토리월드 연속성 및 정사 범위 워크벤치", "Storyworld Continuity & Canon Scope Workbench")}
      className="mb-5 break-keep [overflow-wrap:break-word] rounded-2xl border border-line bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono text-xs font-semibold text-accent">
            {pickLang("세계관 연속성 · 인과 역설 & 복선 원장", "STORYWORLD CONTINUITY · CAUSALITY & FORESHADOW LEDGER")}
          </p>
          <p className="mt-1.5 text-xs font-medium leading-[1.6] tracking-[-0.01em] text-fg">
            {pickLang(
              "타임라인 역설, 세력 관계, 말풍선 호흡 렌즈와 정사·멀티버스 범위를 교차 점검해요.",
              "Cross-check timeline paradoxes, faction matrices, and 45-char pacing across canon scopes.",
            )}
          </p>
        </div>
      </div>
      <div
        role="group"
        aria-label={pickLang("점검 렌즈 프리셋", "Checker Lens Presets")}
        className="mt-3 flex flex-nowrap items-center gap-2 overflow-x-auto border-t border-line/60 pb-1 pt-3 sm:flex-wrap sm:overflow-visible sm:pb-0"
      >
        <span className="shrink-0 text-xs font-semibold text-fg-2">
          {pickLang("점검 렌즈:", "Checker Lens:")}
        </span>
        {CHECKER_LENSES.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`storyworld-rea-lens-${item.id}`}
            aria-pressed={checkerLens === item.id}
            onClick={() => setCheckerLens(item.id)}
            className={
              checkerLens === item.id
                ? "min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-xl bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                : "min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-xl bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            }
          >
            {pickLang(item.ko, item.en)}
          </button>
        ))}
      </div>
      <div
        role="group"
        aria-label={pickLang("정사 범위 프리셋", "Canon Scope Presets")}
        className="mt-2 flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
      >
        <span className="shrink-0 text-xs font-semibold text-fg-2">
          {pickLang("정사 범위:", "Canon Scope:")}
        </span>
        {CANON_SCOPES.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`storyworld-rea-scope-${item.id}`}
            aria-pressed={canonScope === item.id}
            onClick={() => setCanonScope(item.id)}
            className={
              canonScope === item.id
                ? "min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-xl bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                : "min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-xl bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            }
          >
            {pickLang(item.ko, item.en)}
          </button>
        ))}
      </div>
      <p
        data-testid="storyworld-rea-status"
        aria-live="polite"
        className="mt-3 rounded-xl bg-panel px-3 py-2 font-mono text-xs leading-[1.6] text-fg-2"
      >
        {pickLang(
          `렌즈: ${activeLens.ko} (${checkerLens}) · 범위: ${activeScope.ko} (${canonScope})`,
          `Lens: ${activeLens.en} (${checkerLens}) · Scope: ${activeScope.en} (${canonScope})`,
        )}
      </p>
    </section>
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
        {reaBar}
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
  const [advancedDrawerOpen, setAdvancedDrawerOpen] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const activeCoreGroup = CORE_GROUPS.find((group) => group.tabs.includes(activeTab)) ?? null;
  const isAdvancedTab = ADVANCED_TABS.includes(activeTab);
  const result = useMemo(() => analyzeStoryworldProject(project), [project]);
  const continuityIssues = useMemo(() => analyzeStoryworldContinuity(project), [project]);
  const backHref = editorHref(workId, remixSourceWorkId);
  const documentScope = workId !== null ? `작품 ${workId}` : remixSourceWorkId !== null ? `리믹스 ${remixSourceWorkId}` : "로컬 초안";

  useEffect(() => {
    const previous = document.title;
    document.title = `${project.title} · 스토리월드 인과관계 랩`;
    return () => { document.title = previous; };
  }, [project.title]);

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

  const openInSettings = (kind: "character" | "fact" | "scene", id: string) => {
    setSettingsFocus({ kind, id, nonce: Date.now() });
    setActiveTab("settings");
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
      setStatusText(frozenStatus2Text("studio.frozenStatus2.world.importFailed", { detail: friendlyStoryworldFileError(caught) }, "불러오지 못했어요. {detail}"));
    }
  };

  return (
    <div className="storyworld-shell [word-break:keep-all]" data-creator-workflow="storyworld">
      <header className="storyworld-topbar" data-own-control-size="">
        <div className="storyworld-topbar__brand">
          <Link aria-label="Studio 편집기로 돌아가기" className="storyworld-icon-button min-h-11 min-w-11" href={backHref}>
            <ArrowLeft aria-hidden size={19} />
          </Link>
          <div className="storyworld-brand-mark" aria-hidden><Network size={20} /></div>
          <div>
            <span>TOONSTUDIO</span>
            <strong>스토리월드 인과관계 랩</strong>
          </div>
        </div>
        <div className="storyworld-topbar__actions" role="group" aria-label="세계관 설정 파일 작업">
          <span className={`storyworld-save-state storyworld-save-state--${saveState}`}>
            {saveState === "error" ? <AlertTriangle aria-hidden size={14} /> : <ShieldCheck aria-hidden size={14} />}
            {saveState === "error" ? frozenStatus2Text("studio.frozenStatus2.world.saveFailedBadge", "저장 실패") : saveState === "saved" ? frozenStatus2Text("studio.frozenStatus2.world.savedBadge", "로컬 저장됨") : frozenStatus2Text("studio.frozenStatus2.world.analyzingBadge", "분석 중")}
          </span>
          <button className="storyworld-button min-h-11" onClick={() => setImportWizardOpen(true)} type="button"><Import aria-hidden size={16} /> 설정 불러오기</button>
          <button className="storyworld-button min-h-11" onClick={exportProject} type="button"><Download aria-hidden size={16} /> 설정 파일로 저장</button>
          <button className="storyworld-button min-h-11" onClick={exportReceipt} type="button"><BadgeCheck aria-hidden size={16} /> 점검 기록 저장</button>
          <input aria-label="세계관 설정 파일 고르기" accept="application/json,.json" className="sr-only" onChange={importProject} ref={importRef} type="file" />
        </div>
      </header>

      <div className="storyworld-body">
        <aside className="storyworld-sidebar" data-own-control-size="">
          <div className="storyworld-project-card">
            <span>{documentScope}</span>
            <strong>{project.title}</strong>
            <small>{project.id === STORYWORLD_DEMO_PROJECT.id ? "예시 데이터 · " : "이 기기에서 작업 중 · "}{project.scenes.length}개 장면 · {project.characters.length}명 · {project.facts.length}개 사실</small>
          </div>
          <nav aria-label="스토리월드 랩 섹션">
            {CORE_GROUPS.map((group) => {
              const Icon = group.icon;
              const isCurrent = group.tabs.includes(activeTab);
              const showIssueBadge = group.id === "plot-timeline" && result.issues.length > 0;
              return (
                <button
                  aria-current={isCurrent ? "page" : undefined}
                  className="min-h-11"
                  key={group.id}
                  onClick={() => {
                    if (!isCurrent) setActiveTab(group.defaultTab);
                  }}
                  type="button"
                >
                  <Icon aria-hidden size={17} />
                  <span>{group.label}</span>
                  {showIssueBadge ? <em>{result.issues.length}</em> : null}
                </button>
              );
            })}
          </nav>
          <details
            className="storyworld-advanced-drawer"
            data-storyworld-advanced-drawer="true"
            open={advancedDrawerOpen || isAdvancedTab}
            onToggle={(event) => {
              if (event.target === event.currentTarget) {
                setAdvancedDrawerOpen(event.currentTarget.open);
              }
            }}
          >
            <summary className="storyworld-advanced-drawer__summary min-h-11">
              <span>고급 · JSON 설정</span>
            </summary>
            <div className="storyworld-advanced-drawer__list" role="group" aria-label="고급 및 설정 파일">
              {ADVANCED_TABS.map((tabId) => {
                const tab = tabItemById(tabId);
                const Icon = tab.icon;
                return (
                  <button
                    aria-current={activeTab === tab.id ? "page" : undefined}
                    className="storyworld-advanced-drawer__item min-h-11"
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    type="button"
                  >
                    <Icon aria-hidden size={16} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </details>
          <div className="storyworld-sidebar__footer">
            <button className="min-h-11" onClick={reset} type="button"><RefreshCcw aria-hidden size={15} /> 데모 초기화</button>
            <p><TimerReset aria-hidden size={14} /> 분석은 네트워크 없이 이 탭에서 실행돼요.</p>
          </div>
        </aside>

        <div className="storyworld-main">
          {importWizardOpen ? (
            <section aria-labelledby="storyworld-import-wizard-title" className="storyworld-checkup" data-own-control-size="">
              <div className="storyworld-checkup__heading">
                <h2 id="storyworld-import-wizard-title">설정 불러오기</h2>
                <p>현재 설정을 먼저 백업한 뒤 JSON 파일을 선택하면 대시보드에서 즉시 재점검해요.</p>
              </div>
              <div className="storyworld-branch-controls" role="group" aria-label="설정 불러오기 작업">
                <button className="storyworld-button storyworld-button--primary min-h-11" onClick={() => { setImportWizardOpen(false); importRef.current?.click(); }} type="button">
                  <Import aria-hidden size={16} /> 파일 고르기
                </button>
                <button className="storyworld-button min-h-11" onClick={exportProject} type="button">
                  <Download aria-hidden size={16} /> 지금 설정 파일로 저장
                </button>
                <button className="storyworld-button min-h-11" onClick={() => setImportWizardOpen(false)} type="button">취소</button>
              </div>
            </section>
          ) : null}
          <div className="storyworld-page-heading">
            <div>
              <span className="storyworld-eyebrow">{documentScope} · 원고와 따로 다듬고, 작품 준비도에 반영되는 세계관 설정</span>
              <h1>{TAB_ITEMS.find((tab) => tab.id === activeTab)?.label}</h1>
            </div>
            <div className="storyworld-run-badge">
              <BrainCircuit aria-hidden size={18} />
              <span>확인할 점 <strong>{result.issues.length}개</strong></span>
            </div>
          </div>

          {activeCoreGroup && activeCoreGroup.tabs.length > 1 ? (
            <div
              className="storyworld-subtabs"
              role="tablist"
              aria-label={`${activeCoreGroup.label} 세부 보기`}
            >
              {activeCoreGroup.tabs.map((tabId) => {
                const tab = tabItemById(tabId);
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className="storyworld-subtab min-h-11"
                  >
                    <Icon aria-hidden size={15} />
                    <span>{tab.label}</span>
                    {tab.id === "issues" && result.issues.length > 0 ? <em>{result.issues.length}</em> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {reaBar}
          <StoryworldCausalityVisualHud
            sceneCount={project.scenes.length}
            characterCount={project.characters.length}
            factCount={project.facts.length}
            issueCount={result.issues.length + continuityIssues.length}
          />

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
      <div aria-live="polite" className="storyworld-statusbar">
        <CircleDot aria-hidden size={13} />
        <span>{statusText}</span>
        <span>설정 형식 v{STUDIO_STORYWORLD_SCHEMA_VERSION}</span>
      </div>
    </div>
  );
}
