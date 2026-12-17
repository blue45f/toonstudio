import { useState } from "react";

import {
  PRINT_EPUB_PRESETS,
  buildPrintEpubChecks,
  type PrintEpubPresetId,
} from "./print-epub-spec-plan";

/** 인쇄·EPUB·동인지 규격 준비 상태. 미확인 규격은 확인 필요로 적는다. */
export function StudioPrintEpubSpecSection() {
  const [presetId, setPresetId] = useState<PrintEpubPresetId>("print-book");
  const preset = PRINT_EPUB_PRESETS.find((entry) => entry.id === presetId);
  const checks = buildPrintEpubChecks({ presetId });
  return (
    <section aria-label="인쇄 EPUB 동인지 규격" className="mt-3 rounded-xl border border-line bg-card/40 p-3">
      <h3 className="text-sm font-bold text-fg">인쇄·EPUB·동인지 규격</h3>
      <div role="group" aria-label="규격 프리셋" className="mt-2 flex flex-wrap gap-1.5">
        {PRINT_EPUB_PRESETS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={presetId === entry.id}
            onClick={() => setPresetId(entry.id)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              presetId === entry.id
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2"
            }`}
          >
            {entry.labelKo}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-fg-3 break-keep">
        {preset?.noteKo} 판형·입고 규격 확인 필요예요.
      </p>
      <ul className="mt-2 space-y-1 text-xs text-fg-2">
        {checks.map((check) => (
          <li key={check.id}>
            {check.status === "pass" ? "✓" : check.status === "warn" ? "!" : "○"}{" "}
            {check.labelKo} · {check.noteKo}
          </li>
        ))}
      </ul>
    </section>
  );
}
