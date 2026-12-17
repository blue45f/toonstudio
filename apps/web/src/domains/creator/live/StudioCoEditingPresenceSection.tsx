import { useState } from "react";

import { CO_EDITING_RESOLUTION_OPTIONS } from "./co-editing-presence-plan";

/**
 * 동시 편집 충돌 해결 방식 안내. 원고 충돌은 자동으로 덮어쓰지 않고
 * 양쪽 버전을 남긴 뒤 사람이 고른다.
 */
export function StudioCoEditingPresenceSection() {
  const [choice, setChoice] = useState<string>("keep-both");
  return (
    <section aria-label="동시 편집 충돌 해결" className="border-t border-line p-3">
      <h3 className="text-xs font-bold text-fg">같은 컷을 동시에 고치면</h3>
      <p className="mt-1 text-xs leading-relaxed text-fg-3 break-keep">
        원고는 자동으로 덮어쓰지 않아요. 양쪽을 버전으로 남기고 직접 골라요.
        제목 같은 정보만 마지막 저장을 써요.
      </p>
      <div role="group" aria-label="충돌 해결 방식" className="mt-2 flex flex-wrap gap-1.5">
        {CO_EDITING_RESOLUTION_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={choice === option.id}
            onClick={() => setChoice(option.id)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              choice === option.id
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2"
            }`}
          >
            {option.labelKo}
          </button>
        ))}
      </div>
    </section>
  );
}
