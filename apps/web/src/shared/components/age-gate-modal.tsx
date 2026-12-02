import * as Dialog from "@radix-ui/react-dialog";
import { ShieldAlert } from "lucide-react";

import { useT } from "@/shared/lib/i18n";
import { useApp, useHydrated } from "@/shared/lib/store";

export const YOUTH_PROTECTION_ART16_NOTICE =
  "청소년보호법 제16조에 따라 공인 본인확인(PASS·아이핀 등) 연동 전에는 19세 이상 이용가 작품의 표지와 상세 정보를 노출하지 않습니다.";

/**
 * 청소년보호법 제16조 준수 안내 모달.
 * 단순 생년월일 자가입력으로 19세 이상 이용가 표지 블러를 해제하는 경로를 비활성화하고,
 * 공인 본인확인(PASS·아이핀 등) 연동 전까지 Fail-Closed 차단 상태를 유지한다.
 */
export function AgeGateModal() {
  const hydrated = useHydrated();
  const open = useApp((s) => s.ageGateOpen);
  const close = useApp((s) => s.closeAgeGate);
  const t = useT();

  if (!hydrated) return null;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay
          data-slot="dialog-overlay"
          className="fixed inset-0 z-[180] bg-[oklch(0.12_0.012_70/0.72)] backdrop-blur-sm"
        />
        <Dialog.Content
          data-slot="dialog-content"
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-[181] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel p-4 text-left shadow-2xl focus:outline-none sm:p-6"
        >
          <ShieldAlert className="text-bad" size={26} aria-hidden="true" />
          <Dialog.Title
            data-slot="dialog-title"
            className="mt-3 font-display text-lg font-bold text-fg [word-break:keep-all]"
          >
            19세 이상 이용가 접근 제한
          </Dialog.Title>
          <p className="mt-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {YOUTH_PROTECTION_ART16_NOTICE}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            단순 생년월일 입력 방식의 자가 연령 확인은 제공하지 않습니다.
          </p>
          <div className="mt-5 flex justify-end">
            <Dialog.Close data-slot="dialog-close" asChild>
              <button
                type="button"
                className="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90"
              >
                {t("ageGate.cancel")}
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
