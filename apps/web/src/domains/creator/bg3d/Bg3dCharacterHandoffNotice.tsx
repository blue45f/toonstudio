import { Ruler, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useInRouterContext, useLocation } from "react-router-dom";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { parseStudioWorkspaceRoute, studio2dPathname, studioDocumentToolNavigation } from "../project/workspace-route";
import { readPendingCharacterShaperHandoff } from "./studio-bg3d-character-handoff";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type CharacterSurface = "character" | "poser";

interface CharacterLinkProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly testId?: string;
}

/** 새 원고로 이탈하지 않도록 작품·리믹스·초안과 원고 복귀 경로를 함께 유지한다. */
export function Bg3dCharacterEditorLink({
  children, className, surface = "character", testId,
}: CharacterLinkProps & { readonly surface?: CharacterSurface }) {
  const classes = cn("inline-flex min-h-11 min-w-11 items-center rounded-lg font-semibold text-accent", STUDIO_FOCUS_RING, className);
  return useInRouterContext()
    ? <CharacterDocumentLink surface={surface} className={classes} testId={testId}>{children}</CharacterDocumentLink>
    : <a href={studio2dPathname(null, surface)} className={classes} data-testid={testId}>{children}</a>;
}

function CharacterDocumentLink({ children, className, surface, testId }: CharacterLinkProps & { readonly surface: CharacterSurface }) {
  const location = useLocation();
  const route = parseStudioWorkspaceRoute(location);
  const next = route.valid ? studioDocumentToolNavigation(route, surface, location) : null;
  return (
    <Link to={next?.href ?? studio2dPathname(null, surface)} replace={next?.switchTool ?? false}
      state={next?.state} className={className} data-testid={testId}>
      {children}
    </Link>
  );
}

interface Props {
  readonly busy: boolean;
}

/** 라우터 없이 연 원고에는 다른 작업의 설정표를 노출하지 않는다. */
export function Bg3dCharacterHandoffNotice({ busy }: Props) {
  return useInRouterContext() ? <CharacterDraftNotice busy={busy} /> : null;
}

function CharacterDraftNotice({ busy }: Props) {
  const bt = useBilingual("Bg3dCharacterHandoffNotice");
  const location = useLocation();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const draft = readPendingCharacterShaperHandoff(location.state);
  if (!draft || dismissed === location.key) return null;
  return (
    <section
      aria-label={bt("3D 캐릭터 체형 초안", "3D character proportions")}
      data-testid="bg3d-assistant-shaper-handoff"
      className="mb-2 flex min-w-0 items-start gap-2 rounded-xl border border-accent/40 bg-accent-soft/40 p-2 text-xs leading-relaxed text-fg [word-break:keep-all]"
    >
      <Ruler className="mt-1 size-4 shrink-0 text-accent" aria-hidden />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <h3 className="font-semibold">{draft.name}</h3>
        <p className="font-medium tabular-nums">
          {bt("체형 초안", "Proportion draft")} · {Math.round(draft.metricHeightMeters * 100)} cm · {draft.headRatio.toFixed(1)}{bt("등신", " heads")}
        </p>
        <p className="mt-1 text-fg-2">
          {bt(
            "이 초안에는 모델이 없어요. 원고의 3D 캐릭터에서 인물을 고르고 ‘3D 배경에 배치’를 눌러 주세요.",
            "This draft has no model. Open 3D Character on this page, choose a character and select “Place in 3D background”.",
          )}
        </p>
        {!busy ? (
          <Bg3dCharacterEditorLink className="mt-1 border border-accent/40 bg-card px-3 hover:bg-raised">
            {bt("3D 캐릭터 열기", "Open 3D Character")}
          </Bg3dCharacterEditorLink>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={bt("체형 초안 안내 닫기", "Dismiss proportion draft")}
        disabled={busy}
        onClick={() => setDismissed(location.key)}
        className={cn("grid size-11 shrink-0 place-items-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-50", STUDIO_FOCUS_RING)}
      >
        <X size={16} aria-hidden />
      </button>
    </section>
  );
}
