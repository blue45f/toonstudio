import { Volume2 } from "lucide-react";
import type { JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  DUCKING_DB_PRESETS,
  STUDIO_SFX_STINGER_KINDS,
  clampDuckingDb,
  type StudioSfxStingerKind,
} from "./motion-webtoon-ducking-envelope";
import type {
  CutBgmCue,
  DialogueLine,
  MotionCut,
  MotionSfxCue,
} from "./motion-webtoon-model";
import { playMotionSfxCues } from "./motion-webtoon-sfx-player";
import { MotionWebtoonAudioEnvelopeScrubber } from "./MotionWebtoonAudioEnvelopeScrubber";

export interface MotionWebtoonCutAudioControlsProps {
  readonly cut: MotionCut;
  readonly onChangeBgm: (nextBgm: CutBgmCue) => void;
  readonly onChangeSfxCues: (nextCues: readonly MotionSfxCue[]) => void;
  readonly onChangeDialogues?: (nextDialogues: readonly DialogueLine[]) => void;
}

const SFX_KIND_LABELS: Readonly<
  Record<StudioSfxStingerKind | "none", { readonly ko: string; readonly en: string }>
> = {
  none: { ko: "없음", en: "None" },
  impact: { ko: "임팩트 타격 (impact)", en: "Impact hit" },
  dark: { ko: "암전 저음 (dark)", en: "Dark low" },
  soft: { ko: "안개 여운 (soft)", en: "Soft mist" },
  bright: { ko: "시간 전환 (bright)", en: "Bright chime" },
  heartbeat: { ko: "심박 긴장 (heartbeat)", en: "Heartbeat pulse" },
};

function isStudioSfxStingerKind(kind: string): kind is StudioSfxStingerKind {
  return (STUDIO_SFX_STINGER_KINDS as readonly string[]).includes(kind);
}

export function MotionWebtoonCutAudioControls({
  cut,
  onChangeBgm,
  onChangeSfxCues,
  onChangeDialogues,
}: MotionWebtoonCutAudioControlsProps): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const activeDuckDb = clampDuckingDb(cut.bgm.duckingDb);
  const primarySfxKind = cut.sfxCues?.[0]?.kind ?? "none";
  const primaryAtSeconds = cut.sfxCues?.[0]?.atSeconds ?? 0.06;
  const defaultAddKind: StudioSfxStingerKind = isStudioSfxStingerKind(primarySfxKind)
    ? primarySfxKind
    : "impact";

  const handleSelectDucking = (presetDb: number) => {
    if (presetDb === 0) {
      const { duckingDb: _removed, ...restBgm } = cut.bgm;
      onChangeBgm(restBgm);
      return;
    }
    onChangeBgm({ ...cut.bgm, duckingDb: presetDb });
  };

  const handleChangeSfxKind = (rawKind: string) => {
    if (rawKind === "none") {
      onChangeSfxCues([]);
      return;
    }
    const existingRest = (cut.sfxCues ?? []).slice(1);
    onChangeSfxCues([{ kind: rawKind, atSeconds: primaryAtSeconds }, ...existingRest]);
  };

  const handlePreviewStinger = () => {
    const cues =
      cut.sfxCues && cut.sfxCues.length > 0
        ? cut.sfxCues
        : primarySfxKind !== "none"
          ? [{ kind: primarySfxKind, atSeconds: 0 }]
          : [];
    if (cues.length > 0) {
      playMotionSfxCues(cues, 0.45);
    }
  };

  return (
    <div
      data-testid="mw-cut-audio-envelope-controls"
      className="mt-2 flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg">
          <Volume2 size={13} className="shrink-0 text-accent" aria-hidden="true" />
          {t("BGM 덕킹 감쇠 (대사·전환 브리지)", "BGM ducking (dialogue & transition)")}
        </span>
        <span
          data-testid="mw-cut-ducking-readout"
          className="font-mono text-xs tabular-nums text-accent"
        >
          {activeDuckDb === 0 ? t("감쇠 없음 (0dB)", "No ducking (0dB)") : `${activeDuckDb}dB`}
        </span>
      </div>

      <div
        role="group"
        aria-label={t("BGM 덕킹 감쇠량 프리셋", "BGM ducking dB presets")}
        className="flex flex-wrap gap-1.5"
      >
        {DUCKING_DB_PRESETS.map((db) => {
          const selected = activeDuckDb === db;
          const testSuffix = db === 0 ? "0" : String(Math.abs(db));
          return (
            <button
              key={db}
              type="button"
              aria-pressed={selected}
              data-testid={`mw-cut-ducking-preset-${testSuffix}`}
              onClick={() => handleSelectDucking(db)}
              className={`mw-btn min-h-11! px-2.5 font-mono text-xs tabular-nums ${
                selected ? "mw-btn-primary" : ""
              }`}
            >
              {db === 0 ? "0dB" : `${db}dB`}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="mw-field min-w-0 flex-1">
          <span>{t("컷 진입 효과음 스팅어", "Cut entry SFX stinger")}</span>
          <select
            data-testid="mw-cut-sfx-kind-select"
            value={primarySfxKind}
            onChange={(event) => handleChangeSfxKind(event.target.value)}
            className="min-h-11"
          >
            <option value="none">
              {t(SFX_KIND_LABELS.none.ko, SFX_KIND_LABELS.none.en)}
            </option>
            {STUDIO_SFX_STINGER_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(SFX_KIND_LABELS[kind].ko, SFX_KIND_LABELS[kind].en)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          data-testid="mw-cut-sfx-preview-btn"
          disabled={primarySfxKind === "none" && (!cut.sfxCues || cut.sfxCues.length === 0)}
          onClick={handlePreviewStinger}
          className="mw-btn min-h-11! px-3 text-xs font-semibold"
        >
          {t("스팅어 미리듣기", "Preview stinger")}
        </button>
      </div>

      <MotionWebtoonAudioEnvelopeScrubber
        cut={cut}
        defaultAddSfxKind={defaultAddKind}
        onChangeBgm={onChangeBgm}
        onChangeSfxCues={onChangeSfxCues}
        {...(onChangeDialogues ? { onChangeDialogues } : {})}
      />
    </div>
  );
}
