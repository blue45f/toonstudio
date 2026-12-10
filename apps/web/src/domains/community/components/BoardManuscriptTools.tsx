import { useEffect, useRef, useState } from "react";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { CREATION_SHARE_TEXT_LIMIT } from "../creation-share-draft";
import { FAN_CAFE_POST_TEXT_MAX_LENGTH } from "./fan-cafe-constants";

const bi = (ko: string, en: string) => translateBilingualValueForActiveLocale("creationShare", ko, en);
const button = "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
const koIntro = "작품 소개\n주제: \n장르: \n줄거리: \n창작 동기: \nAI 활용 과정: \n\n작품 본문\n";
const enIntro = "About the work\nTheme: \nGenre: \nSynopsis: \nMotivation: \nUse of AI: \n\nManuscript\n";

export function BoardManuscriptTools({ text, onChange }: {
  readonly text: string;
  readonly onChange: (next: string) => void;
}) {
  useBilingualI18nRevision();
  const intro = bi(koIntro, enIntro);
  const existing = [koIntro, enIntro].find((prefix) => text.startsWith(prefix));
  const canInsert = !/^(?:작품 소개|About the work)\r?\n/u.test(text) && intro.length + text.length <= CREATION_SHARE_TEXT_LIMIT;
  const [failed, setFailed] = useState(false);
  const downloads = useRef(new Map<string, number>());
  useEffect(() => {
    const active = downloads.current;
    return () => {
      for (const [url, timer] of active) { window.clearTimeout(timer); URL.revokeObjectURL(url); }
      active.clear();
    };
  }, []);
  function saveText() {
    setFailed(false);
    try {
      const file = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(file);
      downloads.current.set(url, window.setTimeout(() => {
        URL.revokeObjectURL(url);
        downloads.current.delete(url);
      }, 30_000));
      const link = document.createElement("a");
      link.href = url; link.download = "manuscript.txt"; link.click();
    } catch { setFailed(true); }
  }
  return <div className="space-y-2 [word-break:keep-all]">
    <div className="flex flex-wrap gap-2">
      {existing ? <button type="button" className={button} onClick={() => onChange(text.slice(existing.length))}>
        {bi("빈 소개 양식 빼기", "Remove blank introduction")}
      </button> : canInsert && <button type="button" className={button} onClick={() => onChange(intro + text)}>
        {bi("작품 소개 양식 추가", "Add work introduction")}
      </button>}
      {text.length > 0 && <button type="button" className={button} onClick={saveText}>
        {bi("본문 TXT 저장", "Save text as TXT")}
      </button>}
    </div>
    {text.length > FAN_CAFE_POST_TEXT_MAX_LENGTH && <p className="text-sm leading-6 text-fg-2">
      {bi("긴 본문은 먼저 TXT로 저장하세요. 소개만 남겨 가져온 뒤, 첨부가 가능한 그룹에서 저장한 파일을 선택할 수 있어요.",
        "Save the full text first. Import a shorter introduction, then select the saved file in groups that allow attachments.")}
    </p>}
    {failed && <p role="alert" className="text-sm text-fg">{bi("저장을 시작하지 못했어요. 본문을 직접 복사해 주세요.", "Download failed to start. Please copy the text manually.")}</p>}
  </div>;
}
