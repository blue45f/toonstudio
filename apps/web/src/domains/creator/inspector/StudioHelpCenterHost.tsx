import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { buildReturnContextHref } from "@/shared/navigation/return-context";

import { installStudioDialogFocusReturn } from "../workspace/dialog-focus-return";
import { installStudioErrorJournal } from "../workspace/error-journal";
import {
  requestStudioCommandSearch,
  subscribeStudioHelpCenter,
} from "../studio-help-center-channel";
import { subscribeStudioHelpHub } from "./help-hub-channel";
import { resolveStudioHelpSurface } from "./help-surface-routing";

import { STUDIO_GUIDED_HELP_COMMANDS } from "../drawing/guided-help-commands";
import type { StudioHelpCenterSection } from "../studio-help-center-channel";
import type { StudioHelpHubActions, StudioHelpHubTab } from "./help-hub-channel";

function resolveEagerContextualManualHref(
  toolCommandId: string | null | undefined,
  returnToPath: string | null | undefined,
): string {
  const cmd = (toolCommandId ?? "").toLowerCase();
  let articleId: string | null = null;
  if (cmd.includes("pen") || cmd.includes("brush") || cmd.includes("eraser") || cmd.includes("ink")) articleId = "brushes";
  else if (cmd.includes("fill") || cmd.includes("select") || cmd.includes("lasso") || cmd.includes("wand")) articleId = "selection-fill";
  else if (cmd.includes("layer") || cmd.includes("mask") || cmd.includes("blend")) articleId = "layers";
  else if (cmd.includes("text") || cmd.includes("bubble") || cmd.includes("lettering")) articleId = "lettering";
  else if (cmd.includes("filter") || cmd.includes("tone") || cmd.includes("adjust")) articleId = "filters";
  else if (cmd.includes("3d") || cmd.includes("bg3d") || cmd.includes("camera")) articleId = "background-3d";
  else if (cmd.includes("character") || cmd.includes("vrm") || cmd.includes("pose")) articleId = "character-workshop";
  else if (cmd.includes("export") || cmd.includes("publish") || cmd.includes("slice")) articleId = "export";
  else if (cmd.includes("save") || cmd.includes("recover")) articleId = "save-recovery";
  const baseHref = articleId ? `/studio/manual/${articleId}` : "/studio/manual";
  return returnToPath ? buildReturnContextHref(baseHref, { returnTo: returnToPath, intent: "manual-deep-link" }) : baseHref;
}

const StudioHelpCenterDialog = lazyRetry(
  () =>
    import("../StudioHelpCenterDialog").then((module) => ({
      default: module.StudioHelpCenterDialog,
    })),
  "StudioHelpCenterDialog",
);

const StudioContextHelpDialog = lazyRetry(
  () =>
    import("../workspace/StudioContextHelpDialog").then((module) => ({
      default: module.StudioContextHelpDialog,
    })),
  "StudioContextHelpDialog",
);

const StudioGuidedHelpDialog = lazyRetry(
  () =>
    import("../drawing/StudioGuidedHelpDialog").then((module) => ({
      default: module.StudioGuidedHelpDialog,
    })),
  "StudioGuidedHelpDialog",
);

const StudioHelpHubDialog = lazyRetry(
  () =>
    import("./StudioHelpHubDialog").then((module) => ({
      default: module.StudioHelpHubDialog,
    })),
  "StudioHelpHubDialog",
);

type StudioHelpSurface = "center" | "context" | "guided" | "hub";

interface StudioHelpCenterState {
  readonly open: boolean;
  readonly surface: StudioHelpSurface;
  readonly section: StudioHelpCenterSection;
  readonly toolCommandId: string | null;
  readonly hubTab: StudioHelpHubTab;
  readonly hubQuery: string;
  readonly hubActions: StudioHelpHubActions;
}

