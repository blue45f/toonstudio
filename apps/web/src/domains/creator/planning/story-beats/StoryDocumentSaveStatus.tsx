import "./story-beats-i18n";
import { InlineError } from "@/shared/components/feedback/inline-error";
import { SaveStatusPill, type SaveStatusKind } from "@/shared/components/feedback/status-pill";
import { useT } from "@/shared/lib/i18n";
import type { PlotrDocumentState } from "./story-beat-types";
import type { StorySaveState } from "./use-story-document";
import { storyDocumentDamagedRaw } from "./story-beat-device-store";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

const BTN = "min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent";
const KIND: Readonly<Record<StorySaveState, SaveStatusKind>> = {
  loading: "saving",
  saved: "saved",
  saving: "saving",
  unsaved: "error",
  "load-error": "error",
};
export function StoryDocumentSaveStatus({ document, state, error, retry, reload, restore, busy }: {
  document: PlotrDocumentState; state: StorySaveState; error: string | null; retry: () => void; reload: () => void; restore: () => void; busy: boolean;
}) {
  const t = useT();
  const labels: Record<StorySaveState, string> = { loading: t("story.save.loading", "콘티 불러오는 중"), saved: t("story.save.saved", "기기에 저장됨"), saving: t("story.save.saving", "저장 중"), unsaved: t("story.save.unsaved", "저장 재시도 필요"), "load-error": t("story.save.loadError", "불러오기 재시도 필요") };
  return <section className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-xs" aria-label={t("story.save.label", "콘티 저장과 복구")}>
    <SaveStatusPill kind={KIND[state]} label={labels[state]} announce testId="story-save-state" stateValue={state} />
    {error ? <InlineError message={error} className="w-full" /> : null}
    {state === "unsaved" ? <button type="button" className={BTN} onClick={retry}>{t("story.save.retry", "저장 재시도")}</button> : null}
    {state === "load-error" ? <button type="button" className={BTN} onClick={reload}>{t("story.save.reload", "다시 불러오기")}</button> : null}
    <button type="button" className={BTN} onClick={() => triggerStoryTextDownload("storyboard-backup.json", storyDocumentDamagedRaw(document.projectId) ?? JSON.stringify(document, null, 2))}>{t("story.save.backup", "JSON 백업")}</button>
    <button type="button" className={BTN} disabled={busy || state === "loading" || state === "load-error"} onClick={restore}>{t("story.save.restore", "이전 콘티 복원")}</button>
  </section>;
}
