import { Check, CheckCircle2, ExternalLink, Search, X } from "lucide-react";

import { useT } from "@/shared/lib/i18n";

import "./ai-status-i18n";
import { isOpenRouterConnection } from "./ai-data-transfer-policy";
import type { FreeAiPreset } from "./free-ai-policy";
import { CAPABILITY_LABELS, INPUT, PRESET_DISPLAY, PRIMARY_BUTTON, QUIET_BUTTON } from "./UnifiedAiSettingsShared";
import type { PresetId, WizardStep } from "./UnifiedAiSettingsShared";
import { USER_AI_CAPABILITIES } from "./user-ai-types";
import type { UserAiCapability } from "./user-ai-types";

interface ConnectionWizardProps {
  readonly step: WizardStep;
  readonly providerSearch: string;
  readonly presetResults: readonly FreeAiPreset[];
  readonly selectedPreset: FreeAiPreset | null;
  readonly selectedMeta: (typeof PRESET_DISPLAY)[PresetId] | null;
  readonly label: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly capability: UserAiCapability;
  readonly consent: boolean;
  readonly showSecret: boolean;
  readonly busy: boolean;
  readonly error: string;
  readonly result: string;
  readonly showEndpointField: boolean;
  readonly showModelField: boolean;
  readonly onClose: () => void;
  readonly onSearchChange: (value: string) => void;
  readonly onSelectPreset: (preset: FreeAiPreset) => void;
  readonly onApplyByokPreset: (presetId: string) => void;
  readonly byokPresets: readonly {
    readonly id: string;
    readonly label: string;
    readonly note: string;
  }[];
  readonly onBack: () => void;
  readonly onLabelChange: (value: string) => void;
  readonly onBaseUrlChange: (value: string) => void;
  readonly onApiKeyChange: (value: string) => void;
  readonly onModelChange: (value: string) => void;
  readonly onCapabilityChange: (value: UserAiCapability) => void;
  readonly onConsentChange: (value: boolean) => void;
  readonly onShowSecretChange: (value: boolean) => void;
  readonly onSave: () => void;
}

