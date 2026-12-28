"use no memo";

import type { BranchingGraphVisibility } from "@toonstudio/contracts";
import { AlertTriangle, CloudUpload, Compass, GitBranch } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import {
  applyBranchingProposal,
  generateBranchingProposal,
  type BranchingProposal,
  type BranchingTextCompleter,
} from "./branching-ai-proposal";
import {
  createBranchingCloudClient,
  type BranchingCloudSnapshot,
} from "./branching-cloud-client";
import { fromCuttoonGraph, toCuttoonGraph } from "./branching-narrative-adapter";
import {
  analyzeBranchingCounterfactual,
  rankBranchingRouteFrontier,
} from "./branching-storyworld-bridge";
import {
  BC_HINT,
  BC_INPUT,
  BC_LABEL,
  BC_PRIMARY_BUTTON,
  BC_SMALL_BUTTON,
  BC_TEXTAREA,
  BC_TONE_CLASS,
} from "./branching-cuttoon-styles";
import type { BranchingCuttoonGraph } from "./model";
import { useBranchingT } from "./use-branching-t";
import { cn } from "@/shared/lib/utils";

export interface BranchingCloudAndCausalBarProps {
  readonly graph: BranchingCuttoonGraph;
  readonly onApplyGraph: (next: BranchingCuttoonGraph) => void;
  readonly fetchImpl?: typeof fetch;
  readonly completeText?: BranchingTextCompleter;
}

const DEFAULT_GRAPH_ID = "draft-main";

