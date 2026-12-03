import { CheckCircle2, Circle, Scale } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

/**
 * 독자 공동기획 바.
 *
 * 다른 독자의 선택을 모으는 서버 집계가 아직 없다. 그래서 참여자 수·비율은 보여 주지 않고,
 * 내가 고른 선택지만 이 기기(localStorage)에 기억해 "골랐어요"로 표시한다.
 * (예전 "취향 렌즈" 칩은 피드를 바꾸지 않고 문장만 바꿨기 때문에 없앴다.)
 */

export const CO_CREATION_PICK_STORAGE_KEY = "toonstudio.cuts.co-creation-pick";

interface CoCreationOption {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
}

const CO_CREATION_OPTIONS: readonly CoCreationOption[] = [
  { id: "opt-prequel", ko: "숨겨진 조력자 시점 프리퀄 3컷", en: "3-cut prequel from the hidden ally's view" },
  { id: "opt-branch", ko: "다음 회차 분기 선택지 반영", en: "Branching choice for the next episode" },
  { id: "opt-local", ko: "독자 사연으로 만드는 4컷 스핀오프", en: "4-cut spin-off from a reader's story" },
];

function readStoredPick(): string | null {
  try {
    const stored = window.localStorage.getItem(CO_CREATION_PICK_STORAGE_KEY);
    return CO_CREATION_OPTIONS.some((option) => option.id === stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeStoredPick(optionId: string): void {
  try {
    window.localStorage.setItem(CO_CREATION_PICK_STORAGE_KEY, optionId);
  } catch {
    // 저장소를 쓸 수 없으면 이번 화면에서만 표시한다.
  }
}

export function CutsFandomCoCreationBar() {
  const t = useBilingual("cuts.co-creation");
  const [pickedId, setPickedId] = useState<string | null>(readStoredPick);

  const handlePick = (optionId: string) => {
    setPickedId(optionId);
    writeStoredPick(optionId);
  };

  return (
    <section
      aria-labelledby="cuts-co-creation-title"
      className="mt-2 flex flex-col gap-3 rounded-xl border border-line bg-panel p-3.5 text-xs text-fg break-keep [overflow-wrap:break-word] sm:p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="cuts-co-creation-title" className="text-sm font-semibold leading-[1.4] tracking-[-0.01em] text-fg">
          {t("다음에 보고 싶은 연출 고르기", "Pick what you'd like to see next")}
        </h2>
        <p className="leading-[1.5] text-fg-3">
          {t(
            "다른 독자의 선택은 아직 모으지 않아요. 고른 것은 이 기기에만 기억해요.",
            "We don't collect other readers' picks yet. Your pick is saved on this device only.",
          )}
        </p>
      </div>

      <div role="group" aria-labelledby="cuts-co-creation-title" className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {CO_CREATION_OPTIONS.map((option) => {
          const selected = pickedId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={selected}
              onClick={() => handlePick(option.id)}
              className={`flex min-h-11 flex-col gap-1 rounded-lg border p-3 text-left transition-colors duration-150 ${
                selected ? "border-accent bg-accent-soft" : "border-line bg-card hover:bg-raised"
              }`}
            >
              <span className="inline-flex items-start gap-1.5 font-medium leading-[1.4] tracking-[-0.01em] text-fg">
                {selected ? (
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-accent" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Circle className="mt-0.5 size-3.5 shrink-0 text-fg-3" strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{t(option.ko, option.en)}</span>
              </span>
              {selected ? (
                <span className="pl-5 text-[11px] font-medium text-accent">{t("골랐어요", "Picked")}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2.5 border-t border-line/60 pt-2.5 leading-[1.6] tracking-[-0.01em] text-fg-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <span>
          {t(
            "판권·영상화 제안은 스튜디오의 IP 확장 화면에서 따로 기록해요.",
            "Rights and adaptation inquiries are recorded separately on the studio's IP page.",
          )}
        </span>
        <Link
          href="/studio/growth-ip#rights"
          className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 font-medium text-fg transition-colors duration-150 hover:border-accent hover:text-accent sm:w-auto"
        >
          <Scale className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
          {/* 목적지는 성장·IP 확장의 판권 제안 기록(#rights)이다. 3컷 파일럿을 만드는 기능은 거기 없으므로 하는 일대로 부른다. */}
          {t("판권 제안 기록 열기", "Open rights inquiries")}
        </Link>
      </div>
    </section>
  );
}
