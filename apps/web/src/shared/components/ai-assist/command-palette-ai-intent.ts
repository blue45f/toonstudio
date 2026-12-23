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

/**
 * AI 자연어 의도 라우터 결과를 스튜디오 실시간 명령 또는 목적지 라우트로 1클릭 실행한다.
 */
export function dispatchPaletteAiIntent(params: DispatchPaletteAiIntentParams): void {
  const {
    match,
    effectiveQuery,
    isComposingNow,
    claimExecution,
    addRecentSearch,
    toast,
    playSfx,
    closePalette,
    navigate,
    inspectCommand = inspectStudioCommandExecutionFromPalette,
  } = params;
  if (isComposingNow()) return;

  const { node, confidence, compiledPrompt } = match;
  const timestamp = Date.now();
  studioCommandEventBus.emit("intent:routed", {
    query: effectiveQuery || node.titleKo,
    intentId: node.id,
    route: node.route,
    confidence,
    timestamp,
  });

  const currentPath = typeof window !== "undefined" ? window.location.pathname : "";
  const inStudio = currentPath === "/studio" || currentPath.startsWith("/studio/");
  if (inStudio && node.studioCommandId) {
    const request = { commandId: node.studioCommandId, toolId: node.toolIds[0], label: node.titleKo };
    if (inspectCommand(request).status === "executable") {
      if (!claimExecution()) return;
      requestStudioCommandExecutionFromPalette(request);
      studioCommandEventBus.emit("intent:executed", {
        intentId: node.id,
        route: node.route,
        label: node.titleKo,
        source: "ai-intent",
        prompt: compiledPrompt,
        timestamp,
      });
      toast(paletteText(`AI 빠른 실행: '${node.titleKo}'`, `AI quick action: '${INTENT_EN[node.id]?.title ?? node.titleKo}'`), { tone: "success" });
      playSfx("tick");
      closePalette();
      return;
    }
  }

  if (!claimExecution()) return;
  studioCommandEventBus.emit("intent:executed", {
    intentId: node.id,
    route: node.route,
    label: node.titleKo,
    source: "ai-intent",
    prompt: compiledPrompt,
    timestamp,
  });
  studioCommandEventBus.emit("route:navigate-requested", {
    href: node.route,
    source: "ai-intent",
    reason: match.reasonKo,
    timestamp,
  });
  if (effectiveQuery.trim()) addRecentSearch(effectiveQuery.trim());
  playSfx("pop");
  closePalette();
  navigate(node.route);
}

/**
 * `ai-intent-<id>` 선택 시 우측 미리보기 패널에 대응되는 도구·명령·페이지 항목을 연결한다.
 */
export function resolveAiIntentPreviewItem(
  intentId: string,
  matches: readonly StudioIntentRouteMatch[],
  tools: readonly PaletteStudioToolItem[],
  commands: readonly PaletteCommandItem[],
  pages: readonly PalettePageItem[],
): PaletteSelectedItem {
  const match = matches.find((item) => item.node.id === intentId);
  if (!match) return null;

  for (const toolId of match.node.toolIds) {
    const tool = tools.find((item) => item.id === toolId);
    if (tool) return { type: "studio-tool", tool };
  }
  if (match.node.studioCommandId) {
    const cmd = commands.find((item) => item.id === match.node.studioCommandId);
    if (cmd) return { type: "command", command: cmd };
  }
  const routeBase = match.node.route.split("?")[0]!.split("#")[0]!;
  const page = pages.find((item) => item.href === match.node.route || item.href === routeBase);
  return page ? { type: "page", page } : null;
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
