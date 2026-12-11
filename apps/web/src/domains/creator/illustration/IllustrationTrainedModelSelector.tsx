import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { loadStudioFalApiKey } from "../ai/studio-lora-fal";

import {
  currentIllustrationTrainedModelScope,
  illustrationTrainedCapabilityProblem,
  loadIllustrationTrainedModels,
  saveIllustrationTrainedSelection,
  subscribeIllustrationTrainedModels,
  type IllustrationTrainedModel,
} from "./illustration-trained-models";

export interface IllustrationTrainedModelSelectorProps {
  readonly actorId: string | null | undefined;
  readonly value: IllustrationTrainedModel | null;
  readonly onChange: (model: IllustrationTrainedModel | null) => void;
  readonly disabled?: boolean;
  readonly referenceCount: number;
  readonly requiresReselection?: boolean;
}

// 계정·키·원장은 구독 시점에 함께 읽고 렌더에서는 이 상태만 사용한다.
function readTrainedRegistry(actorId: IllustrationTrainedModelSelectorProps["actorId"]) {
  return {
    actorId,
    accountScope: currentIllustrationTrainedModelScope(actorId),
    currentActor: Boolean(actorId && actorId === getAuthUserId()),
    hasKey: Boolean(loadStudioFalApiKey().trim()),
    models: loadIllustrationTrainedModels(actorId),
  };
}

export function IllustrationTrainedModelSelector({ actorId, value, onChange, disabled, referenceCount, requiresReselection = false }: IllustrationTrainedModelSelectorProps) {
  const bt = useBilingual("IllustrationTrainedModelSelector");
  const uid = useId();
  const [registry, setRegistry] = useState(() => readTrainedRegistry(actorId));
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const refresh = () => setRegistry(readTrainedRegistry(actorId));
    const unsubscribe = subscribeIllustrationTrainedModels(actorId, refresh);
    refresh();
    setNotice(null);
    return unsubscribe;
  }, [actorId]);
  const currentActor = registry.actorId === actorId && registry.currentActor;
  const accountScope = currentActor ? registry.accountScope : null;
  const models = currentActor ? registry.models : [];
  const selected = value?.actorId === actorId ? value : null;
  const registered = !selected || selected.accountScope === accountScope && models.some((entry) => entry.id === selected.id
    && entry.accountScope === selected.accountScope && entry.loraFileUrl === selected.loraFileUrl && entry.triggerWord === selected.triggerWord);
  const unavailable = requiresReselection || Boolean(selected && !registered);
  const optionValue = (model: IllustrationTrainedModel) => selected && !registered && model.id === selected.id
    ? "__replacement__:" + model.accountScope + ":" + model.id : model.id;
  const unsupported = selected && illustrationTrainedCapabilityProblem(referenceCount);
  const hasKey = currentActor && registry.hasKey;
  const choose = (next: IllustrationTrainedModel | null) => {
    onChange(next);
    setNotice(saveIllustrationTrainedSelection(actorId, next) ? null
      : bt("모델 선택은 이번 작업 동안 유지돼요. 브라우저 저장 공간을 확인해 주세요.", "This model selection is kept for this session. Check browser storage."));
  };
  return <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-xl border border-line p-3">
    <legend className="px-1 text-xs font-semibold text-fg">{bt("사용할 생성 모델", "Generation model")}</legend>
    <label htmlFor={uid + "-model"} className="block text-xs text-fg-2">{bt("기본 모델 또는 내 학습 모델", "Default model or my trained model")}</label>
    <select id={uid + "-model"} value={selected?.id ?? (requiresReselection ? "__unavailable_trained_model__" : "")} disabled={disabled || !currentActor}
      onChange={(event) => {
        if (event.target.value === "") choose(null);
        else { const model = models.find((entry) => optionValue(entry) === event.target.value); if (model) choose(model); }
      }}
      className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent">
      <option value="">{bt("기본 생성 모델", "Default generation model")}</option>
      {unavailable ? <option value={selected?.id ?? "__unavailable_trained_model__"} disabled>{bt("선택한 모델을 사용할 수 없어요", "Selected model is unavailable")}</option> : null}
      {models.map((model) => <option key={model.id} value={optionValue(model)}>{model.label} · {model.kind === "style" ? bt("그림체", "Style") : bt("캐릭터", "Character")}</option>)}
    </select>
    {!actorId ? <p className="text-xs leading-5 text-fg-2">{bt("로그인하면 이 계정의 학습 모델을 선택할 수 있어요.", "Sign in to select this account's trained models.")}</p>
      : models.length === 0 ? <p className="text-xs leading-5 text-fg-2">{bt("이 계정에서 학습을 완료한 모델이 아직 없어요. 아래에서 내 그림으로 학습할 수 있어요.", "No completed models for this account yet. Train one with your drawings below.")}</p> : null}
    {selected ? <>
      <label htmlFor={uid + "-scale"} className="block text-xs text-fg-2">{bt("학습 모델 적용 강도", "Trained model strength")} · {selected.scale.toFixed(2)}</label>
      <input id={uid + "-scale"} type="range" min={0} max={2} step={0.05} value={selected.scale} disabled={disabled || !registered}
        onChange={(event) => { if (Number.isFinite(event.currentTarget.valueAsNumber)) choose({ ...selected, scale: event.currentTarget.valueAsNumber }); }}
        className="min-h-11 w-full accent-accent" />
      <p className="text-xs leading-5 text-fg-2">{bt("실행하면 내 fal 계정에 생성 요금이 발생해요. 텍스트 또는 이미지 한 장을 지원해요.", "Running this model charges your fal account. It supports text or one image.")}</p>
      <p className="text-xs leading-5 text-fg-2">{bt("중단은 결과 대기만 멈추며, 접수된 fal 작업이나 과금을 취소하지 않아요. 같은 요청 다시 확인은 기존 작업만 조회해요.", "Stopping ends the wait; it does not cancel an accepted fal job or its charges. Checking the same request only retrieves the existing job.")}</p>
      <p className="text-xs leading-5 text-fg-2">{bt("이 화면의 재확인은 현재 탭의 작업에 제공돼요. 새로고침 후에는 fal 대시보드에서 기존 작업을 확인해 주세요.", "Checking again is available for this tab's current operation. After reloading, check existing jobs in your fal dashboard.")}</p>
      {unsupported ? <p role="status" className="text-xs leading-5 text-fg-2">{bt("이 학습 모델은 참고 이미지를 한 장까지만 받아요. 여러 참고가 필요한 도구에서는 기본 모델을 선택해 주세요.", "This trained model accepts only one reference. Select the default model for tools that need multiple references.")}</p> : null}
      {!hasKey ? <Link to="/settings/api-keys" className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs text-accent underline underline-offset-4">{bt("내 fal 키 등록하기", "Add my fal key")}</Link> : null}
    </> : null}
    {unavailable ? <p role="status" className="text-xs leading-5 text-fg-2">{bt("선택한 모델의 기록이나 계정·fal 키를 확인할 수 없어요. 사용할 모델 또는 기본 모델을 직접 선택해 주세요.", "The selected model's record, account or fal key could not be verified. Explicitly choose an available model or the default model.")}</p> : null}
    {notice ? <p role="status" className="text-xs leading-5 text-fg-2">{notice}</p> : null}
  </fieldset>;
}