export default function BranchingCloudAndCausalBar({
  graph,
  onApplyGraph,
  fetchImpl,
  completeText,
}: BranchingCloudAndCausalBarProps): ReactElement {
  const t = useBranchingT();
  const client = useMemo(() => createBranchingCloudClient(fetchImpl), [fetchImpl]);

  const [graphId, setGraphId] = useState(DEFAULT_GRAPH_ID);
  const [loadedGraphId, setLoadedGraphId] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<BranchingGraphVisibility>("private");
  const [revision, setRevision] = useState(0);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<{ tone: "info" | "good" | "warn" | "bad"; text: string } | null>(null);
  const [conflictLatest, setConflictLatest] = useState<BranchingCloudSnapshot | null>(null);

  const [targetNodeId, setTargetNodeId] = useState(graph.nodes[1]?.id ?? graph.startNodeId);
  const [causalResult, setCausalResult] = useState<ReturnType<typeof analyzeBranchingCounterfactual> | null>(null);
  const [frontier, setFrontier] = useState<ReturnType<typeof rankBranchingRouteFrontier>>([]);

  const [scriptText, setScriptText] = useState("");
  const [consentGranted, setConsentGranted] = useState(false);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ proposal: BranchingProposal; redactedCount: number } | null>(null);
  const [anchorNodeId, setAnchorNodeId] = useState(graph.startNodeId);

  const visibilityLabel = (value: BranchingGraphVisibility): string =>
    value === "public"
      ? t("branchingCuttoon.server.visibilityPublic")
      : value === "unlisted"
        ? t("branchingCuttoon.server.visibilityUnlisted")
        : t("branchingCuttoon.server.visibilityPrivate");

  const handleGraphIdChange = (nextGraphId: string): void => {
    setGraphId(nextGraphId);
    const trimmedNext = nextGraphId.trim();
    if (loadedGraphId !== null && trimmedNext !== loadedGraphId) {
      setRevision(0);
      setLoadedGraphId(null);
      setConflictLatest(null);
    } else if (conflictLatest !== null && trimmedNext !== conflictLatest.graphId) {
      setRevision(0);
      setConflictLatest(null);
    }
  };

  const saveToServer = async (expectedRevisionOverride?: number): Promise<void> => {
    const cleanId = graphId.trim();
    if (!cleanId) {
      setCloudNotice({ tone: "warn", text: t("branchingCuttoon.server.invalid") });
      return;
    }
    const expectedRevision = expectedRevisionOverride ?? (loadedGraphId === cleanId ? revision : 0);
    setCloudBusy(true);
    setConflictLatest(null);
    const result = await client.saveGraph({
      graphId: cleanId,
      title: graph.title.trim() || cleanId,
      expectedRevision,
      visibility,
      graph: fromCuttoonGraph(graph),
    });
    setCloudBusy(false);

    if (result.ok) {
      setLoadedGraphId(result.data.graphId);
      setRevision(result.data.revision);
      setVisibility(result.data.visibility);
      setCloudNotice({
        tone: "good",
        text: t("branchingCuttoon.server.savedNotice", { revision: result.data.revision }),
      });
      return;
    }

    switch (result.code) {
      case "auth":
        setCloudNotice({ tone: "info", text: t("branchingCuttoon.server.guestFallback") });
        return;
      case "conflict":
        if (result.latest) {
          setConflictLatest(result.latest);
          setCloudNotice({
            tone: "warn",
            text: t("branchingCuttoon.server.conflictTitle", { revision: result.latest.revision }),
          });
        } else {
          setCloudNotice({ tone: "warn", text: t("branchingCuttoon.server.networkError") });
        }
        return;
      case "public-id-taken":
        setCloudNotice({ tone: "bad", text: t("branchingCuttoon.server.publicIdTaken") });
        return;
      case "public-invalid":
        setCloudNotice({
          tone: "bad",
          text: t("branchingCuttoon.server.publicInvalid", { count: result.errorCount ?? 1 }),
        });
        return;
      case "too-large":
        setCloudNotice({ tone: "bad", text: t("branchingCuttoon.server.tooLarge") });
        return;
      case "invalid":
        setCloudNotice({ tone: "bad", text: t("branchingCuttoon.server.invalid") });
        return;
      case "not-found":
        setCloudNotice({ tone: "warn", text: t("branchingCuttoon.server.notFound") });
        return;
      case "network":
        setCloudNotice({ tone: "bad", text: t("branchingCuttoon.server.networkError") });
    }
  };

  const loadFromServer = async (): Promise<void> => {
    const cleanId = graphId.trim();
    if (!cleanId) {
      setCloudNotice({ tone: "warn", text: t("branchingCuttoon.server.invalid") });
      return;
    }
    setCloudBusy(true);
    setConflictLatest(null);
    const result = await client.getGraph(cleanId);
    setCloudBusy(false);

    if (result.ok) {
      onApplyGraph(toCuttoonGraph(result.data.graph));
      setLoadedGraphId(result.data.graphId);
      setRevision(result.data.revision);
      setVisibility(result.data.visibility);
      setCloudNotice({
        tone: "good",
        text: t("branchingCuttoon.server.loadedNotice", { revision: result.data.revision }),
      });
      return;
    }
    if (result.code === "auth") {
      setCloudNotice({ tone: "info", text: t("branchingCuttoon.server.guestFallback") });
    } else if (result.code === "not-found") {
      setCloudNotice({ tone: "warn", text: t("branchingCuttoon.server.notFound") });
    } else {
      setCloudNotice({ tone: "bad", text: t("branchingCuttoon.server.networkError") });
    }
  };

  const runImpactCheck = (): void => {
    const effectiveTarget = graph.nodes.some((n) => n.id === targetNodeId)
      ? targetNodeId
      : graph.startNodeId;
    setCausalResult(analyzeBranchingCounterfactual(graph, effectiveTarget));
    setFrontier(rankBranchingRouteFrontier(graph));
  };

  const runProposal = async (): Promise<void> => {
    setProposalError(null);
    setProposalBusy(true);
    const result = await generateBranchingProposal({
      source: { kind: "script", text: scriptText },
      consentGranted,
      completeText,
    });
    setProposalBusy(false);

    if (result.ok) {
      setPreview({ proposal: result.proposal, redactedCount: result.redactedCount });
      return;
    }
    if (result.code === "consent-required") setProposalError(t("branchingCuttoon.proposal.consentRequired"));
    else if (result.code === "empty-input") setProposalError(t("branchingCuttoon.proposal.emptyInput"));
    else if (result.code === "invalid-response") setProposalError(t("branchingCuttoon.proposal.invalidResponse"));
    else setProposalError(t("branchingCuttoon.proposal.failed"));
  };

  const applyPreview = (): void => {
    if (!preview) return;
    const anchor = graph.nodes.some((n) => n.id === anchorNodeId) ? anchorNodeId : graph.startNodeId;
    const merged = applyBranchingProposal(graph, preview.proposal, anchor);
    if (!merged) {
      setProposalError(t("branchingCuttoon.server.invalid"));
      return;
    }
    onApplyGraph(merged);
    setPreview(null);
    setCloudNotice({ tone: "good", text: t("branchingCuttoon.proposal.appliedNotice") });
  };

  return (
    <div
      data-testid="branching-cloud-causal-bar"
      className="divide-y divide-line text-sm text-fg [word-break:keep-all]"
    >
      <section className="grid gap-3 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
            <CloudUpload size={16} aria-hidden="true" />
            {t("branchingCuttoon.server.heading")}
          </h3>
          <span className="rounded-lg border border-line bg-panel px-2.5 py-1 font-mono text-xs text-fg-2 tabular-nums">
            {t("branchingCuttoon.server.revisionBadge", {
              revision,
              visibility: visibilityLabel(visibility),
            })}
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:items-end">
          <label className="grid gap-1">
            <span className={BC_LABEL}>{t("branchingCuttoon.server.graphIdLabel")}</span>
            <input
              type="text"
              data-testid="branching-cloud-graph-id"
              value={graphId}
              onChange={(event) => handleGraphIdChange(event.target.value)}
              className={BC_INPUT}
            />
          </label>
          <label className="grid gap-1">
            <span className={BC_LABEL}>{t("branchingCuttoon.server.visibilityLabel")}</span>
            <select
              data-testid="branching-cloud-visibility"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as BranchingGraphVisibility)}
              className={BC_INPUT}
            >
              <option value="private">{t("branchingCuttoon.server.visibilityPrivate")}</option>
              <option value="unlisted">{t("branchingCuttoon.server.visibilityUnlisted")}</option>
              <option value="public">{t("branchingCuttoon.server.visibilityPublic")}</option>
            </select>
          </label>
          <button
            type="button"
            data-testid="branching-cloud-load"
            disabled={cloudBusy}
            onClick={() => void loadFromServer()}
            className={BC_SMALL_BUTTON}
          >
            {t("branchingCuttoon.server.loadAction")}
          </button>
          <button
            type="button"
            data-testid="branching-cloud-save"
            disabled={cloudBusy}
            onClick={() => void saveToServer()}
            className={BC_PRIMARY_BUTTON}
          >
            {cloudBusy ? t("branchingCuttoon.server.busy") : t("branchingCuttoon.server.saveAction")}
          </button>
        </div>

        {cloudNotice ? (
          <p
            role="status"
            data-testid="branching-cloud-notice"
            className={cn("rounded-xl border px-3 py-2 text-xs leading-5", BC_TONE_CLASS[cloudNotice.tone])}
          >
            {cloudNotice.text}
          </p>
        ) : null}

        {conflictLatest ? (
          <div
            role="alert"
            data-testid="branching-cloud-conflict"
            className={cn("grid gap-2 rounded-xl border p-3 text-xs", BC_TONE_CLASS.warn)}
          >
            <p className="inline-flex items-center gap-1.5 font-bold text-fg">
              <AlertTriangle size={14} aria-hidden="true" />
              {t("branchingCuttoon.server.conflictTitle", { revision: conflictLatest.revision })}
            </p>
            <p className="text-fg-2 tabular-nums">
              {t("branchingCuttoon.server.conflictCompare", {
                localNodes: graph.nodes.length,
                localCuts: graph.cuts.length,
                serverNodes: conflictLatest.graph.nodes.length,
                serverCuts: conflictLatest.graph.cuts.length,
              })}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="branching-cloud-use-server"
                onClick={() => {
                  onApplyGraph(toCuttoonGraph(conflictLatest.graph));
                  setLoadedGraphId(conflictLatest.graphId);
                  setRevision(conflictLatest.revision);
                  setVisibility(conflictLatest.visibility);
                  setConflictLatest(null);
                  setCloudNotice({
                    tone: "good",
                    text: t("branchingCuttoon.server.loadedNotice", { revision: conflictLatest.revision }),
                  });
                }}
                className={BC_SMALL_BUTTON}
              >
                {t("branchingCuttoon.server.useServerAction")}
              </button>
              <button
                type="button"
                data-testid="branching-cloud-overwrite"
                onClick={() => void saveToServer(conflictLatest.revision)}
                className={BC_SMALL_BUTTON}
              >
                {t("branchingCuttoon.server.overwriteServerAction")}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="grid gap-3 py-4">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
          <GitBranch size={16} aria-hidden="true" />
          {t("branchingCuttoon.causal.heading")}
        </h3>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-44 flex-1 gap-1">
            <span className={BC_LABEL}>{t("branchingCuttoon.causal.nodeLabel")}</span>
            <select
              data-testid="branching-causal-node"
              value={graph.nodes.some((n) => n.id === targetNodeId) ? targetNodeId : graph.startNodeId}
              onChange={(event) => setTargetNodeId(event.target.value)}
              className={BC_INPUT}
            >
              {graph.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.title || node.id}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            data-testid="branching-causal-run"
            onClick={runImpactCheck}
            className={BC_SMALL_BUTTON}
          >
            {t("branchingCuttoon.causal.runAction")}
          </button>
        </div>

        {causalResult ? (
          <p data-testid="branching-causal-summary" className={cn("rounded-xl border px-3 py-2 text-xs tabular-nums", BC_TONE_CLASS.info)}>
            {t("branchingCuttoon.causal.summary", {
              delta: causalResult.scoreDelta > 0 ? `+${causalResult.scoreDelta}` : String(causalResult.scoreDelta),
              added: causalResult.addedIssueIds.length,
              resolved: causalResult.resolvedIssueIds.length,
              impacted: causalResult.impactedSceneIds.length,
            })}
          </p>
        ) : null}

        {causalResult ? (
          <div className="grid gap-1">
            <p className={BC_LABEL}>{t("branchingCuttoon.causal.frontierHeading")}</p>
            {frontier.length === 0 ? (
              <p className={BC_HINT}>{t("branchingCuttoon.causal.emptyFrontier")}</p>
            ) : (
              <ul className="divide-y divide-line border-t border-b border-line text-xs">
                {frontier.map((item) => (
                  <li key={item.id} className="py-2 text-fg-2 tabular-nums">
                    {t("branchingCuttoon.causal.frontierRow", {
                      label: item.label,
                      score: item.overallScore,
                      status: item.frontier
                        ? t("branchingCuttoon.causal.frontierTop")
                        : t("branchingCuttoon.causal.frontierDominated"),
                    })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </section>

      <section className="grid gap-3 pt-4">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
          <Compass size={16} aria-hidden="true" />
          {t("branchingCuttoon.proposal.heading")}
        </h3>
        <label className="grid gap-1">
          <span className={BC_LABEL}>{t("branchingCuttoon.proposal.scriptLabel")}</span>
          <textarea
            data-testid="branching-proposal-input"
            value={scriptText}
            onChange={(event) => setScriptText(event.target.value)}
            maxLength={4000}
            className={BC_TEXTAREA}
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
          <input
            type="checkbox"
            data-testid="branching-proposal-consent"
            checked={consentGranted}
            onChange={(event) => setConsentGranted(event.target.checked)}
            className="h-5 w-5 accent-[var(--accent)]"
          />
          <span>{t("branchingCuttoon.proposal.consentLabel")}</span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="branching-proposal-run"
            disabled={!consentGranted || proposalBusy || scriptText.trim().length === 0}
            onClick={() => void runProposal()}
            className={BC_PRIMARY_BUTTON}
          >
            {proposalBusy ? t("branchingCuttoon.server.busy") : t("branchingCuttoon.proposal.runAction")}
          </button>
        </div>

        {proposalError ? (
          <p role="alert" className={cn("rounded-xl border px-3 py-2 text-xs", BC_TONE_CLASS.warn)}>
            {proposalError}
          </p>
        ) : null}

        {preview ? (
          <div data-testid="branching-proposal-preview" className="grid gap-2 border-t border-line pt-3 text-xs">
            <p className={BC_HINT}>{t("branchingCuttoon.proposal.previewNotice")}</p>
            {preview.redactedCount > 0 ? (
              <p className={BC_HINT}>{t("branchingCuttoon.proposal.redactedNote", { count: preview.redactedCount })}</p>
            ) : null}
            <p className="text-sm font-bold text-fg">{preview.proposal.forkTitle}</p>
            <p className="text-fg-2">{preview.proposal.forkCaption}</p>
            <ul className="divide-y divide-line border-t border-b border-line">
              {preview.proposal.options.map((opt, idx) => (
                <li key={`${opt.targetTitle}-${idx}`} className="py-2 text-fg-2">
                  <strong className="text-fg">{opt.choiceLabel}</strong> → {opt.targetTitle} ({opt.targetSummary})
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid min-w-40 flex-1 gap-1">
                <span className={BC_LABEL}>{t("branchingCuttoon.proposal.anchorLabel")}</span>
                <select
                  value={graph.nodes.some((n) => n.id === anchorNodeId) ? anchorNodeId : graph.startNodeId}
                  onChange={(event) => setAnchorNodeId(event.target.value)}
                  className={BC_INPUT}
                >
                  {graph.nodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.title || node.id}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" data-testid="branching-proposal-apply" onClick={applyPreview} className={BC_PRIMARY_BUTTON}>
                {t("branchingCuttoon.proposal.applyAction")}
              </button>
              <button type="button" onClick={() => setPreview(null)} className={BC_SMALL_BUTTON}>
                {t("branchingCuttoon.proposal.discardAction")}
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
