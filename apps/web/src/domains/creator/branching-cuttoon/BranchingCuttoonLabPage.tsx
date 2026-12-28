"use no memo";
// 문구는 useBranchingT()(useT 를 감싼 훅)가 돌려주는 해소 함수 t 로 만든다. 같은 언어에서는 t 가 그대로라서 React Compiler 가 t 호출
// 결과를 캐시하면, 나중에 도착하는 런타임 번역이 열려 있는 화면에 반영되지 않는다. 그래서 이 화면의 컴포넌트 파일은 메모이제이션에서 뺀다.

import {
  createBranchingGraph,
  validateBranchingCuttoon,
  type BranchingCuttoonGraph,
  type BranchingIssue,
} from "./model";
import { ArrowDownUp, ClipboardCheck, CloudUpload, FileJson, FilePlus2, FileSpreadsheet, Pencil, Play, SlidersHorizontal } from "lucide-react";
import { Suspense, useMemo, useState, type ReactElement } from "react";

import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/container";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import { type BranchingJumpRequest } from "./branching-cuttoon-dom";
import { buildBranchingCuttoonNodesCsv, parseBranchingLabQuery } from "./branching-cuttoon-nodes-csv";
import { createSampleBranchingGraph } from "./branching-cuttoon-sample";
import { browserLocalStorage, readDraft, writeDraft } from "./branching-cuttoon-storage";
import {
  BC_DANGER_BUTTON,
  BC_HEADING,
  BC_HINT,
  BC_PRIMARY_BUTTON,
  BC_SMALL_BUTTON,
  BC_SURFACE,
} from "./branching-cuttoon-styles";
import { BranchingCuttoonEditor } from "./BranchingCuttoonEditor";
import { BranchingCuttoonPlayer } from "./BranchingCuttoonPlayer";
import { BranchingGraphVisualMap } from "./BranchingGraphVisualMap";
import { BranchingIssuePanel } from "./BranchingIssuePanel";
import { BranchingNotice } from "./BranchingNotice";
import { BranchingTransferPanel } from "./BranchingTransferPanel";
import { consumeMotionPlotHandoff } from "./branching-narrative-adapter";
import { useBranchingT } from "./use-branching-t";

import type { StorageResolver } from "@/shared/lib/browser-preferences";

const LazyBranchingCloudAndCausalBar = lazyRetry(
  () => import("./BranchingCloudAndCausalBar"),
  "branching-cloud-causal-bar",
);

/** 읽던 위치를 저장하는 작품 식별자. 이 화면의 초안은 작품이 하나뿐이다. */
const DRAFT_WORK_ID = "draft";

/** 접기 안에서는 카드 테두리와 겹치는 제목을 뺀다. */
const FOLDED_SURFACE = "[&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent [&>section]:p-0 [&>section]:shadow-none [&>section>h3]:sr-only";

const TOPOLOGY_MODES = [
  { id: "diamond-convergence", labelKey: "branchingCuttoon.rea.topology.diamondConvergence" },
  { id: "multi-ending-tree", labelKey: "branchingCuttoon.rea.topology.multiEndingTree" },
  { id: "affection-state-gate", labelKey: "branchingCuttoon.rea.topology.affectionStateGate" },
] as const;

const AUDIT_RULES = [
  { id: "deadend-zero-check", labelKey: "branchingCuttoon.rea.audit.deadEnd" },
  { id: "choice-reach-balance", labelKey: "branchingCuttoon.rea.audit.choiceReach" },
  { id: "memory-flag-budget", labelKey: "branchingCuttoon.rea.audit.memoryBudget" },
] as const;

type Mode = "edit" | "play";
type ReplaceKind = "sample" | "new" | "import";

interface PendingReplace {
  readonly kind: ReplaceKind;
  readonly graph: BranchingCuttoonGraph;
  readonly ignoredFieldCount: number;
}

interface AppliedNotice {
  readonly kind: ReplaceKind;
  readonly nodeCount: number;
  readonly ignoredFieldCount: number;
}

