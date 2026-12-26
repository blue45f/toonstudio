"use no memo";
// 호스트가 같은 참조로 최신 선택과 배치 위치를 전달할 수 있다.
import { useLayoutEffect, useRef, useState } from "react";

import { StudioStageAddCard } from "./StudioStageAddCard";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import { tabletopChoices, type StageTabletop } from "./studio-stage-tabletop";
import { planStageTabletop, selectedTabletop, type StageTabletopHost } from "./studio-stage-tabletop-scene";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StageTabletopHost;
  readonly busy: boolean;
  readonly onAdd: AddStageFurniture;
}

export function StudioStageTabletopTools(props: Props) {
  const selected = selectedTabletop(props.h);
  return selected && <TabletopChoices key={selected.model.id} {...props} surface={selected.surface} />;
}

function TabletopChoices({ h, busy, onAdd, surface }: Props & { readonly surface: StageTabletop }) {
  const bt = useBilingual("StudioStageTabletopTools");
  const [notice, setNotice] = useState("");
  const current = useRef<StageTabletopHost | null>(null);
  useLayoutEffect(() => {
    current.current = h;
    return () => { current.current = null; };
  });
  const choices = tabletopChoices(surface);
  if (!choices.length) return null;
  const disabled = busy || h.isTransforming || h.physicsInteractionLocked || h.isRestoringScene;
  const place = (id: string, label: string) => {
    if (disabled) return;
    const plan = planStageTabletop(h, id);
    if (typeof plan === "string") {
      const reasons = {
        unavailable: bt("모델을 모두 불러온 뒤 가구를 다시 선택해 주세요.", "Wait for the scene to load, then select the furniture again."),
        tilted: bt("상판을 수평으로 맞춘 뒤 다시 시도해 주세요.", "Level the tabletop and try again."),
        full: bt("이 소품을 놓을 자리가 없어요. 다른 소품을 옮기거나 더 작은 것을 골라 주세요.", "There’s no room for this item. Move another item or choose a smaller one."),
      };
      setNotice(reasons[plan]);
      return;
    }
    setNotice("");
    onAdd(label, [plan.spec], () => {
      const next = current.current && planStageTabletop(current.current, id);
      return !!next && typeof next !== "string" && next.key === plan.key;
    });
  };
  const title = bt("상판에 소품 놓기", "Place on tabletop");
  return (
    <section data-testid="studio-stage-tabletop" aria-label={title} className="grid min-w-0 gap-2 [word-break:keep-all]">
      <div>
        <h4 className="text-sm font-bold text-fg">{title}</h4>
        <p className="text-xs leading-relaxed text-fg-2">{bt("가구 방향에 맞춰 빈자리에 놓아요.", "Items face the same way as the table and avoid occupied space.")}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {choices.map(({ entry, size, ko, en }) => {
          const label = bt(ko, en);
          const width = Math.round(size[0] * 100);
          return <StudioStageAddCard key={entry.id} testId={"studio-tabletop-" + entry.id} label={label}
            caption={bt(`기본 너비 ${width}cm`, `Base width ${width} cm`)}
            thumbnail={WEBTOON_STAGE_FOLDER + "/catalog/" + entry.id + ".webp"}
            disabled={Boolean(disabled)} onAdd={() => place(entry.id, label)} />;
        })}
      </div>
      {notice && <p role="status" className="text-xs leading-relaxed text-fg-2">{notice}</p>}
    </section>
  );
}
