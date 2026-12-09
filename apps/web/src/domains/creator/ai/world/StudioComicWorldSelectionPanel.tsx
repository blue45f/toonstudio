import { useRef, useState } from "react";
import { canSendStudioComicWorldPlace, type StudioComicWorldSelection } from "@toonstudio/contracts/studio-comic-world";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import type { StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";
import { emptyStudioComicWorldSelection } from "./studio-comic-world-selection";

export function StudioComicWorldSelectionPanel({ selection, library, disabled, onChange }: {
  readonly selection: StudioComicWorldSelection;
  readonly library: StudioComicWorldLibraryController;
  readonly disabled?: boolean;
  readonly onChange: (next: StudioComicWorldSelection) => Promise<void>;
}) {
  const bt = useBilingual("StudioComicWorldSelectionPanel");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const { document, ownerId, ready, confirmedInstances } = library.state;
  const wrongOwner = selection.ownerId !== ownerId;
  const blocked = disabled || busy || !ready || wrongOwner;
  async function change(next: StudioComicWorldSelection) {
    const scope = captureStudioComicAuthScope();
    if (disabled || !ready || pending.current || scope.userId !== ownerId) return;
    pending.current = true; setBusy(true); setError(null);
    try { await onChange(next); }
    catch (cause) { if (studioComicAuthScopeIsCurrent(scope)) setError(cause instanceof Error ? cause.message : bt("선택을 저장하지 못했어요. 입력은 유지했어요.", "Could not save the selection. Your input is preserved.")); }
    finally { pending.current = false; if (studioComicAuthScopeIsCurrent(scope)) setBusy(false); }
  }
  const missingPlaces = selection.places.filter(binding => !document.places.some(place => place.id === binding.id && place.instanceId === binding.instanceId));
  const missingRules = selection.ruleIds.filter(id => !document.rules.some(rule => rule.id === id));
  return <section aria-label={bt("이 작품의 장소와 규칙 선택", "Select this comic's places and rules")} className="space-y-3 rounded-xl border border-line bg-card p-3">
    <h4 className="text-sm font-bold">{bt("이 작품에 사용할 자료", "Materials for this comic")}</h4>
    <p className="text-sm text-fg-2">{bt("선택한 장소와 규칙만 이 대본과 그림 생성에 사용해요. 선택을 바꿔도 자료실 원본과 다른 작품의 선택은 유지돼요. 장소의 공간 배치가 공통 규칙보다 우선해요.", "Only selected places and rules are used for this script and its artwork. Library originals and other comics' selections stay intact. A place's layout takes priority over shared rules.")}</p>
    {wrongOwner ? <><p role="alert" className="text-sm text-warn">{bt("다른 계정의 선택은 사용할 수 없어요.", "Selections from another account cannot be used.")}</p>
      <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm" disabled={disabled || busy || !ready} onClick={() => void change(emptyStudioComicWorldSelection(ownerId))}>{bt("현재 계정에서 다시 선택", "Start a selection for this account")}</button></> : <>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <fieldset className="min-w-0"><legend className="text-sm font-semibold">{bt("사용할 장소", "Places to use")}</legend>
          {document.places.map(place => {
            const checked = selection.places.some(binding => binding.id === place.id && binding.instanceId === place.instanceId);
            const usable = canSendStudioComicWorldPlace(place) && (ownerId === null || confirmedInstances[place.id] === place.instanceId);
            return <label key={place.id} className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="h-11 w-11 shrink-0 accent-accent" checked={checked} disabled={blocked || !checked && !usable}
              onChange={event => void change({ ...selection, places: event.target.checked ? [...selection.places.filter(binding => binding.id !== place.id), { id: place.id, instanceId: place.instanceId }] : selection.places.filter(binding => binding.id !== place.id) })} />
              <span className="min-w-0 break-words py-3">{place.name}{!usable && <span className="block text-xs text-fg-2">{bt("활성·사용 권한·계정 저장 확인 필요", "Check active status, permissions and account saving")}</span>}</span></label>;
          })}
          {!document.places.length && <p className="py-2 text-sm text-fg-2">{bt("아래에서 장소를 추가하거나 가져오세요.", "Add or import a place below.")}</p>}
        </fieldset>
        <fieldset className="min-w-0"><legend className="text-sm font-semibold">{bt("사용할 규칙", "Rules to use")}</legend>
          {document.rules.map(rule => <label key={rule.id} className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="h-11 w-11 shrink-0 accent-accent" checked={selection.ruleIds.includes(rule.id)} disabled={blocked || !rule.active && !selection.ruleIds.includes(rule.id)}
            onChange={event => void change({ ...selection, ruleIds: event.target.checked ? [...selection.ruleIds, rule.id] : selection.ruleIds.filter(id => id !== rule.id) })} /><span className="min-w-0 whitespace-pre-wrap break-words py-3">{rule.text}{!rule.active && <span className="block text-xs text-fg-2">{bt("자료실에서 사용 중지됨", "Inactive in the library")}</span>}</span></label>)}
          {!document.rules.length && <p className="py-2 text-sm text-fg-2">{bt("선택한 규칙이 없으면 다른 작품의 규칙을 가져오지 않아요.", "Without a selection, other comics' rules are not included.")}</p>}
        </fieldset>
      </div>
      {(missingPlaces.length > 0 || missingRules.length > 0) && <div className="space-y-2"><p role="alert" className="text-sm text-warn">{bt("선택한 자료 중 삭제되거나 교체된 항목이 있어요. 자동으로 다른 자료를 대신 사용하지 않아요.", "Selected materials were deleted or replaced. Other materials are not substituted automatically.")}</p>
        <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm" disabled={blocked} onClick={() => void change({ ...selection,
          places: selection.places.filter(binding => !missingPlaces.includes(binding)), ruleIds: selection.ruleIds.filter(id => !missingRules.includes(id)) })}>{bt("없는 자료의 선택 해제", "Remove unavailable selections")}</button></div>}
    </>}
    {busy && <p role="status" className="text-sm">{bt("이 작품의 선택 저장 중…", "Saving this comic's selection…")}</p>}
    {error && <p role="alert" className="text-sm text-warn">{error}</p>}
  </section>;
}
