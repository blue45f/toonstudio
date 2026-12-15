import { useEffect, useRef, useState } from "react";
import type { CanonWritingGuide } from "@toonstudio/contracts/studio-character-canon";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { activateStudioModalSheet } from "../../workspace/useStudioModalSheet";

type Picker = typeof import("./StudioCharacterArchetypePicker")["StudioCharacterArchetypePicker"];

export function StudioCharacterArchetypeLauncher({ disabled, onChoose }: {
  readonly disabled?: boolean;
  readonly onChoose: (guide: CanonWritingGuide) => void;
}) {
  const bt = useBilingual("canon.archetype");
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [PickerComponent, setPicker] = useState<Picker | null>(null);
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !dialog.current) return;
    return activateStudioModalSheet({ dialog: dialog.current, document, root: document.body,
      initialFocus: closeButton.current, returnFocus: trigger.current, onDismiss: () => setOpen(false) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    closeButton.current?.focus();
    setFailed(false); setPicker(null);
    void import("./StudioCharacterArchetypePicker").then((module) => {
      if (current) setPicker(() => module.StudioCharacterArchetypePicker);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [open, attempt]);

  const close = () => { setOpen(false); trigger.current?.focus(); };

  return (
    <>
      <button ref={trigger} type="button" disabled={disabled} onClick={() => setOpen(true)} className="min-h-11 min-w-11 rounded-lg border border-line px-3 py-2 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-50">
        {bt("50종 유형에서 시작", "Start from 50 archetypes")}
      </button>
      {open ? (
        <div ref={dialog} tabIndex={-1} className="fixed inset-0 z-[120] grid place-items-center bg-[oklch(0.08_0.01_70/0.7)] p-3" role="dialog" aria-modal="true" aria-label={bt("캐릭터 유형 선택", "Choose a character archetype")}>
          <div className="max-h-full w-full min-w-0 max-w-xl space-y-3 overflow-y-auto rounded-2xl border border-line bg-canvas p-4 shadow-2xl [word-break:keep-all]">
            <div className="flex justify-end"><button ref={closeButton} type="button" onClick={close} className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm text-fg">{bt("닫기", "Close")}</button></div>
            {PickerComponent ? <PickerComponent onCancel={close} onChoose={(guide) => { setOpen(false); onChoose(guide); }} /> : failed ? (
              <div className="space-y-3">
                <p role="alert" className="text-sm text-fg">{bt("유형 선택 화면을 열지 못했어요. 다시 시도해 주세요.", "Could not open the archetype picker. Please retry.")}</p>
                <button type="button" onClick={() => setAttempt((value) => value + 1)} className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm text-fg">{bt("다시 열기", "Retry opening")}</button>
              </div>
            ) : <p role="status" className="text-sm text-fg-2">{bt("유형 선택 화면을 여는 중이에요.", "Opening the archetype picker…")}</p>}
          </div>
        </div>
      ) : null}
    </>
  );
}
