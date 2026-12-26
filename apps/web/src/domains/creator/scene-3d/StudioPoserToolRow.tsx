import { SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import { TABS } from "./poser/studio-mannequin-poser-contracts";
import type { MannequinTabId } from "./poser/studio-mannequin-poser-contracts";

/** 인형 곁이 아니라 화면 폭을 다 쓰는 도구. 골랐을 때만 인형 아래에 펼친다. */
export interface StudioPoserPageTool {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** 없으면 빠른 조절 막대를 이 자리에 놓는다. */
  readonly content?: ReactNode;
  /** 무거운 도구는 펼친 동안에만 불러온다. */
  readonly lazy?: boolean;
  /** 다른 도구를 열지 않았을 때 기본으로 펼쳐 둘지 여부. */
  readonly defaultOpen?: boolean;
}

const FRONT_TABS: readonly MannequinTabId[] = ["pose", "joint", "body", "camera"];
const TAB_EN: Readonly<Record<MannequinTabId, string>> = {
  pose: "Pose", joint: "Joints", body: "Body", camera: "Camera", magic: "Magic pose", shaper: "Look",
};

/** 인형 아래의 이름표 한 줄. 자주 쓰는 넷은 바로, 나머지는 "더"에서 고른다. 다시 누르면 접힌다. */
export function StudioPoserToolRow({ tool, tools, isKo, onChoose }: {
  readonly tool: string | null;
  readonly tools: readonly StudioPoserPageTool[];
  readonly isKo: boolean;
  readonly onChoose: (tool: string | null) => void;
}): ReactElement {
  const name = (tab: (typeof TABS)[number]) => (isKo ? tab.label.split("·")[0]! : TAB_EN[tab.id]);
  const rest: readonly MoreItem[] = [
    ...TABS.filter((tab) => !FRONT_TABS.includes(tab.id)).map((tab) => ({ id: tab.id, label: name(tab), icon: SlidersHorizontal })),
    ...tools,
  ].map(({ id, label, icon }) => ({ id, label, icon, active: tool === id, onSelect: () => onChoose(tool === id ? null : id) }));
  const chosen = rest.find((item) => item.active);
  return (
    <nav className="flex shrink-0 items-stretch justify-center gap-1 border-t border-line/60 bg-panel px-1 py-1" aria-label={isKo ? "데생 인형 설정 탭" : "Mannequin tools"}>
      {FRONT_TABS.map((id) => {
        const tab = TABS.find((entry) => entry.id === id)!;
        const active = tool === id;
        return (
          <button key={id} type="button" aria-pressed={active} onClick={() => onChoose(active ? null : id)}
            className={`flex min-h-13 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold transition-colors duration-150 sm:max-w-28 [word-break:keep-all] [&_svg]:size-5 focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none ${active ? "bg-raised text-fg [&_svg]:text-accent" : "text-fg-2 hover:text-fg"}`}>
            {tab.icon}<span className="truncate">{name(tab)}</span>
          </button>
        );
      })}
      <MoreMenu label={isKo ? "더 많은 도구" : "More tools"} text={chosen?.label ?? (isKo ? "더보기" : "More")} items={rest} className="min-h-11 min-w-11 self-center" />
    </nav>
  );
}
