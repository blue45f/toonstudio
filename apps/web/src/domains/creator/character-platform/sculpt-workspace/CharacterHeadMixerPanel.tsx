import { useMemo, useState } from "react";

import { AVATAR_FORGE_FACE_LIMITS, DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";
import { StudioThreeDToggleControl } from "../../scene-3d/StudioThreeDToggle";
import { CharacterPrecisionRange } from "./CharacterPrecisionRange";
import { HeadStylePicker, LoomisHeadDiagram } from "./Studio3dHeadMixerPanel";
import { HEAD_FACE_FIELDS, HEAD_FEATURE_FIELDS, planCharacterHeadMix } from "./character-head-mix";
import { createDefaultHeadMixerState, createZeroHeadStyleWeights } from "./studio-3d-head-mixer";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface HeadPanelProps {
  readonly binding: CharacterShaperBinding;
  readonly disabled: boolean;
}

const REGION_LABELS = [
  ["skull", "두상", "Head"], ["eyes", "눈", "Eyes"], ["nose", "코", "Nose"], ["mouth", "입", "Mouth"],
  ["cheek", "볼", "Cheeks"], ["jaw", "턱", "Chin"], ["ear", "귀", "Ears"],
] as const;
const BUTTON = "min-h-11 min-w-11 rounded-lg border px-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

/** 직접 조절은 혼합 가중치를 거치지 않고 상단 비율 조절과 같은 원고 값을 읽고 쓴다. */
function HeadPartControls({ binding, disabled }: HeadPanelProps) {
  const bt = useBilingual("HeadPartControls");
  const [region, setRegion] = useState<(typeof REGION_LABELS)[number][0]>("eyes");
  const supported = HEAD_FEATURE_FIELDS.filter(field => binding.profile.semanticMorphs[field.id] != null);
  const regions = REGION_LABELS.filter(([key]) =>
    HEAD_FACE_FIELDS.some(field => field.region === key) || supported.some(field => field.region === key));
  const current = regions.some(([id]) => id === region) ? region : "skull";
  const title = bt("부위별 직접 조절", "Adjust individual features");
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <h4 className="text-xs font-bold">{title}</h4>
      <p className="text-xs leading-relaxed text-fg-2">
        {bt("모델이 지원하는 부위만 보여요. 조절하면 좌우에 함께 적용돼요.",
          "Only supported controls are shown. Adjustments apply to both sides immediately.")}
      </p>
      <div role="group" aria-label={title} className="flex flex-wrap gap-1">
        {regions.map(([key, ko, en]) => (
          <button key={key} type="button" aria-pressed={current === key} onClick={() => setRegion(key)}
            className={cn(BUTTON, current === key ? "border-accent bg-accent/15 text-fg" : "border-line bg-panel text-fg-2 hover:bg-raised")}>
            {bt(ko, en)}
          </button>
        ))}
      </div>
      {HEAD_FACE_FIELDS.filter(field => field.region === current).map(({ id, label: [ko, en] }) => {
        const { min, max, step, unit } = AVATAR_FORGE_FACE_LIMITS[id];
        const label = bt(ko, en);
        return (
          <CharacterPrecisionRange key={id} binding={binding} editLabel={label} label={label}
            stepForValue={value => ({ kind: "forge-face", face: { [id]: value } })}
            value={binding.snapshot.forgeFace[id]} min={min} max={max} step={step} unit={unit}
            defaultValue={DEFAULT_AVATAR_FORGE_STATE.face[id]} disabled={disabled}
            onCommit={value => binding.commitFaceParams({ [id]: value }, label)} />
        );
      })}
      {supported.filter(field => field.region === current).map(({ id, label: [ko, en] }) => {
        const label = bt(ko, en);
        const limits = binding.profile.semanticMorphLimits?.[id];
        return (
          <CharacterPrecisionRange key={id} binding={binding} editLabel={label} label={label}
            stepForValue={value => ({ kind: "semantic-morph", morphs: { [id]: value } })}
            value={binding.snapshot.semanticMorphs[id] ?? 0}
            min={limits?.minimum ?? -1} max={limits?.maximum ?? 1} step={0.01}
            defaultValue={0} disabled={disabled}
            onCommit={value => binding.commitSemanticMorphs({ [id]: value }, label)} />
        );
      })}
    </div>
  );
}

