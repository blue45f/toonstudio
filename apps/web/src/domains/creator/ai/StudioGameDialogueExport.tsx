import { useId, useMemo, useState, type ReactElement } from "react";

import { readGameDialogue, toDialogueCsv, toRenpyScript } from "./assist/script-game-dialogue";
import { SCRIPT_NOTATION_EXAMPLES } from "./assist/script-cut-notation";
import { useCopyFeedback } from "./assist/use-copy-feedback";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { downloadCsvFile } from "@/shared/lib/csv";
import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** Ren'Py가 새 프로젝트에 만드는 파일 이름과 같다. 그대로 바꿔 넣으면 된다. */
const FILES = {
  renpy: { name: "script.rpy", mimeType: "text/plain;charset=utf-8" },
  csv: { name: "dialogue.csv", mimeType: "text/csv;charset=utf-8" },
} as const;

/** 콘티 대본을 Ren'Py 스크립트나 대사 표로 바꿔 저장한다. 콘티 탭과 성장 화면이 함께 쓴다. */
export function StudioGameDialogueExport({ script, title = "" }: { readonly script: string; readonly title?: string }): ReactElement {
  const bt = useBilingual("StudioGameDialogueExport");
  const lang = useI18n((state) => state.lang);
  const id = useId();
  const [format, setFormat] = useState<keyof typeof FILES>("renpy");
  const [sceneAsText, setSceneAsText] = useState(false);
  const { canCopy, copy, copied, failed } = useCopyFeedback<"file">();

  const lines = useMemo(() => readGameDialogue(script), [script]);
  const count = (...kinds: readonly string[]) => lines.filter(({ kind }) => kinds.includes(kind)).length;
  const dialogue = count("dialogue", "thought");
  const narration = count("narration");
  const silent = format === "renpy" && dialogue + narration + (sceneAsText ? count("scene") : 0) === 0;
  const text = format === "csv"
    ? toDialogueCsv(lines)
    : toRenpyScript(lines, {
      title,
      sceneAsText,
      labels: {
        intro: bt("그림과 소리는 직접 넣어 주세요.", "Add pictures and sound yourself."),
        cut: bt("컷", "Cut"),
        direction: bt("연출", "Direction"),
        scene: bt("장면", "Scene"),
        sound: bt("효과음", "Sound effect"),
      },
    });
  const { name, mimeType } = FILES[format];

  return (
    <div className="flex min-w-0 flex-col gap-3 text-xs text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]">
      <fieldset className="flex min-w-0 flex-wrap gap-x-4">
        <legend className="font-semibold text-fg">{bt("파일 형식", "File format")}</legend>
        {([
          ["renpy", bt("비주얼노벨 (Ren'Py)", "Visual novel (Ren'Py)")],
          ["csv", bt("대사 표 (CSV)", "Dialogue table (CSV)")],
        ] as const).map(([value, label]) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-fg">
            <input type="radio" name={`${id}-format`} value={value} checked={format === value} onChange={() => setFormat(value)} className="size-4 accent-accent" />
            {label}
          </label>
        ))}
      </fieldset>

      <p>
        {format === "renpy"
          ? bt(
            "새 Ren'Py 프로젝트의 game 폴더에 있는 script.rpy와 바꾸면 대사가 차례로 나와요. 만들던 게임이 있다면 필요한 줄만 옮겨 주세요. 그림과 배경, 소리는 만들지 않고, 넣을 자리를 알 수 있게 연출과 효과음을 메모로 남겨요.",
            "Replace script.rpy in the game folder of a new Ren'Py project and the lines play in order. If you already have a game, copy only the lines you need. Pictures, backgrounds and sound are not made; directions and sound effects stay as notes so you know where to add them.",
          )
          : bt(
            "한 줄에 번호, 컷, 종류, 말하는 사람, 글을 적은 표예요. 엑셀이나 구글 시트에서 열 수 있어요. 게임 엔진에서는 표를 읽는 코드와 함께 써요.",
            "Each row has a number, cut, type, speaker and text. Open it in Excel or Google Sheets. In a game engine, use it with code that reads the table.",
          )}
      </p>

      {format === "renpy" ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-fg">
          <input type="checkbox" checked={sceneAsText} onChange={(event) => setSceneAsText(event.target.checked)} className="size-4 shrink-0 accent-accent" />
          {bt("장면 설명도 화면에 나오는 글로 넣기", "Show scene descriptions as on-screen text too")}
        </label>
      ) : null}

      {silent ? (
        <p role="status" className="font-semibold text-warn">
          {formatI18nTemplate(
            bt(
              "대사나 해설이 없어요. 이대로면 게임에 나오는 글이 없어요. 대본에 ‘{example}’처럼 적거나 장면 설명을 넣어 주세요.",
              "There is no dialogue or narration, so the game would show no text. Write lines like ‘{example}’ in the script, or include the scene descriptions.",
            ),
            { example: SCRIPT_NOTATION_EXAMPLES[lang === "ko" ? "ko" : "en"].dialogue },
          )}
        </p>
      ) : (
        <p className="tabular-nums">
          {formatI18nTemplate(
            bt("컷 {cuts}개, 대사 {dialogue}줄, 해설 {narration}줄, 인물 {people}명", "Cuts: {cuts}, dialogue lines: {dialogue}, narration lines: {narration}, characters: {people}"),
            {
              cuts: Math.max(0, ...lines.map(({ cut }) => cut ?? 0)),
              dialogue,
              narration,
              people: new Set(lines.flatMap(({ speaker }) => (speaker ? [speaker] : []))).size,
            },
          )}
        </p>
      )}

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 키보드로도 긴 미리보기를 스크롤할 수 있어야 한다. */}
      <pre data-testid="game-dialogue-preview" tabIndex={0} role="region" aria-label={formatI18nTemplate(bt("{file} 미리보기", "Preview of {file}"), { file: name })} className="max-h-64 overflow-auto rounded-lg border border-line bg-panel p-3 font-mono text-xs text-fg [overflow-wrap:normal]">{text}</pre>

      <div className="flex flex-wrap items-center gap-2">
        {/* 이름은 CSV지만 어떤 글 파일이든 저장한다. */}
        <button type="button" className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 text-xs" })} onClick={() => downloadCsvFile(name, text, { mimeType, revokeDelayMs: 1_000 })}>
          {formatI18nTemplate(bt("{file} 저장", "Save {file}"), { file: name })}
        </button>
        {canCopy ? (
          <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 text-xs" })} onClick={() => copy("file", text)}>
            {copied ? bt("복사했어요", "Copied") : bt("복사", "Copy")}
          </button>
        ) : null}
        {failed ? <p role="alert" className="text-bad">{bt("복사하지 못했어요. 미리보기에서 직접 골라 복사해 주세요.", "Could not copy. Select the text in the preview and copy it yourself.")}</p> : null}
      </div>
    </div>
  );
}