export function ConnectionWizard(props: ConnectionWizardProps) {
  const t = useT();
  return (
    <section className="max-w-4xl" aria-labelledby="ai-connection-wizard-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-accent">{props.step === "choose" ? "1 / 2" : props.step === "credentials" ? "2 / 2" : "완료"}</p>
          <h4 id="ai-connection-wizard-title" className="mt-1 text-lg font-bold">
            {props.step === "choose" ? "어떤 AI를 연결할까요?" : props.step === "credentials" ? `${props.selectedMeta?.name ?? "AI"} 연결` : isOpenRouterConnection(props.baseUrl) ? t("shared.aiStatus.privacy.connectionSaved", "연결 정보를 저장했어요. 데이터 처리 확인이 필요해요.") : "AI가 연결됐어요"}
          </h4>
        </div>
        <button type="button" className="grid size-11 place-items-center rounded-xl text-fg-2 hover:bg-raised" aria-label="AI 연결 창 닫기" onClick={props.onClose}>
          <X size={18} />
        </button>
      </div>

      {props.step === "choose" && (
        <div className="mt-5 space-y-4">
          <label className="relative block">
            <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden />
            <input className={`${INPUT} pl-10`} value={props.providerSearch} onChange={(event) => props.onSearchChange(event.target.value)} placeholder="AI 서비스 검색" aria-label="AI 서비스 검색" />
          </label>
          <div className="divide-y divide-line border-y border-line">
            {props.presetResults.map((preset) => {
              const meta = PRESET_DISPLAY[preset.id];
              return (
                <button
                  key={preset.id}
                  type="button"
                  className="grid min-h-16 w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-left transition-colors hover:bg-raised/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  onClick={() => props.onSelectPreset(preset)}
                >
                  <span className="grid size-10 place-items-center rounded-lg bg-accent/10 font-bold text-accent" aria-hidden>{meta.name.slice(0, 1)}</span>
                  <span className="min-w-0">
                    <strong className="block text-base">{meta.name}</strong>
                    <span className="block text-sm leading-6 text-fg-2 [word-break:keep-all]">{meta.description}</span>
                  </span>
                  {meta.badge ? <span className="text-sm font-bold text-accent">{meta.badge}</span> : null}
                </button>
              );
            })}
          </div>
          {!props.presetResults.length && <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">검색 결과가 없어요. 기타 AI 서비스를 선택해 직접 연결할 수 있어요.</p>}
        </div>
      )}

      {props.step === "credentials" && props.selectedPreset && (
        <div className="mt-5 space-y-4">
          {props.selectedPreset.docsUrl && (
            <a href={props.selectedPreset.docsUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
              API 키 만드는 방법 <ExternalLink size={14} aria-hidden />
            </a>
          )}
          {props.selectedPreset.id === "custom-cloud" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-sm font-semibold">연결 이름</span>
                <input className={INPUT} value={props.label} onChange={(event) => props.onLabelChange(event.target.value)} placeholder="예: 내 이미지 AI" />
              </label>
              <label className="space-y-1">
                <span className="text-sm font-semibold">사용 기능</span>
                <select className={INPUT} value={props.capability} onChange={(event) => props.onCapabilityChange(event.target.value as UserAiCapability)}>
                  {USER_AI_CAPABILITIES.map((capability) => <option key={capability} value={capability}>{CAPABILITY_LABELS[capability]}</option>)}
                </select>
              </label>
            </div>
          )}

          {props.showEndpointField && (
            <label className="block space-y-1">
              <span className="text-sm font-semibold">서비스 주소(API)</span>
              <input className={INPUT} type="url" value={props.baseUrl} onChange={(event) => props.onBaseUrlChange(event.target.value)} placeholder="https://api.example.com/v1" spellCheck={false} />
              <span className="block text-xs leading-5 text-fg-3">https로 시작하는 주소만 돼요. 내 컴퓨터 안쪽 주소는 쓸 수 없어요.</span>
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-sm font-semibold">API Key</span>
            <span className="relative block">
              <input
                className={`${INPUT} pr-12`}
                type={props.showSecret ? "text" : "password"}
                value={props.apiKey}
                onChange={(event) => props.onApiKeyChange(event.target.value)}
                placeholder="발급받은 키를 붙여넣으세요"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="absolute right-0 top-0 grid size-11 place-items-center rounded-xl text-xs font-semibold text-fg-3 hover:bg-raised" onClick={() => props.onShowSecretChange(!props.showSecret)} aria-label={props.showSecret ? "API 키 숨기기" : "API 키 표시"}>
                {props.showSecret ? "숨김" : "보기"}
              </button>
            </span>
          </label>

          {props.showModelField ? (
            <label className="block space-y-1">
              <span className="text-sm font-semibold">사용할 모델</span>
              <input className={INPUT} value={props.model} onChange={(event) => props.onModelChange(event.target.value)} placeholder="서비스에서 본 모델 이름" spellCheck={false} />
              <span className="block text-xs leading-5 text-fg-3">쓰려는 모델 이름을 그 서비스 화면에서 확인해 적어 주세요. 유료 모델을 대신 고르지 않아요.</span>
            </label>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-card/60 px-3 py-3 text-sm">
              <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-good" aria-hidden />
              <span><strong className="block">추천 모델 자동 설정</strong><span className="mt-1 block text-xs text-fg-3">이 서비스의 무료 모델을 써요.</span></span>
            </div>
          )}

          <details className="border-t border-line">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg-2">다른 서비스 주소 채우기</summary>
            <p className="m-0 text-sm leading-6 text-fg-2">서비스를 고르면 주소만 채워요. 키와 모델 이름은 그대로 둬요.</p>
            <div className="mt-2 flex flex-wrap gap-2 pb-3">
              {props.byokPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="min-h-11 rounded-lg border border-line px-3 py-2 text-sm font-semibold text-fg hover:border-accent"
                  title={preset.note}
                  onClick={() => props.onApplyByokPreset(preset.id)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </details>

          <label className="flex min-h-11 items-start gap-3 rounded-xl border border-line p-3 text-sm leading-6">
            <input type="checkbox" checked={props.consent} onChange={(event) => props.onConsentChange(event.target.checked)} className="mt-1.5" />
            <span>{props.selectedPreset?.costPolicy === "openrouter-free"
              ? <>{t("shared.aiStatus.settings.openRouterTransfer", "프롬프트와 선택한 작업물이 OpenRouter로 전송돼요.")}{" "}
                {t("shared.aiStatus.settings.openRouterFreeConfirmation", "OpenRouter 계정에서 이 키의 추가 과금이 차단되고 조직이 강제하는 유료 플러그인이 모두 꺼져 있는지 확인했어요.")}</>
              : "적은 글과 고른 작업물이 이 AI 서비스로 전송돼요. 무료 한도를 넘으면 내 계정에 돈이 청구될 수 있어요. 확인했어요."}</span>
          </label>

          {props.error && <p role="alert" className="rounded-xl border border-bad/40 bg-bad/5 p-3 text-sm text-bad">{props.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={QUIET_BUTTON} onClick={props.onBack} disabled={props.busy}>← 다른 AI 선택</button>
            <button type="button" className={PRIMARY_BUTTON} onClick={props.onSave} disabled={props.busy || !props.consent}>
              {props.busy ? "연결 확인 중…" : "연결하기"}
            </button>
          </div>
        </div>
      )}

      {props.step === "done" && (
        <div className="mt-6 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-good/15 text-good" aria-hidden><Check size={23} /></span>
          <h5 className="mt-3 font-bold">{props.selectedMeta?.name} {isOpenRouterConnection(props.baseUrl) ? t("shared.aiStatus.privacy.keySaved", "키 저장 완료") : "연결 완료"}</h5>
          <p className="mt-2 text-sm leading-6 text-fg-2">{props.result}</p>
          <button type="button" className={`${PRIMARY_BUTTON} mt-4`} onClick={props.onClose}>완료</button>
        </div>
      )}
    </section>
  );
}
