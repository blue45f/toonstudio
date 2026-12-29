import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { isMotionEpisodeImageUrl } from "./motion-episode-validation";
import { MOTION_WEBTOON_UI_LABELS as L } from "./motion-webtoon-labels";

interface MotionCutImageFieldProps {
  readonly url: string;
  readonly onChange: (url: string) => void;
}

/** 기기 그림의 긴 데이터 주소는 숨기고 새 주소를 확정할 때까지 원본을 보존한다. */
export function MotionCutImageField({ url, onChange }: MotionCutImageFieldProps) {
  const t = useBilingual("motion-webtoon");
  const [draft, setDraft] = useState("");
  const local = url.startsWith("data:image/");
  const canReplace = draft.startsWith("https://") && isMotionEpisodeImageUrl(draft);
  const field = (
    <label className="mw-field">
      <span>{t(L.imageUrlLabel.titleKo, L.imageUrlLabel.titleEn)}</span>
      <input
        type="url"
        className="min-h-11"
        value={local ? draft : url}
        onChange={(event) => (local ? setDraft : onChange)(event.target.value)}
        placeholder="https://…"
      />
    </label>
  );
  if (!local) return field;
  return (
    <details className="text-sm [word-break:keep-all]">
      <summary className="min-h-11 cursor-pointer py-3 text-fg-2">
        {t("기기에서 불러온 그림 · 주소로 교체", "Local image · Replace with a URL")}
      </summary>
      {field}
      {draft && !canReplace && <p role="status">{t("https://로 시작하는 그림 주소를 입력하세요.", "Enter an image URL starting with https://.")}</p>}
      <button type="button" className="mw-btn mw-btn-touch min-h-11" disabled={!canReplace} onClick={() => onChange(draft)}>
        {t("그림 교체", "Replace image")}
      </button>
    </details>
  );
}
