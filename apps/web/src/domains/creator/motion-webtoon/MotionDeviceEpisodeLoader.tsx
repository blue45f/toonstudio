import { useEffect, useState, type JSX } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { MotionEpisode } from "./motion-webtoon-model";
import { motionEpisodeDeviceRepository } from "./motion-webtoon-device-storage";

export function MotionDeviceEpisodeLoader({ episodeId, children, onOpenLocal }: {
  readonly episodeId: string;
  readonly children: (episode: MotionEpisode) => JSX.Element;
  readonly onOpenLocal: () => void;
}): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ id: string; episode: MotionEpisode | null; error: boolean }>({ id: episodeId, episode: null, error: false });
  useEffect(() => {
    let active = true;
    setState({ id: episodeId, episode: null, error: false });
    void motionEpisodeDeviceRepository.load(episodeId).then((episode) => {
      if (active) setState({ id: episodeId, episode, error: !episode });
    }, () => { if (active) setState({ id: episodeId, episode: null, error: true }); });
    return () => { active = false; };
  }, [episodeId, attempt]);
  if (state.id === episodeId && state.episode) return children(state.episode);
  const error = state.id === episodeId && state.error;
  return <section className="mx-auto max-w-3xl space-y-4 p-4 text-fg [word-break:keep-all]">
    <h1 className="text-2xl font-semibold">{t("모션 웹툰", "Motion webtoon")}</h1>
    <p role={error ? "alert" : "status"}>{error
      ? t("이 기기의 회차를 불러오지 못했어요. 저장소 권한과 여유 공간을 확인한 뒤 다시 시도해 주세요.", "Could not open this device episode. Check storage permission and available space, then retry.")
      : t("저장한 회차와 컷 이미지를 불러오고 있어요.", "Loading the saved episode and cut images.")}</p>
    {error && <div className="flex flex-wrap gap-2">
      <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-4 text-fg" onClick={() => setAttempt((value) => value + 1)}>{t("다시 불러오기", "Retry loading")}</button>
      <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-4 text-fg" onClick={onOpenLocal}>{t("기존 브라우저 회차 열기", "Open legacy browser episode")}</button>
    </div>}
  </section>;
}
