import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { useI18n } from "@/shared/lib/i18n";

import { GROWTH_METRIC_LABELS } from "./creator-growth-labels";
import type { GrowthExperiment } from "./engagement-model";
import { useEngagement } from "./engagement-store";

const FIELD_CLASS =
  "mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg focus:border-accent focus:outline-none";
const LABEL_CLASS = "block text-xs font-bold text-fg-2";

export interface CreatorGrowthExperimentFormProps {
  readonly projectId: string;
  readonly onClose: () => void;
}

/** 이름과 두 안만 먼저 묻고, 가설·지표·표본은 기본값을 채워 접어 둔다. */
export function CreatorGrowthExperimentForm({ projectId, onClose }: CreatorGrowthExperimentFormProps) {
  const isKo = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const createExperiment = useEngagement((state) => state.createGrowthExperiment);
  const nameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [minimumSample, setMinimumSample] = useState("100");
  const [primaryMetric, setPrimaryMetric] = useState<GrowthExperiment["primaryMetric"]>("open-rate");
  const [variantA, setVariantA] = useState("A안");
  const [variantB, setVariantB] = useState("B안");
  const [formError, setFormError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => nameInput.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedA = variantA.trim();
    const trimmedB = variantB.trim();
    const parsedMinSample = Number(minimumSample);
    if (!trimmedName) {
      setFormError(pick("실험 이름을 적어 주세요.", "Name the experiment."));
      return;
    }
    if (!trimmedA || !trimmedB) {
      setFormError(pick("A안과 B안의 이름을 모두 적어 주세요.", "Name both variants."));
      return;
    }
    if (!Number.isInteger(parsedMinSample) || parsedMinSample < 20 || parsedMinSample > 1_000_000) {
      setFormError(pick("최소 노출은 20~1,000,000 사이 정수로 적어 주세요.", "Minimum views must be a whole number from 20 to 1,000,000."));
      setDetailsOpen(true);
      return;
    }
    createExperiment({
      projectId,
      name: trimmedName,
      hypothesis: hypothesis.trim(),
      minimumSample: parsedMinSample,
      primaryMetric,
      variantLabels: [trimmedA, trimmedB],
    });
    onClose();
  };

  const edit = (apply: (value: string) => void) => (event: { target: { value: string } }) => {
    apply(event.target.value);
    setFormError(null);
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby="growth-form-title" className="mt-5 rounded-2xl border border-line bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="growth-form-title" className="m-0 font-bold text-fg">{pick("새 실험", "New experiment")}</h2>
        <button type="button" onClick={onClose} aria-label={pick("새 실험 닫기", "Close new experiment")} className="grid size-11 place-items-center rounded-lg text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <label className={LABEL_CLASS}>{pick("실험 이름", "Name")}
          <input ref={nameInput} value={name} onChange={edit(setName)} maxLength={120} placeholder={pick("1화 썸네일", "Episode 1 thumbnail")} className={FIELD_CLASS} />
        </label>
        <label className={LABEL_CLASS}>{pick("A안", "Variant A")}
          <input value={variantA} onChange={edit(setVariantA)} maxLength={80} className={FIELD_CLASS} />
        </label>
        <label className={LABEL_CLASS}>{pick("B안", "Variant B")}
          <input value={variantB} onChange={edit(setVariantB)} maxLength={80} className={FIELD_CLASS} />
        </label>
      </div>
      <SiteDisclosure title={pick("더 정하기", "More options")} open={detailsOpen} onToggle={setDetailsOpen} className="mt-3" bodyClassName="grid gap-3 sm:grid-cols-2">
        <label className={`${LABEL_CLASS} sm:col-span-2`}>{pick("가설", "Hypothesis")}
          <textarea value={hypothesis} onChange={(event) => setHypothesis(event.target.value)} maxLength={500} placeholder={pick("얼굴을 크게 보여주면 더 많이 열어 볼 거예요.", "A larger face will get more opens.")} className={`${FIELD_CLASS} min-h-24 py-2 leading-6`} />
        </label>
        <label className={LABEL_CLASS}>{pick("볼 지표", "Metric")}
          <select value={primaryMetric} onChange={(event) => setPrimaryMetric(event.target.value as GrowthExperiment["primaryMetric"])} className={FIELD_CLASS}>
            {Object.entries(GROWTH_METRIC_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className={LABEL_CLASS}>{pick("안마다 최소 노출", "Minimum views per variant")}
          <input type="number" min="20" max="1000000" step="1" value={minimumSample} onChange={edit(setMinimumSample)} className={FIELD_CLASS} />
        </label>
      </SiteDisclosure>
      {formError ? <p role="alert" data-testid="growth-form-error" className="mt-3 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-xs font-semibold text-bad [word-break:keep-all]">{formError}</p> : null}
      <div className="mt-4 flex justify-end">
        <button type="submit" className="scene-action" data-tone="fill">
          <Plus size={20} aria-hidden="true" /><span>{pick("만들기", "Create")}</span>
        </button>
      </div>
    </form>
  );
}
