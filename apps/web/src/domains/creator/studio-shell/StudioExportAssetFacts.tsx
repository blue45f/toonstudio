import { ArrowRight, Images, Languages, MessageSquare, ShieldAlert } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface StudioExportProjectFacts {
  readonly blockedAssets: number;
  readonly warningAssets: number;
  readonly localization: number;
  readonly comments: number;
}

/** 작품에 남은 확인거리 네 가지. 0은 조용히, 남은 것만 색으로 보인다. 누르면 고치는 화면으로 간다. */
export function StudioExportAssetFacts({ projectId, facts, requireRights }: {
  readonly projectId: string;
  readonly facts: StudioExportProjectFacts;
  /** 이 목적지가 상업 권리를 요구하는지. 요구하면 권리 문제는 차단이다. */
  readonly requireRights: boolean;
}) {
  const bt = useBilingual("StudioExportAdvancedDetails");
  const base = `/studio/p/${encodeURIComponent(projectId)}`;
  const items = [
    { id: "rights", icon: ShieldAlert, label: bt("권리 확인 필요 소재", "Blocked assets"), count: facts.blockedAssets, blocks: requireRights, href: `${base}/assets?view=rights`, cta: bt("권리 확인하기", "Check rights") },
    { id: "missing", icon: Images, label: bt("사용 조건 주의 소재", "Asset warnings"), count: facts.warningAssets, blocks: false, href: `${base}/assets?view=missing`, cta: bt("소재 점검하기", "Inspect assets") },
    { id: "localization", icon: Languages, label: bt("다국어 대사 넘침", "Localization blocks"), count: facts.localization, blocks: true, href: `${base}/story?view=localization`, cta: bt("대사 길이 보기", "Check dialogue") },
    { id: "review", icon: MessageSquare, label: bt("남은 피드백 메모", "Open review"), count: facts.comments, blocks: false, href: `${base}/review`, cta: bt("피드백 열기", "Open review") },
  ] as const;
  return (
    <ul className="grid border-t border-line/60 sm:grid-cols-2 sm:gap-x-6">
      {items.map(({ id, icon: Icon, label, count, blocks, href, cta }) => (
        <li key={id} className="min-w-0 border-b border-line/60">
          <Link
            href={href}
            data-testid={`studio-export-jump-${id}`}
            data-remaining={count > 0}
            className="group/fact flex min-h-12 min-w-0 items-center gap-3 py-2 text-sm hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
          >
            <Icon size={17} aria-hidden="true" className={cn("shrink-0", count > 0 ? (blocks ? "text-bad" : "text-warn") : "text-fg-3")} />
            <span className={cn("min-w-0 flex-1", count > 0 ? "font-bold text-fg" : "text-fg-3")}>{label}</span>
            <b className={cn("text-base tabular-nums", count > 0 ? (blocks ? "text-bad" : "text-warn") : "font-semibold text-fg-3")}>{count}</b>
            <span className="sr-only">{cta}</span>
            <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-fg-3 group-hover/fact:text-accent" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
