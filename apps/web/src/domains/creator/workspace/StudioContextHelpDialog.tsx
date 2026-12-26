import { BookOpen, Bug, ChevronRight, ExternalLink, HelpCircle, Home, LifeBuoy, Scale, Search, Stethoscope, Wrench, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  getStudioHelpRecipe,
  type StudioContextHelpView,
  type StudioHelpRecipeDestination,
} from "../inspector/help-content";
import { helpRecipeCopy } from "../inspector/help-recipe-english";
import {
  requestStudioCommandSearch,
  type StudioHelpCenterSection,
} from "../studio-help-center-channel";
import {
  ContextHelpHomePanel,
  ContextHelpToolPanel,
  ContextHelpTroubleshootingPanel,
} from "./StudioContextHelpPanels";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

interface StudioContextHelpDialogProps {
  readonly open: boolean;
  readonly toolCommandId: string | null;
  readonly onClose: () => void;
  readonly onOpenSection: (section: StudioHelpCenterSection) => void;
}

export function StudioContextHelpDialog({
  open,
  toolCommandId,
  onClose,
  onOpenSection,
}: StudioContextHelpDialogProps) {
  const bt = useBilingual("studio.contextHelp");
  const [view, setView] = useState<StudioContextHelpView>(() => (toolCommandId ? "tool" : "home"));
  const [recipeQuery, setRecipeQuery] = useState("");
  const [initialRecipeId, setInitialRecipeId] = useState<string | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || typeof document === "undefined") return undefined;

    const { body, documentElement } = document;
    const previousBodyOverflow = body.style.overflow;
    const previousRootOverflow = documentElement.style.overflow;
    body.style.overflow = "hidden";
    documentElement.style.overflow = "hidden";

    const overlay = overlayRef.current;
    const siblings = Array.from(body.children).filter(
      (element): element is HTMLElement => element instanceof HTMLElement && element !== overlay,
    );
    const previousSiblingState = siblings.map((element) => ({
      element,
      inert: element.hasAttribute("inert"),
      ariaHidden: element.getAttribute("aria-hidden"),
    }));

    siblings.forEach((element) => {
      element.setAttribute("inert", "");
      element.setAttribute("aria-hidden", "true");
    });

    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) => !element.hasAttribute("disabled") && element.tabIndex !== -1,
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", onKeyDown, true);
      body.style.overflow = previousBodyOverflow;
      documentElement.style.overflow = previousRootOverflow;
      previousSiblingState.forEach(({ element, inert, ariaHidden }) => {
        if (!inert) element.removeAttribute("inert");
        if (ariaHidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", ariaHidden);
      });
    };
  }, [onClose, open]);

  if (!open || typeof document === "undefined") return null;

  const openCommandSearch = () => {
    onClose();
    requestStudioCommandSearch();
  };

  const openManual = () => {
    window.open("/studio/manual", "_blank", "noopener,noreferrer");
  };

  const openRecipe = (recipeId: string) => {
    const recipe = getStudioHelpRecipe(recipeId);
    setInitialRecipeId(recipeId);
    setRecipeQuery(recipe ? helpRecipeCopy(bt, recipe).title : "");
    setView("troubleshooting");
  };

  const runDestination = (destination: StudioHelpRecipeDestination) => {
    if (destination.type === "view") {
      setView(destination.view);
      return;
    }
    if (destination.type === "section") {
      onOpenSection(destination.section);
      return;
    }
    if (destination.type === "command-search") {
      openCommandSearch();
      return;
    }
    openManual();
  };

  const internalNav = [
    { id: "home" as const, label: bt("도움말 홈", "Help home"), icon: <Home className="size-4" aria-hidden="true" /> },
    { id: "tool" as const, label: bt("현재 도구", "Current tool"), icon: <BookOpen className="size-4" aria-hidden="true" /> },
    { id: "troubleshooting" as const, label: bt("문제 해결", "Troubleshoot"), icon: <Wrench className="size-4" aria-hidden="true" /> },
  ];
  const sectionNav = [
    { id: "terminology" as const, label: bt("용어 사전", "Terminology"), icon: <BookOpen className="size-4" aria-hidden="true" /> },
    { id: "diagnostics" as const, label: bt("시스템 진단", "Diagnostics"), icon: <Stethoscope className="size-4" aria-hidden="true" /> },
    { id: "recovery" as const, label: bt("작업 복구", "Recovery"), icon: <LifeBuoy className="size-4" aria-hidden="true" /> },
    { id: "license" as const, label: bt("라이선스", "Licenses"), icon: <Scale className="size-4" aria-hidden="true" /> },
    { id: "bug-report" as const, label: bt("버그 보고", "Bug report"), icon: <Bug className="size-4" aria-hidden="true" /> },
  ];

  const title = view === "home" ? bt("도움말 홈", "Help home") : view === "tool" ? bt("현재 도구 도움말", "Current tool help") : bt("문제 해결", "Troubleshoot");

  return createPortal(
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-scrim/70 p-3 sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="studio-context-help-title"
        tabIndex={-1}
        className="flex h-[min(900px,94dvh)] w-[min(1180px,96vw)] min-w-0 flex-col overflow-hidden rounded-3xl border border-line bg-canvas shadow-2xl outline-none"
      >
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-4 sm:px-5">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <HelpCircle className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-fg-2">ToonStudio Help</p>
            <h1 id="studio-context-help-title" className="truncate text-sm font-bold text-fg">{title}</h1>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={openCommandSearch}
              className="hidden h-9 items-center gap-2 rounded-lg border border-line bg-raised/50 px-3 text-xs font-semibold text-fg transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:inline-flex"
            >
              <Search className="size-3.5" aria-hidden="true" />
              {bt("기능 찾기", "Find features")}
              <kbd className="rounded border border-line bg-canvas px-1.5 py-0.5 text-xs text-fg-2">F1</kbd>
            </button>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label={bt("도움말 닫기", "Close help")}
              className="inline-flex size-9 items-center justify-center rounded-lg text-fg-2 transition hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-raised/20 p-3 md:flex" aria-label={bt("도움말 탐색", "Browse help")}>
            <nav className="space-y-1">
              {internalNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={view === item.id ? "page" : undefined}
                  className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${view === item.id ? "bg-accent/12 text-accent" : "text-fg-2 hover:bg-raised hover:text-fg"}`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </nav>
            <div className="my-3 border-t border-line" />
            <nav className="space-y-1" aria-label={bt("지원 도구", "Support tools")}>
              {sectionNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenSection(item.id)}
                  className="flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-fg-2 transition hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {item.icon}
                  {item.label}
                  <ChevronRight className="ml-auto size-3.5" aria-hidden="true" />
                </button>
              ))}
            </nav>
            <button
              type="button"
              onClick={openManual}
              className="mt-auto flex items-center gap-2 rounded-xl border border-line bg-canvas p-3 text-left text-xs font-semibold text-fg transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ExternalLink className="size-4 text-fg-2" aria-hidden="true" />
              {bt("사용자 설명서", "User manual")}
            </button>
          </aside>

          <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-line bg-canvas p-2 md:hidden" aria-label={bt("도움말 탐색", "Browse help")}>
              {internalNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={view === item.id ? "page" : undefined}
                  className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${view === item.id ? "bg-accent/12 text-accent" : "text-fg-2 hover:bg-raised"}`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>

            {view === "home" ? (
              <ContextHelpHomePanel
                toolCommandId={toolCommandId}
                onViewChange={setView}
                onOpenSection={onOpenSection}
                onOpenCommandSearch={openCommandSearch}
                onOpenManual={openManual}
                onOpenRecipe={openRecipe}
              />
            ) : view === "tool" ? (
              <ContextHelpToolPanel
                toolCommandId={toolCommandId}
                onOpenRecipe={openRecipe}
                onOpenCommandSearch={openCommandSearch}
                onOpenDiagnostics={() => onOpenSection("diagnostics")}
              />
            ) : (
              <ContextHelpTroubleshootingPanel
                initialRecipeId={initialRecipeId}
                query={recipeQuery}
                onQueryChange={(nextQuery) => {
                  setRecipeQuery(nextQuery);
                  if (!nextQuery) setInitialRecipeId(null);
                }}
                onRunDestination={runDestination}
              />
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