function emptyMix() {
  return { ...createDefaultHeadMixerState(), styleWeights: createZeroHeadStyleWeights() };
}

/** 이 패널의 혼합·참고도는 로컬 초안이다. 확정한 목표값만 원고에 한 번 전달한다. */
export function CharacterHeadMixerPanel({ binding, disabled }: HeadPanelProps) {
  const bt = useBilingual("CharacterHeadMixerPanel");
  const owner = binding.precisionEditor?.owner;
  const [draft, setDraft] = useState(() => ({ owner, state: emptyMix() }));
  const [showGuide, setShowGuide] = useState(true);
  const [failed, setFailed] = useState(false);
  const state = draft.owner === owner ? draft.state : emptyMix();
  const { selected, changes, steps, shape } = useMemo(
    () => planCharacterHeadMix(state.styleWeights, binding.snapshot, binding.profile),
    [state.styleWeights, binding.snapshot, binding.profile],
  );
  const locked = disabled || binding.compareActive || binding.previewEntryId != null;
  const updateDraft = (next: typeof state) => {
    setDraft({ owner, state: next });
    setFailed(false);
  };
  const apply = () => {
    if (locked || steps.length === 0 || !binding.commitHeadMix) return;
    if (!binding.commitHeadMix(steps, bt("두상 스타일 혼합", "Mix head styles"))) {
      setFailed(true);
      return;
    }
    updateDraft(emptyMix());
  };
  const applyDisabled = locked || !binding.commitHeadMix || steps.length === 0;
  return (
    <section data-testid="studio-3d-head-mixer-panel" aria-label={bt("3D 두상 모델 믹서", "3D head mixer")}
      className="min-w-0 space-y-2 text-fg [word-break:keep-all]">
      <HeadStylePicker state={state} disabled={locked} allowEmpty onChange={updateDraft} />
      <StudioThreeDToggleControl checked={showGuide} onChange={setShowGuide}
        label={bt("루미스·중심선 3D 가이드", "Loomis and centerline guide")}
        description={selected
          ? bt("혼합 후의 두상 윤곽을 이 패널에서만 미리 봐요.", "Preview the mixed head outline in this panel only.")
          : bt("현재 두상 윤곽을 이 패널에서만 확인해요.", "See the current head outline in this panel only.")}
        labelClassName="text-xs font-semibold text-fg" descriptionClassName="text-xs text-fg-2" />
      {showGuide ? <LoomisHeadDiagram {...shape} /> : null}
      <div className="space-y-1 rounded-lg border border-line bg-panel p-2 text-xs text-fg-2">
        <p role="status" className="font-semibold">
          {!selected ? bt("현재 얼굴 · 선택한 스타일 없음", "Current face · No style selected")
            : changes.length === 0 ? bt("이 모델에서 바뀌는 값이 없어요.", "No changes on this model.")
              : bt("변경할 부위 · 현재 → 적용 후", "Changes · Current → After")}
        </p>
        {changes.length > 0 ? (
          <dl className="space-y-1">
            {changes.map(({ label: [ko, en], before, after }) => (
              <div key={ko} className="flex flex-wrap justify-between gap-x-2">
                <dt>{bt(ko, en)}</dt>
                <dd className="tabular-nums">{before.toFixed(3)} → <strong className="text-fg">{after.toFixed(3)}</strong></dd>
              </div>
            ))}
          </dl>
        ) : null}
        {!binding.commitHeadMix ? <p>{bt("원고 편집 모드에서 혼합을 적용할 수 있어요.", "Apply the mix in document editing mode.")}</p> : null}
        {failed ? <p role="alert">{bt("적용하지 못했어요. 원고와 미리보기 상태를 확인해 주세요.", "Could not apply. Check the document and preview state.")}</p> : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={!selected} onClick={() => updateDraft(emptyMix())}
          className={cn(BUTTON, "border-line bg-panel text-fg-2 hover:bg-raised")}>
          {bt("혼합 지우기", "Clear mix")}
        </button>
        <button type="button" disabled={applyDisabled} onClick={apply}
          className={cn(BUTTON, "flex-1 border-accent bg-accent text-on-accent")}>
          {bt("혼합 적용", "Apply mix")}
        </button>
      </div>
      <HeadPartControls binding={binding} disabled={locked} />
    </section>
  );
}
