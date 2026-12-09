// 캐릭터별 생성 갤러리 — 이 캐릭터 시트로 프롬프트를 만든 패널(컷)들을 모아본다.
// 썸네일은 현재 계정의 기기 초안에서 읽는다. 다른 기기에서는 기록 정보만 보여준다.
import { useEffect, useMemo, useState } from "react";
import { ImageOff, UserRound } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { useApp } from "@/shared/lib/store";

import { readDirectorDeviceDraft } from "../studio-director-device-draft";
import type {
  CanonPanelUsage,
  CharacterCanonSheet,
} from "./studio-character-canon";

function formatInjectedAt(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return value;
  }
}

function UsageCard({
  usage,
  locale,
}: {
  readonly usage: CanonPanelUsage;
  readonly locale: string;
}) {
  const bt = useBilingual("canon.gallery");
  const userId = useApp((state) => state.userId);
  const authGeneration = useApp((state) => state.authGeneration);
  const sessionToken = useApp((state) => state.sessionToken);
  const scope = useMemo(() => ({ userId, authGeneration, sessionToken }), [userId, authGeneration, sessionToken]);
  const [loaded, setLoaded] = useState<{
    scope: typeof scope;
    sessionId: string;
    panelIndex: number;
    thumbnail: string | null;
  } | null>(null);
  const isCurrent = loaded?.scope === scope && loaded.sessionId === usage.sessionId && loaded.panelIndex === usage.panelIndex;
  const thumbnail = isCurrent ? loaded.thumbnail : null;

  useEffect(() => {
    let active = true;
    const accept = (thumbnail: string | null) => {
      const current = useApp.getState();
      if (active && current.userId === scope.userId && current.authGeneration === scope.authGeneration && current.sessionToken === scope.sessionToken) {
        setLoaded({ scope, sessionId: usage.sessionId, panelIndex: usage.panelIndex, thumbnail });
      }
    };
    if (!usage.sessionId || !Number.isSafeInteger(usage.panelIndex) || usage.panelIndex < 0) accept(null);
    else void readDirectorDeviceDraft(usage.sessionId, scope.userId).then(
      ({ session }) => accept(session?.scenes[usage.panelIndex]?.imageDataUrl || null),
      () => accept(null),
    );
    return () => { active = false; };
  }, [scope, usage.sessionId, usage.panelIndex]);

  return (
    <li className="overflow-hidden rounded-xl border border-line bg-card">
      <span className="block aspect-[4/3] bg-raised">
        {thumbnail ? (
          <img src={thumbnail} alt={bt("생성된 패널 이미지", "Generated panel image")} className="size-full object-cover" loading="lazy" />
        ) : (
          <span className="flex size-full flex-col items-center justify-center gap-2 p-2 text-center text-fg-3">
            <ImageOff size={20} aria-hidden />
            <span className="text-xs [word-break:keep-all]">
              {isCurrent
                ? bt("이 기기에 저장된 이미지가 없어요.", "This image is not saved on this device.")
                : bt("이미지를 불러오는 중이에요.", "Loading the image.")}
            </span>
          </span>
        )}
      </span>
      <span className="block p-2">
        <strong className="block text-xs">
          {bt("컷", "Panel")} {usage.panelIndex + 1}
        </strong>
        {usage.panelSummary ? (
          <span className="mt-0.5 block text-xs text-fg-2 [overflow-wrap:anywhere] [word-break:keep-all]">{usage.panelSummary}</span>
        ) : null}
        <span className="mt-0.5 block text-xs text-fg-3 [overflow-wrap:anywhere] [word-break:keep-all]">
          {usage.sessionLabel || usage.sessionId} · {formatInjectedAt(usage.injectedAt, locale)}
        </span>
      </span>
    </li>
  );
}

export function StudioCharacterCanonGallery({
  sheets,
  usageForCharacter,
  activeId,
  onActiveChange,
  locale,
}: {
  readonly sheets: readonly CharacterCanonSheet[];
  readonly usageForCharacter: (characterId: string) => readonly CanonPanelUsage[];
  readonly activeId: string | null;
  readonly onActiveChange: (characterId: string) => void;
  readonly locale: string;
}) {
  const bt = useBilingual("canon.gallery");

  if (sheets.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-fg-3">
        {bt("아직 등록된 캐릭터가 없어요.", "No characters registered yet.")}
      </p>
    );
  }

  const active = sheets.find((sheet) => sheet.id === activeId) ?? sheets[0]!;
  const usages = usageForCharacter(active.id);

  return (
    <div>
      <div className="mb-3 flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label={bt("캐릭터별 갤러리", "Gallery by character")}>
        {sheets.map((sheet) => (
          <button
            key={sheet.id}
            type="button"
            role="tab"
            aria-selected={sheet.id === active.id}
            onClick={() => onActiveChange(sheet.id)}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold",
              sheet.id === active.id
                ? "border-accent/60 bg-accent-soft text-fg"
                : "border-line bg-card text-fg-3 hover:text-fg",
            )}
          >
            <span className="grid size-6 place-items-center overflow-hidden rounded-full bg-raised">
              {sheet.referenceImage ? (
                <img src={sheet.referenceImage} alt="" className="size-full object-cover" />
              ) : (
                <UserRound size={12} className="text-fg-3" aria-hidden />
              )}
            </span>
            {sheet.name}
          </button>
        ))}
      </div>

      {usages.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-fg-3">
          {bt(
            "이 캐릭터로 만든 패널이 아직 없어요. AI 코믹 디렉터에서 이 캐릭터를 선택해 컷에 반영해 보세요.",
            "No panels made with this character yet. Select this character in the AI comic director and apply it to panels.",
          )}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {usages.map((usage) => (
            <UsageCard key={usage.id} usage={usage} locale={locale} />
          ))}
        </ul>
      )}
    </div>
  );
}
