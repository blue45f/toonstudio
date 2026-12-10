import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { acknowledgeModelerImageHandoff, readModelerImageHandoff, type ModelerImageHandoff, type ModelerImageHandoffScope } from "./modeler-image-handoff";

interface Props {
  readonly scope: ModelerImageHandoffScope;
  readonly locked: boolean;
  readonly inputFingerprint: string;
  readonly hasExistingInput: boolean;
  readonly onApply: (handoff: ModelerImageHandoff) => boolean;
}
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg disabled:cursor-not-allowed disabled:opacity-50";

export function ModelerImageHandoffNotice(props: Props) {
  const [query] = useSearchParams(); const id = query.get("modelerBrief");
  return id ? <HandoffNotice key={JSON.stringify([id, props.scope])} {...props} id={id} /> : null;
}

function HandoffNotice({ id, scope, locked, inputFingerprint, hasExistingInput, onApply }: Props & { readonly id: string }) {
  const t = useBilingual("studio.modelerImageHandoff");
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handoff = readModelerImageHandoff(id, scope);
  const apply = () => {
    if (locked) return;
    const current = readModelerImageHandoff(id, scope);
    if (!current) { setError(t("준비한 설명이 만료되었거나 계정·작품이 바뀌었어요. 모델러에서 다시 준비해 주세요.", "The brief expired or the account or project changed. Prepare it again in the modeler.")); return; }
    try {
      if (!onApply(current)) { setError(t("현재 입력을 유지했어요. 진행 중인 작업과 계정·작품을 확인해 주세요.", "Your current input was kept. Check the active job, account, and project.")); return; }
      if (!acknowledgeModelerImageHandoff(current, scope)) { setError(t("입력 적용 확인이 끝나지 않았어요. 프롬프트를 직접 확인해 주세요.", "Input application could not be confirmed. Check the prompt before continuing.")); return; }
      setApplied(true); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("입력에 적용하지 못했어요. 현재 프롬프트를 확인해 주세요.", "Could not apply the brief. Check the current prompt.")); }
  };
  if (applied) return <p role="status" className="rounded-xl border border-line bg-panel p-4 text-sm leading-6 text-fg">{t("준비한 컷 설명을 입력에 적용했어요. 내용을 확인한 뒤 ‘이미지 만들기’를 누르면 생성 요청을 보내요.", "The prepared panel description is in the form. Review it and select Create images to submit the generation request.")}</p>;
  if (!handoff) return <p role="alert" className="rounded-xl border border-line bg-panel p-4 text-sm leading-6 text-fg">{t("준비한 설명이 만료되었거나 이 계정·작품의 설명이 아니에요. 모델러에서 다시 준비해 주세요.", "The brief expired or belongs to another account or project. Prepare it again in the modeler.")}</p>;
  return <section aria-label={t("모델러에서 준비한 컷 설명", "Panel brief prepared in the modeler")} className="min-w-0 space-y-3 rounded-xl border border-accent/40 bg-panel p-4 [word-break:keep-all]">
    <h3 className="text-sm font-semibold text-fg">{t("모델러에서 준비한 컷 설명", "Panel brief prepared in the modeler")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("단일 이미지 생성용 프롬프트예요. 적용하면 현재 프롬프트·크기와 작업을 ‘새 이미지’로 바꾸고, 업로드한 원본과 참고 이미지는 보관해요.", "This prompt prepares a single image. Applying it replaces the prompt and size and selects New image, while keeping uploaded sources and references.")}</p>
    <details className="min-w-0 text-sm text-fg"><summary className="flex min-h-11 cursor-pointer items-center">{t("적용할 설명과 크기 보기", "Review the description and size")}</summary>
      <p className="whitespace-pre-wrap break-words text-sm leading-6 [overflow-wrap:anywhere]">{handoff.prompt}</p><p className="mt-2 tabular-nums">{handoff.size}</p>
    </details>
    <HandoffInputConsent key={inputFingerprint} locked={locked} hasExistingInput={hasExistingInput} onApply={apply} />
    {error ? <p role="alert" className="text-sm leading-6 text-bad">{error}</p> : null}
  </section>;
}

/** 입력이 바뀌면 동의만 새로 받는다. A→B→A로 돌아와도 이전 체크는 복원하지 않는다. */
function HandoffInputConsent({ locked, hasExistingInput, onApply }: Pick<Props, "locked" | "hasExistingInput"> & { readonly onApply: () => void }) {
  const t = useBilingual("studio.modelerImageHandoff");
  const [confirmed, setConfirmed] = useState(false);
  const disabled = locked || (hasExistingInput && !confirmed);
  return <>
    {hasExistingInput ? <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-fg"><input type="checkbox" checked={confirmed} disabled={locked} onChange={(event) => setConfirmed(event.target.checked)} />{t("현재 프롬프트와 크기를 바꾸는 데 동의해요", "I agree to replace the current prompt and size")}</label> : null}
    <button type="button" className={BUTTON} disabled={disabled} onClick={() => { if (!disabled) onApply(); }}>{t("준비한 컷 설명 적용", "Apply the prepared panel description")}</button>
  </>;
}
