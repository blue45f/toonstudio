/**
 * 세계관 설정 허브 장착 표면 — StudioWorldLoreHub 에 고유명사 일관성 검사 패널을 연결한다.
 */
import { Suspense, useMemo, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { StudioProjectDiagnosticSource } from "../project/project-diagnostics";
import type { StudioProjectPlanningState } from "./studio-planning-store";
import {
  StudioLoreNameCheckPanel,
  type LoreNameCheckPreset,
} from "./StudioLoreNameCheckPanel";
import { buildLoreNameDictionary } from "./studio-lore-name-check";
import {
  nextLoreEntryId,
  upsertLoreEntry,
  withLoreEntryDefaults,
  type StudioLoreEntry,
  type StudioLoreEntryKind,
} from "./studio-world-lore";
import {
  saveStudioWorldLoreEntries,
  type StudioWorldLoreState,
} from "./studio-world-lore-store";

const LazyWorldLoreHub = lazyRetry(() => import("./StudioWorldLoreHub").then((m) => ({ default: m.StudioWorldLoreHub })), "StudioWorldLoreHub");

export interface StudioWorldLoreSurfaceProps {
  readonly projectId: string;
  readonly lore: StudioWorldLoreState | null;
  readonly source: StudioProjectDiagnosticSource | null;
  readonly planning: StudioProjectPlanningState | null;
  readonly onLoreSaved: (next: StudioWorldLoreState) => void;
}

function buildEpisodeSynopsisPresets(
  planning: StudioProjectPlanningState | null,
): readonly LoreNameCheckPreset[] {
  if (!planning) return [];
  const perEpisode: LoreNameCheckPreset[] = [];
  const allBlocks: string[] = [];
  for (const plan of planning.plans) {
    const chunks = [
      plan.title.trim(),
      plan.logline.trim(),
      plan.goal?.trim() ?? "",
      plan.synopsis?.trim() ?? "",
      plan.turningPoints.join("\n").trim(),
      plan.cliffhanger.trim(),
    ].filter(Boolean);
    if (chunks.length === 0) continue;
    const text = chunks.join("\n");
    perEpisode.push({
      label: `${plan.episodeNumber}화 줄거리`,
      text,
    });
    allBlocks.push(`[${plan.episodeNumber}화] ${text}`);
  }
  if (allBlocks.length > 1) {
    return [{ label: "전체 회차 줄거리", text: allBlocks.join("\n\n") }, ...perEpisode];
  }
  return perEpisode;
}

export function StudioWorldLoreSurface({
  projectId,
  lore,
  source,
  planning,
  onLoreSaved,
}: StudioWorldLoreSurfaceProps) {
  const t = useBilingual("StudioProjectStoryPlanning.worldLore");
  const [nameCheckOpen, setNameCheckOpen] = useState(false);

  const dictionary = useMemo(
    () => buildLoreNameDictionary(source?.story.bible ?? null, lore),
    [source, lore],
  );
  const presets = useMemo(() => buildEpisodeSynopsisPresets(planning), [planning]);

  if (!lore) return null;

  const persistEntries = (entries: readonly StudioLoreEntry[]) => {
    try {
      onLoreSaved(saveStudioWorldLoreEntries(window.localStorage, projectId, entries, window));
    } catch {
      // 저장 공간 오류 시 현재 화면 초안을 유지한다.
    }
  };

  const handleRegisterAlias = (sourceId: string, alias: string) => {
    const clean = alias.trim();
    if (!clean) return;
    const target = lore.entries.find((entry) => entry.id === sourceId);
    if (!target || target.aliases.includes(clean)) return;
    const updated = upsertLoreEntry(lore, {
      ...target,
      aliases: [...target.aliases, clean],
    });
    persistEntries(updated.entries);
  };

  const handleRegisterNewEntry = (name: string, kind: StudioLoreEntryKind) => {
    const clean = name.trim();
    if (!clean) return;
    const created = withLoreEntryDefaults({
      id: nextLoreEntryId(lore, kind),
      kind,
      name: clean,
      aliases: [],
      summary: "",
      details: "",
      eraLabel: "",
      timelineOrder: null,
      relatedEntryIds: [],
      characterIds: [],
      origin: "authored",
      status: "speculative",
    });
    persistEntries(upsertLoreEntry(lore, created).entries);
  };

  const nameCheckSlot = (
    <details
      data-testid="world-lore-name-check-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) setNameCheckOpen(true);
      }}
      className="mt-5 rounded-xl border border-line bg-panel p-3"
    >
      <summary
        onClick={() => setNameCheckOpen(true)}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span>{t("고유명사 표기 일관성 검사", "Proper-noun consistency check")}</span>
        <span className="font-mono text-xs tabular-nums text-fg-3">
          {t(`사전 ${dictionary.length}개 항목`, `${dictionary.length} dictionary terms`)}
        </span>
      </summary>
      {nameCheckOpen ? (
        <div className="mt-3 border-t border-line pt-3">
          <StudioLoreNameCheckPanel
            dictionary={dictionary}
            presets={presets}
            onRegisterAlias={handleRegisterAlias}
            onRegisterNewEntry={handleRegisterNewEntry}
          />
        </div>
      ) : null}
    </details>
  );

  return (
    <Suspense fallback={null}>
      <LazyWorldLoreHub
        lore={lore}
        characters={source?.story.bible.characters ?? []}
        onSaveEntries={persistEntries}
        nameCheck={nameCheckSlot}
      />
    </Suspense>
  );
}
