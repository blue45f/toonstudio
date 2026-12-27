import { Replace } from "lucide-react";

import { StudioStageAddCard } from "./StudioStageAddCard";
import { StudioStageIllustration } from "./StudioStageIllustration";
import type { AddWebtoonModels } from "./StudioWebtoonStageLibrary";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { readStageBackdropReplacement } from "./studio-stage-backdrop-replacement";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly host: StudioStageSpawnerHostLike;
  readonly busy: boolean;
  readonly onAdd: AddWebtoonModels;
}

/** 구도나 배역을 건드리지 않고 현재 배경 한 개를 교체할 수 있을 때만 보여 준다. */
export function StudioStageBackdropReplacement({ host, busy, onAdd }: Props) {
  const bt = useBilingual("StudioStageBackdropReplacement");
  const current = readStageBackdropReplacement(host);
  if (!current) return null;
  const { item, entry: active } = current;
  const name = item.name || bt(active.labelKo, active.labelEn);
  const alternatives = STAGE_BACKDROPS.filter(({ entry }) => entry.id !== active.id && canSelectStudioStageCatalogEntry(entry));
  if (!alternatives.length) return null;
  const disabled = busy || Boolean(host.isUploadingModel);
  return (
    <div role="group" aria-label={bt("배경만 바꾸기", "Switch backdrop")} data-testid="stage-backdrop-picker"
      className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-2 [overflow-wrap:anywhere] [word-break:keep-all]">
      <h4 className="flex items-center gap-1.5 text-sm font-bold leading-snug text-fg">
        <Replace size={15} aria-hidden className="shrink-0" />
        {bt("배경만 바꾸기", "Switch backdrop")}
      </h4>
      <p className="text-xs leading-relaxed text-fg-2">
        {bt(`‘${name}’ 대신 놓을 배경을 고르세요. 인물과 소품, 구도는 그대로예요.`,
          `Choose a backdrop to replace “${name}”. Keep the cast, props and camera in place.`)}
      </p>
      <div className="grid min-w-0 grid-cols-3 items-stretch gap-1.5">
        {alternatives.map(({ entry, asset }) => {
          const label = bt(entry.labelKo, entry.labelEn);
          return <StudioStageAddCard key={entry.id} compact testId={`stage-swap-${entry.id}`}
            thumbnail={<StudioStageIllustration source={asset.thumbnailUrl} />} label={label}
            caption={`${asset.provenance.author} · ${asset.provenance.license}`} replaceTarget={name} disabled={disabled}
            onAdd={() => {
              if (disabled || !canSelectStudioStageCatalogEntry(entry)) return;
              onAdd(label, [{ entry, replaceInstanceId: item.instanceId, replaceSetting: [item], replaceBackdrop: true }]);
            }} />;
        })}
      </div>
      <p className="text-xs leading-relaxed text-fg-2">{[...new Set(alternatives.map(({ asset }) => `${asset.provenance.author} · ${asset.provenance.license}`))].join(", ")}</p>
    </div>
  );
}
