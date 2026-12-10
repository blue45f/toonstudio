import { PrintSheet } from "@/shared/components/manuscript/core/PrintSheet";
import { PrintStamp } from "@/shared/components/manuscript/core/PrintStamp";
import { SFX_MEANINGS } from "@/shared/components/manuscript/core/sfx-glyph-paths";
import { SfxGlyph } from "@/shared/components/manuscript/core/SfxGlyph";
import { SpeechBalloon } from "@/shared/components/manuscript/core/SpeechBalloon";
import { StatusMark } from "@/shared/components/manuscript/core/StatusMark";
import { STATUS_MARK_NAMES } from "@/shared/components/manuscript/core/print-words";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";

import { BALLOON_SAMPLES, PART_TITLES, SFX_SAMPLES, STAMP_SAMPLES, STATUS_SAMPLES } from "./specimen-data";

/** 말풍선 다섯 · 효과음 여덟(뜻 낱말) · 도장 여덟 · 상태 일곱. */
export function SpecimenParts() {
  const { text, korean } = usePrintCopy();
  return (
    <div className="ps-grid">
      <PrintSheet variant="plate" plate="teal" as="div" className="ps-card">
        <h3 className="ps-card__title">{text(PART_TITLES.balloons)}</h3>
        <ul className="ps-balloons">
          {BALLOON_SAMPLES.map((sample) => (
            <li key={sample.kind}>
              <SpeechBalloon kind={sample.kind} tail={sample.tail ? { to: sample.tail } : undefined} beat="none">
                {text(sample.text)}
              </SpeechBalloon>
            </li>
          ))}
        </ul>
      </PrintSheet>

      <PrintSheet variant="plate" plate="vermilion" as="div" className="ps-card">
        <h3 className="ps-card__title">{text(PART_TITLES.sfx)}</h3>
        <ul className="ps-sfx">
          {SFX_SAMPLES.map(({ glyph, plate }) => {
            const meaning = SFX_MEANINGS[glyph];
            return (
              <li key={glyph}>
                <SfxGlyph glyph={glyph} plate={plate} size={glyph === "404" ? 44 : 52} beat="none" />
                {korean && meaning ? <span className="ps-sfx__meaning">{text(meaning)}</span> : null}
              </li>
            );
          })}
        </ul>
      </PrintSheet>

      <PrintSheet variant="plate" plate="green" as="div" className="ps-card ps-card--wide">
        <h3 className="ps-card__title">{text(PART_TITLES.stamps)}</h3>
        <ul className="ps-stamps">
          {STAMP_SAMPLES.map((kind) => <li key={kind}><PrintStamp kind={kind} tone="plate" /></li>)}
        </ul>
        <ul className="ps-marks">
          {STATUS_SAMPLES.map((kind) => <li key={kind}><StatusMark kind={kind} size={24} label={STATUS_MARK_NAMES[kind]} /></li>)}
        </ul>
      </PrintSheet>
    </div>
  );
}
