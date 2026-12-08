/**
 * 모션 웹툰 좌측 컷 목록 패널 — 컷 선택, 새 컷 추가, 위/아래 순서 재정렬, 컷 깊은 복제를 담당한다.
 */

import { ArrowDown, ArrowUp, Copy } from "lucide-react";
import type { JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  MotionCameraMoveGlyph,
  MotionTransitionGlyph,
} from "../components/MotionAndBenchmarkVisuals";
import {
  MOTION_SCENE_MOOD_LABELS,
  MOTION_WEBTOON_UI_LABELS,
} from "./motion-webtoon-labels";
import type { MotionCut } from "./motion-webtoon-model";

export interface MotionWebtoonCutListPanelProps {
  readonly cuts: readonly MotionCut[];
  readonly selectedCutId: string | null;
  readonly onSelectCut: (cutId: string) => void;
  readonly onAddCut: () => void;
  readonly onMoveCut: (cutId: string, delta: -1 | 1) => void;
  readonly onDuplicateCut: (cutId: string) => void;
}

const L = MOTION_WEBTOON_UI_LABELS;

export function MotionWebtoonCutListPanel(
  props: MotionWebtoonCutListPanelProps,
): JSX.Element {
  const {
    cuts,
    selectedCutId,
    onSelectCut,
    onAddCut,
    onMoveCut,
    onDuplicateCut,
  } = props;
  const t = useBilingual("motion-webtoon");

  const moodLabel = (mood: string): string => {
    const entry = MOTION_SCENE_MOOD_LABELS[mood];
    return entry ? t(entry.titleKo, entry.titleEn) : mood;
  };

  return (
    <section className="mw-panel [word-break:keep-all]" aria-label={t(L.cutLabel.titleKo, L.cutLabel.titleEn)}>
      <div className="mw-panel-head">
        <h2>
          {t(L.cutLabel.titleKo, L.cutLabel.titleEn)}
          {t(` (${cuts.length})`, ` (${cuts.length})`)}
        </h2>
        <button type="button" className="mw-btn mw-btn-small min-h-11!" onClick={onAddCut}>
          {"+ "}
          {t(L.addCut.titleKo, L.addCut.titleEn)}
        </button>
      </div>

      {cuts.length === 0 ? (
        <p className="mw-empty-hint">{t(L.emptyEpisode.titleKo, L.emptyEpisode.titleEn)}</p>
      ) : (
        <ol className="mw-cutlist">
          {cuts.map((cut, index) => {
            const isSelected = cut.id === selectedCutId;
            return (
              <li key={cut.id} className="flex flex-col gap-1">
                <button
                  type="button"
                  className={`mw-cutlist-item${isSelected ? " mw-cutlist-item-active" : ""}`}
                  onClick={() => onSelectCut(cut.id)}
                  aria-current={isSelected}
                >
                  <span className="mw-cutlist-thumb" aria-hidden="true">
                    {cut.imageUrl ? (
                      <img src={cut.imageUrl} alt="" loading="lazy" />
                    ) : (
                      <span className="mw-cutlist-thumb-fallback">{index + 1}</span>
                    )}
                  </span>
                  <span className="mw-cutlist-meta flex min-w-0 flex-1 flex-col gap-1">
                    <span>
                      {t(`컷 ${index + 1}`, `Cut ${index + 1}`)}
                      {" · "}
                      {moodLabel(cut.bgm.sceneMood)}
                      {cut.bgm.duckingDb !== undefined ? ` (${cut.bgm.duckingDb}dB)` : ""}
                      {cut.sfxCues && cut.sfxCues.length > 0 ? ` · SFX ${cut.sfxCues.length}` : ""}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-fg-3" aria-hidden="true">
                      <MotionCameraMoveGlyph move={cut.direction.cameraMove} />
                      <MotionTransitionGlyph transition={cut.transitionIn} />
                    </span>
                  </span>
                </button>

                <div className="flex flex-wrap items-center justify-end gap-1">
                  <button
                    type="button"
                    data-testid={`mw-cut-move-up-${index}`}
                    disabled={index === 0}
                    onClick={() => onMoveCut(cut.id, -1)}
                    aria-label={t(`컷 ${index + 1} 위로 이동`, `Move cut ${index + 1} up`)}
                    className="mw-btn min-h-11! min-w-11! inline-flex items-center justify-center p-0 text-xs text-fg-2"
                  >
                    <ArrowUp size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid={`mw-cut-move-down-${index}`}
                    disabled={index >= cuts.length - 1}
                    onClick={() => onMoveCut(cut.id, 1)}
                    aria-label={t(`컷 ${index + 1} 아래로 이동`, `Move cut ${index + 1} down`)}
                    className="mw-btn min-h-11! min-w-11! inline-flex items-center justify-center p-0 text-xs text-fg-2"
                  >
                    <ArrowDown size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid={`mw-cut-duplicate-${index}`}
                    onClick={() => onDuplicateCut(cut.id)}
                    aria-label={t(`컷 ${index + 1} 복제`, `Duplicate cut ${index + 1}`)}
                    className="mw-btn min-h-11! inline-flex items-center justify-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
                  >
                    <Copy size={12} aria-hidden="true" />
                    <span>{t("복제", "Copy")}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
