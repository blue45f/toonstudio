import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { siteTabId, siteTabPanelId } from "@/domains/legal/public/site-tabs";
import "@/shared/components/scene/scene.css";

import { ObjectArt } from "./ObjectArt";
import type { ObjectArtName } from "./ObjectArt";

export interface SettingsTileTab<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly art: ObjectArtName;
}

/**
 * 설정 영역 다섯 칸. 그림 타일이지만 의미는 탭이라 tablist·방향키를 그대로 지킨다.
 * 고른 칸만 아래에 열린다.
 */
export function SettingsTileTabs<T extends string>({
  tabs, value, onChange, label, idPrefix,
}: {
  readonly tabs: readonly SettingsTileTab<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly label: string;
  readonly idPrefix: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  // 화살표로 옮긴 직후 뒤로 가면 화면은 바뀐 적이 없어 value도 그대로다. 그때도 초점이 고른 칸으로 돌아오게 한 번 더 맞춘다.
  const [historyMoves, setHistoryMoves] = useState(0);
  useEffect(() => {
    const onPopState = () => setHistoryMoves((count) => count + 1);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useLayoutEffect(() => {
    if (refs.current.some((node) => node === document.activeElement)) {
      refs.current[tabs.findIndex((tab) => tab.id === value)]?.focus();
    }
  }, [historyMoves, tabs, value]);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index - 1 + tabs.length) % tabs.length
        : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    const tab = tabs[next];
    if (!tab) return;
    onChange(tab.id);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="settings-tiles">
      {tabs.map((tab, index) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(node) => { refs.current[index] = node; }}
            type="button"
            role="tab"
            id={siteTabId(idPrefix, tab.id)}
            aria-controls={siteTabPanelId(idPrefix, tab.id)}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className="picture-tile settings-tile"
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => move(event, index)}
          >
            <span className="picture-tile__art" data-ratio="photo">
              <ObjectArt name={tab.art} />
            </span>
            <span className="picture-tile__label"><span>{tab.label}</span></span>
          </button>
        );
      })}
    </div>
  );
}
