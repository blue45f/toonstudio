import { studioCommandEventBus } from "@/shared/architecture/studio-command-event-bus";
import type { StudioIntentRouteMatch } from "@/shared/architecture/studio-feature-graph";
import {
  dispatchPipelineHandoff,
  type StudioPipelineHandoffAction,
} from "@/shared/architecture/studio-production-pipeline-orchestrator";
import {
  inspectStudioCommandExecutionFromPalette,
  requestStudioCommandExecutionFromPalette,
  type StudioCommandExecutionAvailability,
} from "@/shared/lib/studio-command-search-bridge";
import type { ToastOptions } from "@/shared/lib/toast-store";

import { HANDOFF_EN, INTENT_EN, paletteText } from "../command-palette-copy-en";
import type { PALETTE_COMMANDS, PALETTE_STUDIO_TOOLS, palettePagesForLocale } from "../command-palette-data";
import type { CommandContext, PaletteSelectedItem } from "../command-palette-types";

import {
  isDestructiveNaturalCommand,
  type NaturalIntentActionCandidate,
} from "./natural-command-intent-parser";

type PaletteCommandItem = (typeof PALETTE_COMMANDS)[number];
type PaletteStudioToolItem = (typeof PALETTE_STUDIO_TOOLS)[number];
type PalettePageItem = ReturnType<typeof palettePagesForLocale>[number];

export interface DispatchPaletteAiIntentParams {
  readonly match: StudioIntentRouteMatch;
  readonly effectiveQuery: string;
  readonly isComposingNow: () => boolean;
  readonly claimExecution: () => boolean;
  readonly addRecentSearch: (query: string) => void;
  readonly toast: (message: string, options?: ToastOptions) => void;
  readonly playSfx: CommandContext["playSfx"];
  readonly closePalette: () => void;
  readonly navigate: (href: string) => void;
  readonly inspectCommand?: (req: { commandId: string; toolId?: string; label?: string }) => StudioCommandExecutionAvailability;
}

interface DispatchNaturalCommandCandidateParams {
  readonly candidate: NaturalIntentActionCandidate;
  readonly effectiveQuery: string;
  readonly confirmedExplicitly?: boolean;
  readonly isComposingNow: () => boolean;
  readonly claimExecution: () => boolean;
  readonly addRecentSearch: (query: string) => void;
  readonly onRequireConfirmation: (candidate: NaturalIntentActionCandidate) => void;
  readonly onClearRecentSearches?: () => void;
  readonly toast: (message: string, options?: ToastOptions) => void;
  readonly playSfx: CommandContext["playSfx"];
  readonly closePalette: () => void;
  readonly navigate: (href: string) => void;
  readonly inspectCommand?: (req: { commandId: string; toolId?: string; label?: string }) => StudioCommandExecutionAvailability;
}

/**
 * 한 줄 자연어 실행 후보를 라이브 스튜디오 명령 또는 정본 라우트로 실행한다.
 * 삭제·초기화·비우기 등 파괴적 의도는 명시적 확인 전까지 절대 자동 실행하지 않는다.
 */
export function dispatchNaturalCommandCandidate(
  params: DispatchNaturalCommandCandidateParams,
): boolean {
  const {
    candidate,
    effectiveQuery,
    confirmedExplicitly = false,
    isComposingNow,
    claimExecution,
    addRecentSearch,
    onRequireConfirmation,
    onClearRecentSearches,
    toast,
    playSfx,
    closePalette,
    navigate,
    inspectCommand = inspectStudioCommandExecutionFromPalette,
  } = params;
  if (isComposingNow()) return false;

  const needsConfirm =
    candidate.requiresConfirmation
    || candidate.safety === "confirm-required"
    || isDestructiveNaturalCommand(effectiveQuery);

  if (needsConfirm && !confirmedExplicitly) {
    onRequireConfirmation(candidate);
    playSfx("tick");
    return false;
  }

  if (candidate.id === "guarded-clear-search-history") {
    if (!claimExecution()) return false;
    onClearRecentSearches?.();
    toast(paletteText("최근 검색 기록을 모두 지웠어요.", "Recent searches cleared."), { tone: "info" });
    playSfx("tick");
    closePalette();
    return true;
  }

  if (!candidate.route && !candidate.studioCommandId) {
    return false;
  }

  const intentId = candidate.featureNodeId ?? candidate.id;
  const timestamp = Date.now();
  studioCommandEventBus.emit("intent:routed", {
    query: effectiveQuery || candidate.titleKo,
    intentId,
    route: candidate.route,
    confidence: candidate.confidence,
    timestamp,
  });

  const currentPath = typeof window !== "undefined" ? window.location.pathname : "";
  const inStudio = currentPath === "/studio" || currentPath.startsWith("/studio/");
  if (inStudio && candidate.studioCommandId && candidate.studioCommandId !== "cmd-clear-history") {
    const request = {
      commandId: candidate.studioCommandId,
      toolId: candidate.toolIds[0],
      label: candidate.titleKo,
    };
    if (inspectCommand(request).status === "executable") {
      if (!claimExecution()) return false;
      requestStudioCommandExecutionFromPalette(request);
      studioCommandEventBus.emit("intent:executed", {
        intentId,
        route: candidate.route,
        label: candidate.titleKo,
        source: "ai-intent",
        prompt: candidate.compiledPrompt,
        timestamp,
      });
      toast(
        paletteText(`바로 실행: '${candidate.titleKo}'`, `Quick action: '${candidate.titleEn}'`),
        { tone: "success" },
      );
      playSfx("tick");
      closePalette();
      return true;
    }
  }

  if (!candidate.route) return false;
  if (!claimExecution()) return false;

  studioCommandEventBus.emit("intent:executed", {
    intentId,
    route: candidate.route,
    label: candidate.titleKo,
    source: "ai-intent",
    prompt: candidate.compiledPrompt,
    timestamp,
  });
  studioCommandEventBus.emit("route:navigate-requested", {
    href: candidate.route,
    source: "ai-intent",
    reason: candidate.summaryKo,
    timestamp,
  });
  if (effectiveQuery.trim() && !needsConfirm) {
    addRecentSearch(effectiveQuery.trim());
  }
  playSfx("pop");
  closePalette();
  navigate(candidate.route);
  return true;
}