const CLOSED_STATE: StudioHelpCenterState = {
  open: false,
  surface: "center",
  section: "diagnostics",
  toolCommandId: null,
  hubTab: "home",
  hubQuery: "",
  hubActions: {},
};

/** 길잡이 글이 없는 명령은 그 명령의 이름과 단축키, 관련 기능을 적은 도움말로 연다. 길잡이로 열면 첫 화면만 나온다. */
function currentToolSurface(toolCommandId: string | null): StudioHelpSurface {
  return toolCommandId && STUDIO_GUIDED_HELP_COMMANDS.has(toolCommandId) ? "guided" : "context";
}

export function StudioHelpCenterHost() {
  const [state, setState] = useState<StudioHelpCenterState>(CLOSED_STATE);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => installStudioErrorJournal(), []);
  useEffect(() => installStudioDialogFocusReturn(), []);

  useEffect(
    () =>
      subscribeStudioHelpCenter((request) => {
        openerRef.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const route = resolveStudioHelpSurface(request);
        if (route.surface === "guided") {
          setState((current) => ({
            ...current,
            open: true,
            surface: currentToolSurface(route.toolCommandId),
            section: "current-tool",
            toolCommandId: route.toolCommandId,
          }));
          return;
        }
        setState((current) => ({
          ...current,
          open: true,
          surface: "center",
          section: route.section,
          toolCommandId: route.toolCommandId,
        }));
      }),
    [],
  );

  useEffect(
    () =>
      subscribeStudioHelpHub((request) => {
        openerRef.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        setState((current) => ({
          ...current,
          open: true,
          surface: "hub",
          section: "current-tool",
          toolCommandId: request.toolCommandId ?? null,
          hubTab: request.initialTab ?? "home",
          hubQuery: request.initialQuery ?? "",
          hubActions: request.actions ?? {},
        }));
      }),
    [],
  );

  const close = useCallback(() => {
    setState(CLOSED_STATE);
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() =>
      openerRef.current?.focus({ preventScroll: true }),
    );
  }, []);

  const changeSection = useCallback((section: StudioHelpCenterSection) => {
    setState((current) => {
      if (section === "current-tool") {
        return {
          ...current,
          open: true,
          surface: currentToolSurface(current.toolCommandId),
          section,
        };
      }
      return {
        ...current,
        open: true,
        surface: "center",
        section,
      };
    });
  }, []);

  const openCommandSearch = useCallback(() => {
    setState(CLOSED_STATE);
    requestStudioCommandSearch();
  }, []);

  const openManual = useCallback(() => {
    if (typeof window === "undefined") return;
    const returnPath = `${window.location.pathname}${window.location.search}`;
    const targetHref = resolveEagerContextualManualHref(state.toolCommandId, returnPath);
    window.open(targetHref, "_blank", "noopener,noreferrer");
  }, [state.toolCommandId]);

  if (!state.open) return null;

  return (
    <Suspense fallback={null}>
      {state.surface === "hub" ? (
        <StudioHelpHubDialog
          open
          initialTab={state.hubTab}
          initialQuery={state.hubQuery}
          toolCommandId={state.toolCommandId}
          actions={state.hubActions}
          onOpenLegacySection={changeSection}
          onClose={close}
        />
      ) : state.surface === "guided" ? (
        <StudioGuidedHelpDialog
          open
          initialToolCommandId={state.toolCommandId}
          onOpenSupport={changeSection}
          onOpenCommandSearch={openCommandSearch}
          onOpenManual={openManual}
          onClose={close}
        />
      ) : state.surface === "context" ? (
        <StudioContextHelpDialog
          key={state.toolCommandId ?? "studio-help-home"}
          open
          toolCommandId={state.toolCommandId}
          onClose={close}
          onOpenSection={changeSection}
        />
      ) : (
        <StudioHelpCenterDialog
          open
          section={state.section}
          toolCommandId={state.toolCommandId}
          onSectionChange={changeSection}
          onClose={close}
        />
      )}
    </Suspense>
  );
}
