import { useId } from "react";
import type { SeasonPlan } from "@toonstudio/contracts/production";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { deriveScopedEpisodeOpeningHandoff } from "./studio-episode-opening-handoff";
import { applyNextEpisodeOpeningDraft, type EpisodePlanWithSynopsis } from "./studio-episode-synopsis";

export function StudioEpisodeOpeningHandoff({
  season,
  plans,
  draft,
  onChange,
}: {
  readonly season: SeasonPlan;
  readonly plans: readonly EpisodePlanWithSynopsis[];
  readonly draft: EpisodePlanWithSynopsis;
  readonly onChange: (openingHook: string) => void;
}) {
  const bt = useBilingual("StudioEpisodeOpeningHandoff");
  const hintId = useId();
  const handoff = deriveScopedEpisodeOpeningHandoff(season, plans, draft);
  const source = handoff.draft;
  const hint = handoff.targetHasOpeningHook
    ? bt("도입부가 이미 입력되어 있어 가져오기로 덮어쓰지 않아요.", "The opening already has text and will not be replaced by an import.")
    : !source
      ? bt("같은 작품·시즌에 이전 회차가 없어요. 도입부를 직접 써 보세요.", "There is no earlier episode in this project and season. Write an opening directly.")
      : !source.hasSeed
        ? bt("이전 회차에 이어받을 마무리 훅이나 다음 도입부가 없어요.", "The previous episode has no closing hook or next opening to import.")
        : bt("이전 회차의 문장을 도입부 초안으로 넣어요. 내용을 확인한 뒤 저장해 주세요.", "Import the previous episode's text as an opening draft, then review and save it.");

  return (
    <section
      aria-label={bt("이전 회차에서 이어가기", "Continue from the previous episode")}
      className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3.5 [overflow-wrap:anywhere] [word-break:keep-all]"
    >
      <label className="block text-xs font-semibold text-fg-2">
        {bt("도입부 훅", "Opening hook")}
        <textarea
          value={draft.openingHook}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={hintId}
          rows={3}
          className="mt-1.5 min-h-11 w-full resize-y rounded-lg border border-line bg-panel px-3 py-2.5 text-sm leading-relaxed text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </label>
      {source?.hasSeed ? (
        <div className="space-y-1.5 text-xs leading-relaxed text-fg-2">
          <p className="font-semibold text-fg">
            {bt("이전 회차", "Previous episode")}: {source.previousEpisodeNumber} · {source.previousTitle}
          </p>
          <p>
            {source.sourceField === "nextOpening"
              ? bt("이전 회차에서 계획한 다음 도입부", "Next opening planned in the previous episode")
              : bt("이전 회차의 마무리 훅", "Closing hook from the previous episode")}
          </p>
          <blockquote className="whitespace-pre-wrap border-l-2 border-accent/50 pl-3 text-fg">
            {source.sourceText}
          </blockquote>
        </div>
      ) : null}
      <p id={hintId} role="status" className="text-xs leading-relaxed text-fg-2">{hint}</p>
      <button
        type="button"
        disabled={!handoff.autoFillOpeningHook}
        onClick={() => {
          const applied = applyNextEpisodeOpeningDraft(draft, handoff.draft);
          if (applied.applied) onChange(applied.plan.openingHook);
        }}
        className="min-h-11 max-w-full rounded-lg border border-line bg-panel px-3.5 py-2 text-left text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:text-fg-2"
      >
        {bt("이전 회차 도입부 가져오기", "Import the previous episode opening")}
      </button>
    </section>
  );
}
