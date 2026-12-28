import { BrainCircuit } from "lucide-react";
import { useState } from "react";

import { Panel } from "./StudioStoryworldLabShared";
import {
  STORYWORLD_CAPABILITIES,
  STORYWORLD_CAPABILITY_GROUPS,
  storyworldCapabilitiesByGroup,
  storyworldCapabilityCounts,
  type StoryworldCapabilityGroup,
  type StoryworldCapabilityMaturity,
} from "./studio-storyworld-catalog";
import { STORYWORLD_MATURITY_LABELS } from "./studio-storyworld-lab-display";

export function CapabilitiesTab() {
  const [maturity, setMaturity] = useState<StoryworldCapabilityMaturity | "all">("all");
  const counts = storyworldCapabilityCounts();
  const groups = Object.keys(STORYWORLD_CAPABILITY_GROUPS) as StoryworldCapabilityGroup[];
  return (
    <div className="storyworld-tab-stack">
      <div className="storyworld-capability-intro">
        <div>
          <span className="storyworld-eyebrow">창의 기능 지도</span>
          <h2>{STORYWORLD_CAPABILITIES.length}개 차별화 기능을 하나의 세계관 설정으로 묶었어요.</h2>
          <p>버튼을 무작정 늘리지 않고 바로 쓸 수 있는 것, 다른 기능과 연결되는 것, 시험 중인 것을 구분해요.</p>
        </div>
        <dl>
          <div><dt>바로 사용 가능</dt><dd>{counts.engine}</dd></div>
          <div><dt>다른 기능과 연결</dt><dd>{counts.adapter}</dd></div>
          <div><dt>시험 중</dt><dd>{counts.experimental}</dd></div>
        </dl>
      </div>
      <div className="storyworld-segmented" data-own-control-size="" role="group" aria-label="기능 성숙도 필터">
        {(["all", "engine", "adapter", "experimental"] as const).map((value) => (
          <button aria-pressed={maturity === value} className="min-h-11 px-3" key={value} onClick={() => setMaturity(value)} type="button">
            {value === "all" ? "전체" : STORYWORLD_MATURITY_LABELS[value]}
          </button>
        ))}
      </div>
      {groups.map((group) => {
        const capabilities = storyworldCapabilitiesByGroup(group).filter((item) => maturity === "all" || item.maturity === maturity);
        if (capabilities.length === 0) return null;
        const groupMeta = STORYWORLD_CAPABILITY_GROUPS[group];
        return (
          <Panel key={group} title={groupMeta.label} description={groupMeta.purpose}>
            <div className="storyworld-capability-grid">
              {capabilities.map((capability) => (
                <article key={capability.id}>
                  <div className="storyworld-capability-grid__topline">
                    <BrainCircuit aria-hidden size={18} />
                    <span data-maturity={capability.maturity}>{STORYWORLD_MATURITY_LABELS[capability.maturity]}</span>
                  </div>
                  <h3>{capability.name}</h3>
                  <p>{capability.oneLine}</p>
                  <details>
                    <summary>근거와 주의할 점</summary>
                    <strong>주의할 점</strong>
                    <p>{capability.guardrail}</p>
                    <div className="storyworld-chip-list">{capability.evidence.map((item) => <code key={item}>{item}</code>)}</div>
                    {capability.composesWith ? <small>함께 쓰기: {capability.composesWith.join(" · ")}</small> : null}
                  </details>
                </article>
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
