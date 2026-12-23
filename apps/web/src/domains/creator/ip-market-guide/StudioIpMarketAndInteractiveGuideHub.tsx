/**
 * 작품을 넓힐 때 쓰는 도구 묶음(탭 두 개): 대본을 게임 대사 파일로 바꾸기, 수익 나누기와 굿즈 점검.
 * 작업실 사용법은 여기서 따로 가르치지 않는다. 사용 설명서로 이어 주는 `manual/ManualLearningOrder`가 맡는다.
 */

import { useState, type KeyboardEvent } from "react";

import "./ip-market-guide-hub.css";
import { GameDialogueTabPanel } from "./GameDialogueTabPanel";
import { GoodsPrintCheckCard } from "./GoodsPrintCheckCard";
import { ReaderGoodsProposalCard } from "./ReaderGoodsProposalCard";
import { RevenueSplitCard } from "./RevenueSplitCard";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioIpMarketAndInteractiveGuideHubProps {
  /** 게임 대사 파일 첫 줄에 적을 작품 이름. */
  readonly projectTitle?: string;
  readonly onStatusNotice?: (message: string) => void;
}

const TAB_IDS = ["game-dialogue", "money-goods"] as const;
type HubTabId = (typeof TAB_IDS)[number];

const TAB_IMAGES: Readonly<Record<HubTabId, string>> = {
  "game-dialogue": "/assets/studio/vibrant-sprites/tech-remotion.webp",
  "money-goods": "/assets/studio/vibrant-sprites/emblem-market.webp",
};

const tabElementId = (id: HubTabId) => `img-hub-tab-${id}`;

export function StudioIpMarketAndInteractiveGuideHub({ projectTitle, onStatusNotice }: StudioIpMarketAndInteractiveGuideHubProps) {
  const bt = useBilingual("GrowthToolsHub");
  const [activeTab, setActiveTab] = useState<HubTabId>("game-dialogue");
  const labels: Readonly<Record<HubTabId, readonly [name: string, note: string]>> = {
    "game-dialogue": [bt("게임 대사 파일", "Game dialogue file"), bt("Ren'Py 스크립트, CSV 표", "Ren'Py script, CSV table")],
    "money-goods": [bt("수익 나누기·굿즈 점검", "Revenue split and goods check"), bt("함께 만든 사람, 인쇄 크기", "Collaborators, print size")],
  };

  const moveTab = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = TAB_IDS.length - 1;
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActiveTab(TAB_IDS[next]!);
    document.getElementById(tabElementId(TAB_IDS[next]!))?.focus();
  };

  return (
    <section
      className="img-hub-shell"
      data-active-tab={activeTab}
      data-testid="studio-ip-market-guide-hub"
      aria-labelledby="img-hub-main-title"
    >
      <div className="img-hub-inner">
        <header className="img-hub-header">
          <h2 id="img-hub-main-title" className="img-hub-title">{bt("작품을 넓히는 도구", "Tools for taking your work further")}</h2>
          <p className="img-hub-lead">
            {bt(
              "웹툰 대본을 비주얼노벨에서 쓰는 파일로 바꾸고, 함께 만든 사람끼리 수익을 나눠 보고, 굿즈를 맡기기 전에 크기와 해상도를 점검해요.",
              "Turn a webtoon script into a file for visual novels, work out how to split revenue with your collaborators, and check size and resolution before you order goods.",
            )}
          </p>
        </header>

        <div className="img-hub-tablist" role="tablist" aria-label={bt("도구 고르기", "Choose a tool")}>
          {TAB_IDS.map((tab, index) => {
            const selected = activeTab === tab;
            const [name, note] = labels[tab];
            return (
              <button
                key={tab}
                id={tabElementId(tab)}
                type="button"
                role="tab"
                className="img-hub-tab"
                aria-selected={selected}
                aria-controls={`img-hub-panel-${tab}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab)}
                onKeyDown={(event) => moveTab(event, index)}
              >
                <img src={TAB_IMAGES[tab]} alt="" aria-hidden="true" className="img-hub-sprite-img-lg" />
                <span className="flex min-w-0 flex-col items-start text-left">
                  <span>{name}</span>{" "}
                  <span className="text-xs font-medium text-fg-2">{note}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* 탭을 오가도 적던 대본과 숫자가 남도록 두 칸을 함께 두고 하나만 보인다. */}
        {TAB_IDS.map((tab) => (
          <div key={tab} id={`img-hub-panel-${tab}`} role="tabpanel" aria-labelledby={tabElementId(tab)} hidden={activeTab !== tab}>
            {tab === "game-dialogue" ? (
              <GameDialogueTabPanel projectTitle={projectTitle} />
            ) : (
              <div className="img-hub-grid">
                <div className="img-hub-grid img-hub-grid-2">
                  <RevenueSplitCard />
                  <GoodsPrintCheckCard />
                </div>
                <ReaderGoodsProposalCard onNotify={onStatusNotice} />
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
