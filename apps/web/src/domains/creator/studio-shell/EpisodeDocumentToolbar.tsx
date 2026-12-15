import { useEffect, useId, useRef } from "react";
import type { TooningEpisodePlan, TooningLocale } from "./quick-episode-allinone-engine";
import { EPISODE_BACKUP_MAX_BYTES, downloadEpisodeText, parseEpisodeDocument, serializeEpisodeDocument } from "./episode-authoring-document";

interface Props {
  readonly plan: TooningEpisodePlan;
  readonly locale: TooningLocale;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onRestore: (plan: TooningEpisodePlan) => void;
  readonly onStatus: (message: string) => void;
  readonly exportText?: string;
  readonly exportFormat?: "none" | "text" | "json";
}

export function EpisodeDocumentToolbar(props: Props) {
  const ko = props.locale === "ko", inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const importEpoch = useRef(0);
  useEffect(() => () => { importEpoch.current += 1; }, []);
  const save = (content: string | (() => string), filename: string, mime?: string) => {
    try {
      downloadEpisodeText(typeof content === "function" ? content() : content, filename, mime);
      props.onStatus(ko ? "파일 다운로드를 시작했어요." : "File download started.");
    } catch {
      props.onStatus(ko ? "파일을 저장하지 못했어요. 브라우저 다운로드 권한을 확인해 주세요." : "Could not save the file. Check download permissions.");
    }
  };
  return (
    <div className="tp-chip-wrap mb-3" role="group" aria-label={ko ? "에피소드 문서 관리" : "Episode document controls"}>
      <button type="button" className="tp-mini-action min-h-11" disabled={!props.canUndo} onClick={props.onUndo}>{ko ? "실행 취소" : "Undo"}</button>
      <button type="button" className="tp-mini-action min-h-11" disabled={!props.canRedo} onClick={props.onRedo}>{ko ? "다시 실행" : "Redo"}</button>
      <button type="button" className="tp-mini-action min-h-11" onClick={() => save(() => serializeEpisodeDocument(props.plan), "episode-plan.json")}>{ko ? "계획 백업" : "Back up plan"}</button>
      <button type="button" className="tp-mini-action min-h-11" onClick={() => inputRef.current?.click()} aria-controls={inputId}>{ko ? "계획 불러오기" : "Restore plan"}</button>
      <input id={inputId} ref={inputRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1}
        aria-label={ko ? "에피소드 계획 JSON 파일" : "Episode plan JSON file"}
        onChange={(event) => {
          const request = ++importEpoch.current;
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          if (file.size > EPISODE_BACKUP_MAX_BYTES) { props.onStatus(ko ? "1MB 이하의 계획 파일을 선택해 주세요." : "Choose a plan file under 1MB."); return; }
          void file.text().then((source) => {
            if (request !== importEpoch.current) return;
            props.onRestore(parseEpisodeDocument(source));
            props.onStatus(ko ? "계획을 불러왔어요. 실행 취소로 이전 계획을 복구할 수 있어요." : "Plan restored. Undo returns to the previous plan.");
          }).catch(() => { if (request === importEpoch.current) props.onStatus(ko ? "계획 파일을 읽지 못했어요. 현재 작업은 유지됩니다." : "Could not read the plan. Your current work is unchanged."); });
        }} />
      {props.exportText && <button type="button" className="tp-mini-action min-h-11" onClick={() => save(props.exportText ?? "", props.exportFormat === "json" ? "episode-handoff.json" : "episode-handoff.txt", props.exportFormat === "json" ? "application/json" : "text/plain")}>{ko ? "분업표 다운로드" : "Download handoff"}</button>}
    </div>
  );
}
