import { BookOpen, Clapperboard, ImagePlus, Play, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { MOTION_CUT_IMAGE_TYPES, readMotionCutImages } from "./motion-cut-images";
import { MOTION_WEBTOON_UI_LABELS as L } from "./motion-webtoon-labels";
import type { MotionEpisode } from "./motion-webtoon-model";
import { SAMPLE_CUT_PICTURES } from "./motion-webtoon-sample-art";

interface MotionEpisodeHeaderProps {
  readonly episode: MotionEpisode;
  readonly more?: readonly MoreItem[];
  readonly onImages: (urls: readonly string[]) => void;
  readonly onAddBlank: () => void;
  readonly onDirect: () => void;
  readonly onSamples: () => void;
  readonly onBook: () => void;
}

export function MotionEpisodeHeader({ episode, more, onImages, onAddBlank, onDirect, onSamples, onBook }: MotionEpisodeHeaderProps) {
  const t = useBilingual("motion-webtoon");
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hasCuts = episode.cuts.length > 0;
  const choose = () => input.current?.click();

  // 파일을 읽는 사이 원고가 바뀌면 늦게 끝난 이전 작업이 새 내용을 덮지 않게 한다.
  useLayoutEffect(() => {
    setBusy(false);
    setError("");
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [episode]);

  async function addImages(files: readonly File[]) {
    if (!files.length || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    setBusy(true);
    try {
      const result = await readMotionCutImages(episode, files, controller.signal);
      if (controller.signal.aborted) return;
      if (result.ok) {
        onImages(result.urls);
        return;
      }
      const messages = {
        count: t("한 회차에는 최대 500컷까지 넣을 수 있어요.", "An episode can have up to 500 cuts."),
        file: t("PNG, JPG, WebP 그림을 한 장에 12MB 이하로 골라 주세요.", "Choose PNG, JPG or WebP images up to 12 MB each."),
        total: t("한 회차의 그림은 모두 합쳐 128MB까지 넣을 수 있어요.", "An episode can hold up to 128 MB of images."),
        invalid: t("열 수 없는 그림이 있어요. 원고는 그대로예요. 파일을 확인해 주세요.", "An image could not be opened. Check the files and try again. Your work is unchanged."),
      };
      setError(messages[result.reason]);
    } catch (cause) {
      if (!controller.signal.aborted) throw cause;
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  const addLabel = t("그림 불러오기", "Add images");
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={MOTION_CUT_IMAGE_TYPES.join(",")}
        aria-label={addLabel}
        disabled={busy}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void addImages(files);
        }}
      />
      <SceneHead
        scene="zoetrope"
        size={hasCuts ? "compact" : "strip"}
        title={t(L.heroTitle.titleKo, L.heroTitle.titleEn)}
        action={hasCuts
          ? { label: t(L.heroCta.titleKo, L.heroCta.titleEn), icon: Clapperboard, onSelect: onDirect, disabled: busy }
          : { label: addLabel, icon: ImagePlus, onSelect: choose, disabled: busy }}
        moreLabel={t("더보기", "More")}
        more={[
          ...(hasCuts ? [
            { id: "motion-book", label: t("모션북 열기", "Motion book"), icon: BookOpen, onSelect: onBook, opensPanel: true },
            { id: "samples", label: t(L.heroSecondary.titleKo, L.heroSecondary.titleEn), icon: Play, onSelect: onSamples, disabled: busy },
          ] : []),
          ...(more ?? []),
        ]}
      >
        {hasCuts && (
          <button type="button" className="mw-btn mw-btn-touch min-h-11" disabled={busy} onClick={choose}>
            <ImagePlus size={16} aria-hidden="true" />{addLabel}
          </button>
        )}
      </SceneHead>
      {error && <p className="my-3 text-sm text-bad [word-break:keep-all]" role="alert">{error}</p>}
      {busy && <p className="my-3 text-sm text-fg-2" role="status">{t("그림을 확인하고 있어요.", "Checking images…")}</p>}
      {!hasCuts && (
        <section className="mb-3 grid min-w-0 gap-3 [word-break:keep-all]" aria-label={t("첫 컷 만들기", "Start an episode")}>
          <p className="m-0 text-sm leading-relaxed text-fg-2">
            {t("여러 장을 고르면 한 장씩 순서대로 컷이 돼요.", "Choose several images to make one cut per image, in order.")}
            <span className="ml-2 text-xs text-fg-3">{t("PNG · JPG · WebP, 한 장당 12MB", "PNG, JPG or WebP, 12 MB each")}</span>
          </p>
          <button
            className="grid w-full min-w-0 gap-2 rounded-lg border border-line bg-panel p-2 text-left text-fg transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            type="button"
            disabled={busy}
            onClick={onDirect}
          >
            <span className="grid grid-cols-3 gap-1 overflow-hidden rounded">
              {SAMPLE_CUT_PICTURES.map((src) => (
                <img key={src} src={src} alt="" decoding="async" className="h-[clamp(6.25rem,22vw,13rem)] w-full object-cover object-[center_35%] last:object-[center_52%]" />
              ))}
            </span>
            <span className="flex min-h-11 items-center justify-between gap-2 px-2 text-base font-semibold">
              {t("샘플 3컷 자동 연출", "Auto-direct 3 sample cuts")}
              <Clapperboard size={20} className="shrink-0 text-accent" aria-hidden="true" />
            </span>
          </button>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <button type="button" className="mw-btn mw-btn-touch min-h-11" disabled={busy} onClick={onAddBlank}>
              <Plus size={16} aria-hidden="true" />{t("빈 컷 추가", "Add blank cut")}
            </button>
            <button type="button" className="mw-btn mw-btn-touch min-h-11" onClick={onBook}>
              <BookOpen size={16} aria-hidden="true" />{t("모션북 열기", "Motion book")}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
