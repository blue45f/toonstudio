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

interface BeatSlot {
  readonly beat: FootageBeat;
  /** 0~1, 띠 위 실제 시각. */
  readonly at: number;
  /** 격자 칸 너비(이웃 박자와의 가운데까지). */
  readonly span: number;
  /** 칸 안에서 눈금까지의 거리(%) — 이름표가 눈금에서 시작한다. */
  readonly lead: number;
  readonly align: "start" | "end";
}

/** 박자마다 이웃 박자와의 가운데를 경계로 칸을 나눈다. 마지막 이름표는 띠 끝에 맞춘다. */
function beatSlots(beats: readonly FootageBeat[], total: number): BeatSlot[] {
  const at = beats.map((beat) => Math.min(1, Math.max(0, beat.at / total)));
  return beats.map((beat, index) => {
    const start = index === 0 ? 0 : (at[index - 1]! + at[index]!) / 2;
    const end = index === beats.length - 1 ? 1 : (at[index]! + at[index + 1]!) / 2;
    const span = Math.max(0, end - start);
    const last = index === beats.length - 1 && beats.length > 1;
    return {
      beat, at: at[index]!, span,
      lead: span > 0 ? ((at[index]! - start) / span) * 100 : 0,
      align: last ? "end" : "start",
    };
  });
}

/**
 * 박자 띠 — 먹 선 위 실제 시각에 눈금, 그 아래 이름표, 재생한 만큼 망점이 찬다.
 * 이름표는 흐름 안의 격자라 겹치지 않고, 글자가 크면 칸 안에서 줄을 바꾸거나(좁으면) 한 줄씩 쌓인다.
 * 보이는 띠는 장식(aria-hidden)이고, 읽는 사람에게는 `FootageLoop` 의 figcaption 속 `<ol>` 이 같은 내용을 준다.
 */
export function FootageBeats({ beats, durationSec, progress, lang }: FootageBeatsProps) {
  const copy = usePrintCopy();
  const text = (value: FootageBeat["label"]) => (lang ? value[lang] : copy.text(value));
  const total = durationSec > 0 ? durationSec : 1;
  const reached = progress * total;
  const slots = beatSlots(beats, total);
  const columns = slots.map((slot) => `minmax(0, ${(slot.span * 100).toFixed(2)}fr)`).join(" ");
  return (
    <div className="footage-beats" aria-hidden="true" style={{ "--footage-progress": progress } as CSSProperties}>
      <span className="footage-beats__rule">
        <span className="footage-beats__fill" />
        {slots.map((slot) => (
          <i key={slot.beat.at} className="footage-beats__tick"
            data-passed={reached + 0.05 >= slot.beat.at ? "" : undefined}
            style={{ "--footage-at": slot.at } as CSSProperties} />
        ))}
      </span>
      <span className="footage-beats__marks" style={{ "--footage-cols": columns || "1fr" } as CSSProperties}>
        {slots.map((slot) => (
          <span key={slot.beat.at} className="footage-beats__mark" data-align={slot.align}
            data-passed={reached + 0.05 >= slot.beat.at ? "" : undefined}
            style={{ "--footage-lead": `${slot.lead.toFixed(2)}%` } as CSSProperties}>
            {text(slot.beat.label)}
          </span>
        ))}
      </span>
    </div>
  );
}
