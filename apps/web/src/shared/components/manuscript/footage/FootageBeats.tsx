import type { CSSProperties } from "react";

import { usePrintCopy } from "../core/use-print-copy";

import type { FootageBeat } from "./footage-types";

export interface FootageBeatsProps {
  readonly beats: readonly FootageBeat[];
  readonly durationSec: number;
  /** 0~1. 망점 띠가 여기까지 찬다. */
  readonly progress: number;
  readonly lang?: "ko" | "en";
}

/**
 * 박자 띠 — 먹 선 위에 박자 눈금과 이름표, 재생한 만큼 망점이 찬다.
 * 보이는 띠는 장식(aria-hidden)이고, 읽는 사람에게는 `FootageLoop` 의 figcaption 속 `<ol>` 이 같은 내용을 준다.
 */
export function FootageBeats({ beats, durationSec, progress, lang }: FootageBeatsProps) {
  const copy = usePrintCopy();
  const text = (value: FootageBeat["label"]) => (lang ? value[lang] : copy.text(value));
  const total = durationSec > 0 ? durationSec : 1;
  const reached = progress * total;
  return (
    <div className="footage-beats" aria-hidden="true" style={{ "--footage-progress": progress } as CSSProperties}>
      <span className="footage-beats__rule"><span className="footage-beats__fill" /></span>
      <span className="footage-beats__marks">
        {beats.map((beat) => (
          <span key={beat.at} className="footage-beats__mark"
            data-passed={reached + 0.05 >= beat.at ? "" : undefined}
            style={{ "--footage-at": Math.min(1, Math.max(0, beat.at / total)) } as CSSProperties}>
            <i />{text(beat.label)}
          </span>
        ))}
      </span>
    </div>
  );
}
