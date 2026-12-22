import { ChevronDown, FileUp, LayoutTemplate, MoreHorizontal, Shapes } from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";

import { LoadingState } from "@/shared/components/LoadingState";
import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { CloudCreditHubDisclosure } from "../generative/CloudCreditHubDisclosure";
import { CreateStartGrandAtelierSection } from "./CreateStartGrandAtelierSection";
import { CreateStartDestinations } from "./CreateStartDestinations";

const AiComposer = lazyRetry(
  () => import("../ai-quick-blueprint/AiQuickBlueprintComposer").then((module) => ({ default: module.AiQuickBlueprintComposer })),
  "AiQuickBlueprintComposer",
);
const PersonalStyle = lazyRetry(
  () => import("../ai/StudioPersonalStyleQuickHub").then((module) => ({ default: module.StudioPersonalStyleQuickHub })),
  "StudioPersonalStyleQuickHub",
);

/** 한 번 연 도구는 접어도 작성 상태와 진행 중인 작업을 유지한다. */
function ToolSection({ title, kind, testId, children, requested = false, anchorRequested = false }: {
  readonly title: string;
  readonly kind: WorkflowVisual;
  readonly testId: string;
  readonly children: ReactNode;
  readonly requested?: boolean;
  readonly anchorRequested?: boolean;
}) {
  const [open, setOpen] = useState(requested);
  const [activated, setActivated] = useState(requested);
  useEffect(() => {
    if (requested) { setOpen(true); setActivated(true); }
  }, [requested]);
  useEffect(() => {
    if (anchorRequested) { setOpen(true); setActivated(true); }
  }, [anchorRequested]);
  return <details data-testid={testId} className="create-start-tool-section" open={open} onToggle={(event) => {
    if (event.target !== event.currentTarget) return;
    setOpen(event.currentTarget.open);
    if (event.currentTarget.open) setActivated(true);
  }}>
    <summary><WorkflowIllustration kind={kind} decorative /><span>{title}</span><ChevronDown size={18} aria-hidden="true" /></summary>
    {activated ? <div className="create-start-tool-body">{children}</div> : null}
  </details>;
}

export function CreateStartToolbox({ storyHref, initialIdea, requestComposer, composerAnchorRequested, locale, children }: {
  readonly storyHref: string;
  readonly initialIdea: string;
  readonly requestComposer: boolean;
  readonly composerAnchorRequested: boolean;
  readonly locale: "ko" | "en";
  readonly children?: ReactNode | ((open: boolean) => ReactNode);
}) {
  const bt = useBilingual("CreateStartToolbox");
  const [open, setOpen] = useState(requestComposer);
  const [activated, setActivated] = useState(requestComposer);
  useEffect(() => {
    if (requestComposer) { setOpen(true); setActivated(true); }
  }, [requestComposer]);
  useEffect(() => {
    if (composerAnchorRequested) { setOpen(true); setActivated(true); }
  }, [composerAnchorRequested]);
  // 나머지 시작 도구는 그림 단추 한 줄. 그 밖의 도구는 줄 끝 ⋯ 안에 접어 둔다(연 뒤에만 불러온다).
  return <div className="create-start-tools" data-open={open ? "true" : undefined}>
    <div className="create-start-iconrow" role="group" aria-label={bt("바로 시작", "Quick starts")}>
      <Link href="/studio/new" className="create-start-icon">
        <span aria-hidden="true"><Shapes size={22} /></span>{bt("형식 고르기", "Pick a format")}
      </Link>
      <Link href="/studio/templates" className="create-start-icon">
        <span aria-hidden="true"><LayoutTemplate size={22} /></span>{bt("템플릿", "Templates")}
      </Link>
      <Link href="/studio/import" className="create-start-icon">
        <span aria-hidden="true"><FileUp size={22} /></span>{bt("가져오기", "Import")}
      </Link>
    </div>
    <details className="create-start-toolbox" data-testid="create-start-toolbox" open={open} onToggle={(event) => {
      if (event.target !== event.currentTarget) return;
      setOpen(event.currentTarget.open);
      if (event.currentTarget.open) setActivated(true);
    }}>
      <summary className="create-start-icon" aria-label={bt("다른 도구로 시작", "Start with other tools")}>
        <span aria-hidden="true"><MoreHorizontal size={22} /></span>
        <span aria-hidden="true">{bt("더보기", "More")}</span>
      </summary>
      {activated ? <div className="create-start-toolbox-body">
        <CreateStartDestinations />
        <div className="create-start-tool-pickers">
        <ToolSection title={bt("규격·제작 도구", "Formats & tools")} kind="create" testId="create-atelier-disclosure">
          <CreateStartGrandAtelierSection storyHref={storyHref} />
        </ToolSection>
        <ToolSection title={bt("AI 콘티", "AI storyboard")} kind="storyboard-preview" testId="create-ai-blueprint-disclosure" requested={requestComposer} anchorRequested={composerAnchorRequested}>
          <Suspense fallback={<LoadingState variant="skeleton" label={bt("콘티 도구 불러오는 중", "Loading storyboard tools")} />}>
            <AiComposer initialIdea={initialIdea} className="mt-0 border-0 bg-transparent p-0 shadow-none sm:p-0" />
          </Suspense>
        </ToolSection>
        <ToolSection title={bt("나만의 화풍", "My art style")} kind="brushes" testId="create-personal-style-disclosure">
          <Suspense fallback={<LoadingState variant="skeleton" label={bt("화풍 도구 불러오는 중", "Loading style tools")} />}>
            <PersonalStyle locale={locale} />
          </Suspense>
        </ToolSection>
        </div>
        <CloudCreditHubDisclosure dataTestId="create-cloud-credit-hub" defaultPrompt={initialIdea} className="mt-2" />
        {typeof children === "function" ? children(open) : children}
      </div> : null}
    </details>
  </div>;
}
