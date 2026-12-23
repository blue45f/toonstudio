import { useState } from "react";
import type { ReactNode } from "react";

import { Trash2 } from "lucide-react";

import { TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { cn } from "@/shared/lib/utils";

import { FortuneFold } from "./FortuneFold";

// 오늘의 운세 입력 카드 — 생년월일·출생시간·성별 입력 + 저장 고지와 삭제 동선.
// 민감정보 정책 (LOW-2): 입력값은 이 기기에만 저장되며, 저장된 생년월일은
// 이 카드에서 언제든 지울 수 있다. 지우면 페이지는 재입력 상태로 돌아간다.
interface FortuneBirthProfileFieldsProps {
  birthDate: string;
  birthTime: string;
  gender: string;
  onBirthDateChange: (value: string) => void;
  onBirthTimeChange: (value: string) => void;
  onGenderChange: (value: string) => void;
  hasSavedBirthProfile: boolean;
  onClearBirthProfile: () => void;
  /** 생일 바로 아래 놓는 단추. 나머지 입력은 그 밑에 접힌다. */
  action?: ReactNode;
  tx: (source: string) => string;
}

export function FortuneBirthProfileFields({
  birthDate,
  birthTime,
  gender,
  onBirthDateChange,
  onBirthTimeChange,
  onGenderChange,
  hasSavedBirthProfile,
  onClearBirthProfile,
  action,
  tx,
}: FortuneBirthProfileFieldsProps) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="space-y-4 text-left">
      <div className="space-y-1.5">
        <label htmlFor="today-birth-date" className="text-sm font-semibold text-fg-2">{tx("생년월일 (양력)")}</label>
        <input
          id="today-birth-date"
          type="date"
          value={birthDate}
          onChange={(e) => onBirthDateChange(e.target.value)}
          className="min-h-12 w-full rounded-lg border border-line bg-card px-3 text-base text-fg focus:border-accent focus:outline-none"
        />
      </div>
      {action}
      {/* 생일을 적기 전에는 머리의 더보기에서 연다. */}
      <FortuneFold id="fortune-birth-detail" title={tx("시간·성별")} className={birthDate || birthTime || gender !== "none" ? undefined : TUCKED_FOLD}>
        <div className="space-y-1">
          <label htmlFor="today-birth-time" className="text-xs font-semibold text-fg-2">{tx("태어난 시간")}</label>
          <input
            id="today-birth-time"
            type="time"
            value={birthTime}
            onChange={(e) => onBirthTimeChange(e.target.value)}
            className="w-full rounded-lg border border-line bg-card px-3 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
          />
        </div>
      <div className="flex gap-2">
        {["none", "male", "female"].map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => onGenderChange(g)}
            className={cn(
              "min-h-11 flex-1 rounded-lg border py-2 text-xs font-semibold transition-[background-color,border-color,color,transform,opacity]",
              gender === g
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:text-fg"
            )}
          >
            {g === "none" ? "선택 안 함" : g === "male" ? "남성" : "여성"}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        <p className="text-xs leading-relaxed text-fg-3">
          {tx("입력한 생년월일·출생시간은 이 기기에만 저장돼 다음 방문에 다시 입력하지 않아도 돼요. 운세 계산도 이 기기에서만 이뤄져 서버로 보내지 않아요.")}
        </p>
        {hasSavedBirthProfile && !confirming && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-fg-3 hover:text-fg"
          >
            <Trash2 className="h-3 w-3" />
            {tx("저장된 생년월일 지우기")}
          </button>
        )}
        {hasSavedBirthProfile && confirming && (
          <div className="space-y-2">
            <p className="text-xs leading-relaxed text-fg-2">
              {tx("지우면 생년월일이 필요한 운세는 다시 입력해야 해요. 저장된 운세 기록은 그대로 남아요.")}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearBirthProfile();
                  setConfirming(false);
                }}
                className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg hover:text-accent"
              >
                {tx("지우기")}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-fg-3 hover:text-fg"
              >
                {tx("취소")}
              </button>
            </div>
          </div>
        )}
      </div>
      </FortuneFold>
    </div>
  );
}