export interface BranchingCuttoonLabPageProps {
  /** 시험에서 저장소를 바꿔 끼울 때만 쓴다. */
  readonly storage?: StorageResolver;
}

/** 아무것도 만들지 않은 초안인지: 장면이 시작 하나뿐이고 컷·선택지가 없으며, 제목도 새 초안 그대로다. */
function isPristine(graph: BranchingCuttoonGraph, blank: BranchingCuttoonGraph): boolean {
  return graph.cuts.length === 0 && graph.nodes.length <= 1 && graph.title === blank.title
    && graph.nodes.every((node) => node.cutIds.length === 0 && node.choices.length === 0 && node.title === blank.nodes[0]?.title);
}

/**
 * 분기형 컷툰 실험실(Labs): 독자가 선택지를 눌러 이야기가 갈라지는 컷툰을 목록으로 만들고, 점검하고, 미리 읽는다.
 * 서버 저장·독자 통계·정산은 없다. 초안은 이 브라우저(localStorage)에만 저장하고, JSON 으로 내보내고 가져올 수 있다.
 */
export function BranchingCuttoonLabPage({ storage }: BranchingCuttoonLabPageProps): ReactElement {
  const t = useBranchingT();
  const lang = useI18n((state) => state.lang);
  const heroCopy = resolveAtelierHorizonHeroLocale("branching-cuttoon", lang);
  const initialLabQuery = parseBranchingLabQuery(typeof window !== "undefined" ? window.location.search : "");
  const [topologyMode, setTopologyMode] = useState<(typeof TOPOLOGY_MODES)[number]["id"]>(initialLabQuery.topologyMode);
  const [auditRule, setAuditRule] = useState<(typeof AUDIT_RULES)[number]["id"]>(initialLabQuery.auditRule);
  const activeTopology = TOPOLOGY_MODES.find((item) => item.id === topologyMode) ?? TOPOLOGY_MODES[0];
  const activeAudit = AUDIT_RULES.find((item) => item.id === auditRule) ?? AUDIT_RULES[0];
  const resolve = storage ?? browserLocalStorage;
  const [initial] = useState(() => {
    const query = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const handoff = query?.get("handoff") === "motion-plot" && typeof window !== "undefined"
      ? consumeMotionPlotHandoff(window.localStorage)
      : null;
    const draft = readDraft(resolve);
    return {
      graph: draft.kind === "restored"
        ? draft.graph
        : createBranchingGraph({ title: t("branchingCuttoon.page.newGraphTitle"), startTitle: t("branchingCuttoon.page.newStartTitle") }),
      unreadable: draft.kind === "unreadable",
      handoff,
    };
  });
  const [graph, setGraph] = useState<BranchingCuttoonGraph>(initial.graph);
  const [mode, setMode] = useState<Mode>(initialLabQuery.mode);
  const [selectedNodeId, setSelectedNodeId] = useState(initial.graph.startNodeId);
  const [jump, setJump] = useState<BranchingJumpRequest | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [draftUnreadable, setDraftUnreadable] = useState(initial.unreadable);
  const [pending, setPending] = useState<PendingReplace | null>(() =>
    initial.handoff ? { kind: "import", graph: initial.handoff, ignoredFieldCount: 0 } : null,
  );
  const [applied, setApplied] = useState<AppliedNotice | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [cloudOpen, setCloudOpen] = useState(false);
  const report = useMemo(() => validateBranchingCuttoon(graph), [graph]);

  const pristine = isPristine(graph, createBranchingGraph({ title: t("branchingCuttoon.page.newGraphTitle"), startTitle: t("branchingCuttoon.page.newStartTitle") }));

  const commitGraph = (next: BranchingCuttoonGraph): void => {
    setGraph(next);
    setSaveFailed(!writeDraft(resolve, next));
    setDraftUnreadable(false);
    setApplied(null);
  };

  const nextJump = (request: Omit<BranchingJumpRequest, "nonce">): void => {
    setEditorOpen(true);
    setJump((current) => ({ ...request, nonce: (current?.nonce ?? 0) + 1 }));
  };

  const selectNode = (nodeId: string, focus: boolean): void => {
    setSelectedNodeId(nodeId);
    setEditorOpen(true);
    if (focus) nextJump({ nodeId });
  };

  const jumpToIssue = (issue: BranchingIssue): void => {
    if (issue.nodeId === undefined) return;
    setSelectedNodeId(issue.nodeId);
    nextJump({ nodeId: issue.nodeId, choiceId: issue.choiceId, cutId: issue.cutId });
  };

  const applyReplace = (replacement: PendingReplace): void => {
    commitGraph(replacement.graph);
    setSelectedNodeId(replacement.graph.startNodeId);
    setJump(null);
    setPending(null);
    setApplied({ kind: replacement.kind, nodeCount: replacement.graph.nodes.length, ignoredFieldCount: replacement.ignoredFieldCount });
  };

  /** 지금 초안을 다른 그래프로 바꾼다. 만들어 둔 내용이 있으면 먼저 확인한다. */
  const requestReplace = (replacement: PendingReplace): void => {
    if (pristine) applyReplace(replacement);
    else setPending(replacement);
  };

  const loadSample = (): void => requestReplace({ kind: "sample", graph: createSampleBranchingGraph(t), ignoredFieldCount: 0 });
  const startNew = (): void => requestReplace({
    kind: "new",
    graph: createBranchingGraph({ title: t("branchingCuttoon.page.newGraphTitle"), startTitle: t("branchingCuttoon.page.newStartTitle") }),
    ignoredFieldCount: 0,
  });

  // 아직 만든 것이 없으면 빈 지도 대신 샘플이 갈라지는 모습을 보여 주고, 누르면 그 샘플을 연다.
  const mapGraph = useMemo(() => (pristine ? createSampleBranchingGraph(t) : graph), [graph, pristine, t]);
  const mapReport = useMemo(() => (pristine ? validateBranchingCuttoon(mapGraph) : report), [mapGraph, pristine, report]);

  const exportNodesCsv = (): void => {
    const csv = buildBranchingCuttoonNodesCsv(graph, report, topologyMode, auditRule);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "toonstudio-branching-cuttoon-nodes.csv";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const sampleItem = { label: t("branchingCuttoon.page.loadSample"), icon: FileJson, onSelect: loadSample };
  // 할 일은 하나만 앞에 둔다. 아직 읽을 것이 없으면 샘플, 만들었으면 미리 읽기, 읽는 중이면 만들기로 돌아간다.
  const readItem = { label: t("branchingCuttoon.mode.play"), icon: Play, onSelect: () => setMode("play") };
  const editItem = { label: t("branchingCuttoon.mode.edit"), icon: Pencil, onSelect: () => setMode("edit") };
  const sampleFirst = mode === "edit" && graph.nodes.length <= 1;

  const appliedMessage = applied === null
    ? null
    : applied.kind === "sample"
      ? t("branchingCuttoon.page.appliedSample")
      : applied.kind === "new"
        ? t("branchingCuttoon.page.appliedNew")
        : t("branchingCuttoon.page.appliedImport", { count: applied.nodeCount });

  return (
    <div data-branching-cuttoon-lab="true" className="min-h-[calc(100dvh-4rem)] break-keep">
      <Container size="standard" className="py-4 sm:py-6">
        <SceneHead
          scene="stairs"
          size="strip"
          title={t("branchingCuttoon.page.title")}
          titleId="branching-cuttoon-title"
          action={sampleFirst ? sampleItem : mode === "edit" ? readItem : editItem}
          moreLabel={`${t("branchingCuttoon.mode.groupLabel")} · ${t("branchingCuttoon.page.startNew")} · CSV`}
          more={[
            sampleFirst ? readItem : sampleItem,
            { label: t("branchingCuttoon.page.startNew"), icon: FilePlus2, onSelect: startNew },
            { label: `${t("branchingCuttoon.transfer.exportHeading")} CSV`, icon: FileSpreadsheet, onSelect: exportNodesCsv },
          ]}
        />
        <PageExtra>
          <p className={BC_HINT}>{t("branchingCuttoon.page.eyebrow")}</p>
          <ul className="flex flex-wrap gap-2 text-xs font-bold text-fg-2">
            <li className="inline-flex min-h-7 items-center rounded-full border border-warn/50 bg-warn/10 px-3">{t("branchingCuttoon.page.badgeExperimental")}</li>
            <li className="inline-flex min-h-7 items-center rounded-full border border-line bg-card px-3">{t("branchingCuttoon.page.badgeLocal")}</li>
          </ul>
          <p className={BC_HINT}>{mode === "edit" ? t("branchingCuttoon.editor.intro") : t("branchingCuttoon.player.intro")}</p>
        </PageExtra>
        <AtelierPageVisualHero
          {...heroCopy}
          disclosureCount={2}
          testId="branching-cuttoon-hero"
        >
          <p className="m-0 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {t("branchingCuttoon.page.intro")}
          </p>
          <BranchingNotice tone="info">{t("branchingCuttoon.page.limitsNote")}</BranchingNotice>
        </AtelierPageVisualHero>


        <div className="mt-4 grid gap-3 empty:hidden">
          {draftUnreadable ? <BranchingNotice tone="warn">{t("branchingCuttoon.storage.draftUnreadable")}</BranchingNotice> : null}
          {saveFailed ? <BranchingNotice tone="warn">{t("branchingCuttoon.storage.saveFailed")}</BranchingNotice> : null}
          {appliedMessage ? (
            <BranchingNotice tone="good">
              {appliedMessage}
              {applied !== null && applied.ignoredFieldCount > 0 ? ` ${t("branchingCuttoon.page.appliedIgnored", { count: applied.ignoredFieldCount })}` : ""}
            </BranchingNotice>
          ) : null}
        </div>


        {pending ? (
          <section role="group" aria-label={t("branchingCuttoon.page.replaceLabel")} className={cn(BC_SURFACE, "mt-4 grid gap-3")}>
            <p className="text-sm leading-6 text-fg-2">{t("branchingCuttoon.page.replaceConfirm", { count: graph.nodes.length })}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => applyReplace(pending)} className={BC_DANGER_BUTTON}>{t("branchingCuttoon.page.replaceAction")}</button>
              <button type="button" onClick={() => setPending(null)} className={BC_SMALL_BUTTON}>{t("branchingCuttoon.common.cancel")}</button>
            </div>
          </section>
        ) : null}

        {mode === "edit" ? (
          <section aria-labelledby="branching-cuttoon-edit-heading" className="mt-4 grid gap-3">
            <h2 id="branching-cuttoon-edit-heading" className="sr-only">{t("branchingCuttoon.editor.heading")}</h2>

            {graph.nodes.length === 0 ? (
              <section role="status" className={BC_SURFACE}>
                <h3 className={BC_HEADING}>{t("branchingCuttoon.editor.emptyTitle")}</h3>
                <p className="mt-2 text-sm leading-6 text-fg-2">{t("branchingCuttoon.editor.emptyBody")}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={startNew} className={BC_PRIMARY_BUTTON}>{t("branchingCuttoon.editor.emptyCreate")}</button>
                  <button type="button" onClick={loadSample} className={BC_SMALL_BUTTON}>{t("branchingCuttoon.page.loadSample")}</button>
                </div>
              </section>
            ) : (
              <>
                <BranchingGraphVisualMap
                  graph={mapGraph}
                  report={mapReport}
                  selectedNodeId={pristine ? mapGraph.startNodeId : selectedNodeId}
                  onSelectNode={pristine ? loadSample : selectNode}
                />
                <SiteDisclosure
                  title={t("branchingCuttoon.editor.heading")}
                  icon={Pencil}
                  badge={<span className="text-sm tabular-nums text-fg-2">{graph.nodes.length}</span>}
                  open={editorOpen}
                  onToggle={setEditorOpen}
                >
                  <BranchingCuttoonEditor
                    graph={graph}
                    report={report}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={selectNode}
                    onChange={commitGraph}
                    jump={jump}
                    onJumpHandled={() => setJump(null)}
                  />
                </SiteDisclosure>
                <SiteDisclosure
                  title={t("branchingCuttoon.issues.heading")}
                  icon={ClipboardCheck}
                  badge={<span className={cn("text-sm font-bold tabular-nums", report.valid ? "text-fg-2" : "text-bad")}>{report.issues.length}</span>}
                  bodyClassName={FOLDED_SURFACE}
                >
                  <BranchingIssuePanel graph={graph} report={report} onJump={jumpToIssue} />
                </SiteDisclosure>
              </>
            )}

            <SiteDisclosure title={t("branchingCuttoon.transfer.heading")} icon={ArrowDownUp} bodyClassName={FOLDED_SURFACE}>
              <BranchingTransferPanel
                graph={graph}
                onImport={(imported, ignoredFieldCount) => requestReplace({ kind: "import", graph: imported, ignoredFieldCount })}
              />
            </SiteDisclosure>
            <SiteDisclosure
              title={t("branchingCuttoon.server.disclosureTitle")}
              icon={CloudUpload}
              open={cloudOpen}
              onToggle={setCloudOpen}
            >
              {cloudOpen ? (
                <Suspense fallback={<div className="min-h-11 rounded-lg bg-raised" />}>
                  <LazyBranchingCloudAndCausalBar graph={graph} onApplyGraph={commitGraph} />
                </Suspense>
              ) : null}
            </SiteDisclosure>
          </section>
        ) : (
          <section aria-labelledby="branching-cuttoon-play-heading" className="mt-4 grid gap-3">
            <h2 id="branching-cuttoon-play-heading" className="sr-only">{t("branchingCuttoon.player.heading")}</h2>
            <BranchingCuttoonPlayer graph={graph} workId={DRAFT_WORK_ID} storage={resolve} onOpenEditor={() => setMode("edit")} />
          </section>
        )}

        <SiteDisclosure className="mt-4" title={t("branchingCuttoon.rea.advancedSettings")} icon={SlidersHorizontal}>
        <section
          data-testid="branching-cuttoon-rea-graph-bar"
          aria-label={t("branchingCuttoon.rea.label")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs font-semibold text-accent">
                {t("branchingCuttoon.rea.eyebrow")}
              </p>
              <p className="mt-2 text-xs font-semibold text-fg">
                {t("branchingCuttoon.rea.description")}
              </p>
            </div>
            <span className="rounded-lg border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2">
              Twine · Inkle Ink · Episode · WEBTOON Interactive
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg-2">
              {t("branchingCuttoon.rea.topologyLabel")}
            </span>
            {TOPOLOGY_MODES.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`branching-rea-topology-${item.id}`}
                aria-pressed={topologyMode === item.id}
                onClick={() => setTopologyMode(item.id)}
                className={
                  topologyMode === item.id
                    ? "inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent"
                    : "inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2"
                }
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg-2">
              {t("branchingCuttoon.rea.auditLabel")}
            </span>
            {AUDIT_RULES.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`branching-rea-audit-${item.id}`}
                aria-pressed={auditRule === item.id}
                onClick={() => setAuditRule(item.id)}
                className={
                  auditRule === item.id
                    ? "inline-flex min-h-11 items-center rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent"
                    : "inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2"
                }
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>
          <p
            data-testid="branching-cuttoon-rea-status"
            aria-live="polite"
            className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-2"
          >
            {t("branchingCuttoon.rea.status", {
              topology: t(activeTopology.labelKey),
              topologyId: topologyMode,
              audit: t(activeAudit.labelKey),
              auditId: auditRule,
              count: graph.nodes.length,
            })}
          </p>
        </section>
        </SiteDisclosure>
      </Container>
    </div>
  );
}
