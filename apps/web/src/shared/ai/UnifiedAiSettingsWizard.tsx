import { Check, CheckCircle2, ExternalLink, Search, X } from "lucide-react";

import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./ai-status-i18n";
import { isOpenRouterConnection } from "./ai-data-transfer-policy";
import type { FreeAiPreset } from "./free-ai-policy";
import { BYOK_PRESET_ENGLISH, CAPABILITY_LABELS, INPUT, PRESET_DISPLAY, PRIMARY_BUTTON, QUIET_BUTTON, pickCopy } from "./UnifiedAiSettingsShared";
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
  const bt = useBilingual("UnifiedAiSettings");
  const selectedName = props.selectedMeta ? pickCopy(bt, props.selectedMeta.name) : "";
  return (
    <section className="max-w-4xl" aria-labelledby="ai-connection-wizard-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-accent">{props.step === "choose" ? "1 / 2" : props.step === "credentials" ? "2 / 2" : bt("완료", "Done")}</p>
          <h4 id="ai-connection-wizard-title" className="mt-1 text-lg font-bold">
            {props.step === "choose" ? bt("어떤 AI를 연결할까요?", "Which AI do you want to connect?") : props.step === "credentials" ? formatI18nTemplate(bt("{name} 연결", "Connect {name}"), { name: selectedName || "AI" }) : isOpenRouterConnection(props.baseUrl) ? t("shared.aiStatus.privacy.connectionSaved", "연결 정보를 저장했어요. 데이터 처리 확인이 필요해요.") : bt("AI가 연결됐어요", "AI connected")}
          </h4>
        </div>
        <button type="button" className="grid size-11 place-items-center rounded-xl text-fg-2 hover:bg-raised" aria-label={bt("AI 연결 창 닫기", "Close AI connection")} onClick={props.onClose}>
          <X size={18} />
        </button>
      </div>

      {props.step === "choose" && (
        <div className="mt-5 space-y-4">
          <label className="relative block">
            <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden />
            <input className={`${INPUT} pl-10`} value={props.providerSearch} onChange={(event) => props.onSearchChange(event.target.value)} placeholder={bt("AI 서비스 검색", "Search AI services")} aria-label={bt("AI 서비스 검색", "Search AI services")} />
          </label>
          <div className="divide-y divide-line border-y border-line">
            {props.presetResults.map((preset) => {
              const meta = PRESET_DISPLAY[preset.id];
              const name = pickCopy(bt, meta.name);
              return (
                <button
                  key={preset.id}
                  type="button"
                  className="grid min-h-16 w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-left transition-colors hover:bg-raised/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  onClick={() => props.onSelectPreset(preset)}
                >
                  <span className="grid size-10 place-items-center rounded-lg bg-accent/10 font-bold text-accent" aria-hidden>{name.slice(0, 1)}</span>
                  <span className="min-w-0">
                    <strong className="block text-base">{name}</strong>
                    <span className="block text-sm leading-6 text-fg-2 [word-break:keep-all]">{pickCopy(bt, meta.description)}</span>
                  </span>
                  {meta.badge ? <span className="text-sm font-bold text-accent">{pickCopy(bt, meta.badge)}</span> : null}
                </button>
              );
            })}
          </div>
          {!props.presetResults.length && <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">{bt("검색 결과가 없어요. 기타 AI 서비스를 선택해 직접 연결할 수 있어요.", "No results. Choose Other AI service to connect it yourself.")}</p>}
        </div>
      )}

      {props.step === "credentials" && props.selectedPreset && (
        <div className="mt-5 space-y-4">
          {props.selectedPreset.docsUrl && (
            <a href={props.selectedPreset.docsUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
              {bt("API 키 만드는 방법", "How to get an API key")} <ExternalLink size={14} aria-hidden />
            </a>
          )}
          {props.selectedPreset.id === "custom-cloud" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-sm font-semibold">{bt("연결 이름", "Connection name")}</span>
                <input className={INPUT} value={props.label} onChange={(event) => props.onLabelChange(event.target.value)} placeholder={bt("예: 내 이미지 AI", "e.g. My image AI")} />
              </label>
              <label className="space-y-1">
                <span className="text-sm font-semibold">{bt("사용 기능", "Used for")}</span>
                <select className={INPUT} value={props.capability} onChange={(event) => props.onCapabilityChange(event.target.value as UserAiCapability)}>
                  {USER_AI_CAPABILITIES.map((capability) => <option key={capability} value={capability}>{pickCopy(bt, CAPABILITY_LABELS[capability])}</option>)}
                </select>
              </label>
            </div>
          )}

          {props.showEndpointField && (
            <label className="block space-y-1">
              <span className="text-sm font-semibold">{bt("서비스 주소(API)", "Service address (API)")}</span>
              <input className={INPUT} type="url" value={props.baseUrl} onChange={(event) => props.onBaseUrlChange(event.target.value)} placeholder="https://api.example.com/v1" spellCheck={false} />
              <span className="block text-xs leading-5 text-fg-3">{bt("https로 시작하는 주소만 돼요. 내 컴퓨터 안쪽 주소는 쓸 수 없어요.", "Only addresses that start with https work. Addresses inside your computer do not.")}</span>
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
                placeholder={bt("발급받은 키를 붙여넣으세요", "Paste your key")}
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="absolute right-0 top-0 grid size-11 place-items-center rounded-xl text-xs font-semibold text-fg-3 hover:bg-raised" onClick={() => props.onShowSecretChange(!props.showSecret)} aria-label={props.showSecret ? bt("API 키 숨기기", "Hide API key") : bt("API 키 표시", "Show API key")}>
                {props.showSecret ? bt("숨김", "Hide") : bt("보기", "Show")}
              </button>
            </span>
          </label>

          {props.showModelField ? (
            <label className="block space-y-1">
              <span className="text-sm font-semibold">{bt("사용할 모델", "Model to use")}</span>
              <input className={INPUT} value={props.model} onChange={(event) => props.onModelChange(event.target.value)} placeholder={bt("서비스에서 본 모델 이름", "Model name from the service")} spellCheck={false} />
              <span className="block text-xs leading-5 text-fg-3">{bt("쓰려는 모델 이름을 그 서비스 화면에서 확인해 적어 주세요. 유료 모델을 대신 고르지 않아요.", "Copy the model name from the service's own page. We never pick a paid model for you.")}</span>
            </label>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-card/60 px-3 py-3 text-sm">
              <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-good" aria-hidden />
              <span><strong className="block">{bt("추천 모델 자동 설정", "Recommended model set")}</strong><span className="mt-1 block text-xs text-fg-3">{bt("이 서비스의 무료 모델을 써요.", "Uses this service's free model.")}</span></span>
            </div>
          )}

          <details className="border-t border-line">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg-2">{bt("다른 서비스 주소 채우기", "Fill in another service's address")}</summary>
            <p className="m-0 text-sm leading-6 text-fg-2">{bt("서비스를 고르면 주소만 채워요. 키와 모델 이름은 그대로 둬요.", "Choosing a service fills in only the address. Your key and model name stay as they are.")}</p>
            <div className="mt-2 flex flex-wrap gap-2 pb-3">
              {props.byokPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="min-h-11 rounded-lg border border-line px-3 py-2 text-sm font-semibold text-fg hover:border-accent"
                  title={bt(preset.note, BYOK_PRESET_ENGLISH[preset.id]?.note ?? preset.note)}
                  onClick={() => props.onApplyByokPreset(preset.id)}
                >
                  {bt(preset.label, BYOK_PRESET_ENGLISH[preset.id]?.label ?? preset.label)}
                </button>
              ))}
            </div>
          </details>

          <label className="flex min-h-11 items-start gap-3 rounded-xl border border-line p-3 text-sm leading-6">
            <input type="checkbox" checked={props.consent} onChange={(event) => props.onConsentChange(event.target.checked)} className="mt-1.5" />
            <span>{props.selectedPreset?.costPolicy === "openrouter-free"
              ? <>{t("shared.aiStatus.settings.openRouterTransfer", "프롬프트와 선택한 작업물이 OpenRouter로 전송돼요.")}{" "}
                {t("shared.aiStatus.settings.openRouterFreeConfirmation", "OpenRouter 계정에서 이 키의 추가 과금이 차단되고 조직이 강제하는 유료 플러그인이 모두 꺼져 있는지 확인했어요.")}</>
              : bt("적은 글과 고른 작업물이 이 AI 서비스로 전송돼요. 무료 한도를 넘으면 내 계정에 돈이 청구될 수 있어요. 확인했어요.", "I understand that my text and chosen work are sent to this AI service, and that my account may be charged past the free limit.")}</span>
          </label>

          {props.error && <p role="alert" className="rounded-xl border border-bad/40 bg-bad/5 p-3 text-sm text-bad">{props.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={QUIET_BUTTON} onClick={props.onBack} disabled={props.busy}>{bt("← 다른 AI 선택", "← Choose another AI")}</button>
            <button type="button" className={PRIMARY_BUTTON} onClick={props.onSave} disabled={props.busy || !props.consent}>
              {props.busy ? bt("연결 확인 중…", "Checking…") : bt("연결하기", "Connect")}
            </button>
          </div>
        </div>
      )}

      {props.step === "done" && (
        <div className="mt-6 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-good/15 text-good" aria-hidden><Check size={23} /></span>
          <h5 className="mt-3 font-bold">{selectedName} {isOpenRouterConnection(props.baseUrl) ? t("shared.aiStatus.privacy.keySaved", "키 저장 완료") : bt("연결 완료", "connected")}</h5>
          <p className="mt-2 text-sm leading-6 text-fg-2">{props.result}</p>
          <button type="button" className={`${PRIMARY_BUTTON} mt-4`} onClick={props.onClose}>{bt("완료", "Done")}</button>
        </div>
      )}
    </section>
  );
}
