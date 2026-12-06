import { Layers, Lightbulb } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { buildThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";

interface StudioCreateSourceNoticesProps {
  blueprint: ReturnType<typeof buildThreeCutRemixBlueprint> | null;
  referenceSlug: string;
  importedIdea: string | null;
  onFocusName: () => void;
}

export function StudioCreateSourceNotices({ blueprint, referenceSlug, importedIdea, onFocusName }: StudioCreateSourceNoticesProps) {
  const bt = useBilingual("StudioModeProjectCreatePage");
  return (<>
    {blueprint ? (
      <div data-testid="studio-create-three-cut-remix-banner" className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-accent/50 bg-accent-soft/35 px-4 py-3 text-sm text-fg [word-break:keep-all]">
        <Layers size={16} className="shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-semibold text-fg"><span className="text-accent">{blueprint.templateNameKo}</span>{referenceSlug ? <span className="ml-2 font-mono text-xs text-fg-2">참고 리듬: {referenceSlug}</span> : null}</p>
          <p className="text-xs text-fg-2">{blueprint.primaryGenre} 장르 세로 3컷 구성({blueprint.panels.map((p) => `${p.index}컷 ${p.roleKo}`).join(" → ")}) · 생성 시 3컷 콘티 시드와 5-Lens 발상실이 자동 연결돼요.</p>
        </div>
        <button type="button" onClick={onFocusName} className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">{bt("작품명 확인", "Check title")}</button>
      </div>
    ) : null}

    {importedIdea ? (
      <p
        data-studio-imported-idea="true"
        className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-accent/40 bg-accent-soft/35 px-4 py-3 text-sm text-fg"
      >
        <Lightbulb size={16} className="shrink-0 text-accent" aria-hidden="true" />
        <span className="font-semibold text-accent">{bt("가져온 아이디어", "Imported idea")}</span>
        <span className="min-w-0 break-words font-semibold [word-break:keep-all]">{importedIdea}</span>
        <button
          type="button"
          onClick={onFocusName}
          className="ml-auto inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          {bt("프로젝트 이름으로 채웠어요 · 확인하기", "Used as the project name · Review")}
        </button>
      </p>
    ) : null}
  </>);
}
