import { useId, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { MANUAL_PIPELINE_STAGES } from "./manual-pipeline-compass";
import { MANUAL_QUICK_START } from "./manual-quick-start";
import { MANUAL_BASE_PATH, manualArticleHref } from "./studio-manual-search";

const LINK_CLASS = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function NewTabLink({ href, className, children }: { readonly href: string; readonly className?: string; readonly children: ReactNode }) {
  const bt = useBilingual("ManualLearningOrder");
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn(LINK_CLASS, className)}>
      {children}
      <span className="sr-only">{" "}{bt("(새 탭)", "(new tab)")}</span>
    </a>
  );
}

/**
 * 사용 설명서의 실제 글로 이어 주는 «익히는 순서».
 * 설명이나 단축키를 여기에 따로 적지 않는다. 사용 설명서와 어긋난 안내가 두 벌 생기기 때문이다.
 */
export function ManualLearningOrder() {
  const bt = useBilingual("ManualLearningOrder");
  const id = useId();
  return (
    <section data-testid="manual-learning-order" aria-labelledby={`${id}-title`} className="space-y-5 text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
      <header className="space-y-1.5">
        <h3 id={`${id}-title`} className="text-base font-semibold">{bt("작업실 사용법과 연습 순서", "Studio guide and practice order")}</h3>
        <p className="max-w-[60ch] text-sm text-fg-2">
          {bt(
            "처음이라면 네 걸음을 차례로 따라 해 보세요. 익숙해지면 지금 하는 단계의 글만 골라 읽어도 돼요.",
            "New here? Follow the four steps in order. After that, read only the guide for the stage you are on. The articles are written in Korean.",
          )}
        </p>
      </header>

      <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
        {MANUAL_QUICK_START.map((step, index) => (
          <li key={step.id}>
            <NewTabLink href={manualArticleHref(step.id)} className="h-full w-full items-start gap-3 bg-card p-3">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-xs tabular-nums">{index + 1}</span>
              <span className="min-w-0 space-y-0.5">
                <span className="block text-sm">{bt(step.ko, step.en)}</span>{" "}
                <span className="block font-normal text-fg-2">{bt(step.detailKo, step.detailEn)}</span>
              </span>
            </NewTabLink>
          </li>
        ))}
      </ol>

      <section aria-labelledby={`${id}-stages`} className="space-y-2">
        <h4 id={`${id}-stages`} className="text-sm font-semibold">{bt("제작 단계마다 볼 글", "Guides for each stage")}</h4>
        <ol className="divide-y divide-line border-y border-line">
          {MANUAL_PIPELINE_STAGES.map((stage) => {
            const name = bt(stage.shortLabel.ko, stage.shortLabel.en);
            return (
              <li key={stage.id} className="space-y-2 py-3">
                <p className="text-sm font-semibold">{name}</p>
                <p className="max-w-[60ch] text-xs text-fg-2">{bt(stage.summary.ko, stage.summary.en)}</p>
                <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-fg-2">
                  {stage.shortcuts.map((shortcut) => (
                    <li key={shortcut.keys} className="inline-flex items-center gap-1.5">
                      <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-fg">{bt(shortcut.keys, shortcut.keysEn ?? shortcut.keys)}</kbd>{" "}
                      {bt(shortcut.label.ko, shortcut.label.en)}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <NewTabLink href={manualArticleHref(stage.primaryArticleId)}>
                    <span className="sr-only">{name}{" "}</span>
                    {bt("사용법 읽기", "Read the guide")}
                  </NewTabLink>
                  <NewTabLink href={stage.primaryWorkspacePath}>{bt(stage.primaryWorkspaceLabel.ko, stage.primaryWorkspaceLabel.en)}</NewTabLink>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <NewTabLink href={MANUAL_BASE_PATH}>
        <ExternalLink size={14} aria-hidden />
        {bt("사용 설명서 전체 보기", "Open the full manual")}
      </NewTabLink>
    </section>
  );
}