/**
 * 빠른 워크플로 칩(StudioIntentRouteMatch)을 1클릭 실행한다.
 */
export function dispatchPaletteAiIntent(params: DispatchPaletteAiIntentParams): void {
  const { match } = params;
  const english = INTENT_EN[match.node.id];
  const candidate: NaturalIntentActionCandidate = {
    id: match.node.id,
    titleKo: match.node.titleKo,
    titleEn: english?.title ?? match.node.titleEn,
    actionLabelKo: match.node.actionLabelKo,
    actionLabelEn: english?.action ?? match.node.titleEn,
    summaryKo: match.reasonKo,
    summaryEn: english?.summary ?? match.node.titleEn,
    route: match.node.route,
    studioCommandId: match.node.studioCommandId,
    toolIds: match.node.toolIds,
    safety: "safe",
    requiresConfirmation: false,
    score: match.score,
    confidence: match.confidence,
    matchedSignals: match.matchedSignals,
    source: "deterministic",
    featureNodeId: match.node.id,
    compiledPrompt: match.compiledPrompt,
  };
  dispatchNaturalCommandCandidate({
    ...params,
    candidate,
    onRequireConfirmation: () => {},
  });
}

/**
 * `ai-intent-<id>` 선택 시 우측 미리보기 패널에 한 줄 실행 후보 또는 연결된 도구를 표시한다.
 */
export function resolveAiIntentPreviewItem(
  intentId: string,
  candidates: readonly NaturalIntentActionCandidate[],
  tools: readonly PaletteStudioToolItem[],
  commands: readonly PaletteCommandItem[],
  pages: readonly PalettePageItem[],
): PaletteSelectedItem {
  const candidate = candidates.find((item) => item.id === intentId);
  if (!candidate) return null;

  if (candidate.requiresConfirmation || !candidate.featureNodeId) {
    return { type: "natural-intent", candidate };
  }

  for (const toolId of candidate.toolIds) {
    const tool = tools.find((item) => item.id === toolId);
    if (tool) return { type: "studio-tool", tool };
  }
  if (candidate.studioCommandId) {
    const cmd = commands.find((item) => item.id === candidate.studioCommandId);
    if (cmd) return { type: "command", command: cmd };
  }
  const routeBase = candidate.route.split("?")[0]!.split("#")[0]!;
  const page = pages.find((item) => item.href === candidate.route || item.href === routeBase);
  return page ? { type: "page", page } : { type: "natural-intent", candidate };
}

export interface DispatchPalettePipelineHandoffParams {
  readonly handoff: StudioPipelineHandoffAction;
  readonly isComposingNow: () => boolean;
  readonly claimExecution: () => boolean;
  readonly toast: (message: string, options?: ToastOptions) => void;
  readonly playSfx: CommandContext["playSfx"];
  readonly closePalette: () => void;
  readonly navigate: (href: string) => void;
  readonly inspectCommand?: (req: { commandId: string; toolId?: string; label?: string }) => StudioCommandExecutionAvailability;
}

/**
 * 명령 팔레트(Cmd/Ctrl+K)에서 5단계 공정 원클릭 핸드오프를 실행한다.
 */
export function dispatchPalettePipelineHandoff(params: DispatchPalettePipelineHandoffParams): void {
  const {
    handoff,
    isComposingNow,
    claimExecution,
    toast,
    playSfx,
    closePalette,
    navigate,
    inspectCommand = inspectStudioCommandExecutionFromPalette,
  } = params;
  if (isComposingNow()) return;

  const currentPath = typeof window !== "undefined" ? window.location.pathname : "";
  const inStudio = currentPath === "/studio" || currentPath.startsWith("/studio/");

  dispatchPipelineHandoff(handoff, {
    source: "palette",
    onExecuteCommand: (commandId, labelKo) => {
      if (!inStudio) return false;
      const req = { commandId, label: labelKo };
      if (inspectCommand(req).status !== "executable") return false;
      if (!claimExecution()) return false;
      requestStudioCommandExecutionFromPalette(req);
      toast(paletteText(`공정 핸드오프: '${labelKo}'`, `Next step: '${HANDOFF_EN[handoff.id] ?? labelKo}'`), { tone: "success" });
      playSfx("tick");
      closePalette();
      return true;
    },
    onNavigate: (href) => {
      if (!claimExecution()) return;
      playSfx("pop");
      closePalette();
      navigate(href);
    },
  });
}
