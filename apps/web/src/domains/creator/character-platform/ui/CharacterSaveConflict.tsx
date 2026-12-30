import { Download, RefreshCw } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { CharacterAuthoringAuthorityHookResult } from "./use-character-authoring-authority";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

const BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 font-semibold hover:bg-raised disabled:opacity-50 " + STUDIO_FOCUS_RING;

export function CharacterSaveConflict({ authoring, download }: {
  readonly authoring: CharacterAuthoringAuthorityHookResult;
  readonly download: (serialized: string) => boolean;
}) {
  const bt = useBilingual("CharacterPlatformWorkbench");
  const { document, previewDocument } = authoring.snapshot;
  const [replacing, setReplacing] = useState<typeof document | null>(null);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [triedLatest, setTriedLatest] = useState(false);
  const locked = Boolean(previewDocument) || authoring.persistenceStatus === "loading";
  return (
    <section className="mb-3 space-y-2 rounded-xl border border-warn/50 bg-panel p-3 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <p role="alert" className="font-semibold">{bt("다른 컷에서 캐릭터 원본이 바뀌었어요.", "The character was changed in another cut.")}</p>
      <p>{bt("원본 저장을 멈췄어요. 지금 편집을 남기려면 최신 원본을 열기 전에 파일을 받아 두세요.",
        "Saving is paused. Download your edits before opening the latest version if you want to keep them.")}</p>
      {previewDocument && <p>{bt("미리보기를 먼저 적용하거나 취소해 주세요.", "Apply or cancel the preview first.")}</p>}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={BUTTON} disabled={locked} onClick={() => {
          setDownloadFailed(!download(authoring.exportJson()));
        }}><Download size={14} aria-hidden />{bt("내 편집 파일 받기", "Download my edits")}</button>
        {replacing !== document && (
          <button type="button" className={BUTTON} disabled={locked} onClick={() => setReplacing(document)}>
            <RefreshCw size={14} aria-hidden />{bt("최신 원본 열기", "Open latest")}
          </button>
        )}
      </div>
      {downloadFailed && <p role="alert">{bt("파일을 받지 못했어요. 이 창을 열어 둔 채 브라우저의 다운로드 설정을 확인해 주세요.", "Download failed. Keep this window open and check your browser’s download settings.")}</p>}
      {replacing === document && (
        <div className="space-y-1.5">
          <p>{bt("지금 편집과 실행 취소 기록이 최신 원본으로 교체돼요. 열까요?",
            "This will replace your current edits and undo history with the latest saved character. Continue?")}</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={BUTTON} disabled={locked} onClick={() => setReplacing(null)}>{bt("계속 편집", "Keep editing")}</button>
            <button type="button" className={BUTTON + " border-accent text-accent"} disabled={locked} onClick={() => {
              setReplacing(null);
              setTriedLatest(true);
              void authoring.openLatest?.(document);
            }}>{bt("최신 원본으로 교체", "Replace with latest")}</button>
          </div>
        </div>
      )}
      {authoring.persistenceStatus === "loading" && <p role="status">{bt("원본을 읽고 있어요.", "Reading the latest version…")}</p>}
      {triedLatest && !locked && authoring.persistenceError && <p role="status" className="text-fg-2">{authoring.persistenceError}</p>}
    </section>
  );
}
