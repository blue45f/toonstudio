import { useId, useState } from "react";

import { SCRIPT_NOTATION_EXAMPLES } from "../ai/assist/script-cut-notation";
import { StudioGameDialogueExport } from "../ai/StudioGameDialogueExport";

import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 작업실 밖에서 쓴 대본도 붙여 넣어 게임 대사 파일로 바꿀 수 있는 칸. */
export function GameDialogueTabPanel({ projectTitle }: { readonly projectTitle?: string }) {
  const bt = useBilingual("GrowthToolsHub");
  const lang = useI18n((state) => state.lang);
  const id = useId();
  const [script, setScript] = useState("");
  const examples = SCRIPT_NOTATION_EXAMPLES[lang === "ko" ? "ko" : "en"];

  return (
    <section className="img-hub-card" aria-labelledby={`${id}-title`} data-testid="game-dialogue-panel">
      <h3 id={`${id}-title`} className="img-hub-section-title">
        {bt("웹툰 대본을 게임 대사 파일로 바꾸기", "Turn a webtoon script into a game dialogue file")}
      </h3>
      <label htmlFor={`${id}-script`} className="text-xs font-bold text-fg-2">{bt("대본", "Script")}</label>
      <textarea
        id={`${id}-script`}
        rows={6}
        className="img-hub-input"
        value={script}
        onChange={(event) => setScript(event.target.value)}
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className="img-hub-muted">
        {formatI18nTemplate(
          bt(
            "한 줄에 한 컷씩 적거나 붙여 넣어 주세요. {examples}처럼 적으면 대사와 속마음, 해설, 효과음을 나눠 읽어요. 적은 대본은 이 화면에서만 쓰고 저장하지 않아요.",
            "Write or paste one cut per line. Lines like {examples} keep dialogue, inner voice, narration and sound effects apart. The script is used on this screen only and is not saved.",
          ),
          { examples: Object.values(examples).map((line) => `‘${line}’`).join(", ") },
        )}
      </p>
      {script.trim() ? <StudioGameDialogueExport script={script} title={projectTitle} /> : null}
    </section>
  );
}
