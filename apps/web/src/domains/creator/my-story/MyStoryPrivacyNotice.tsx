import { ChevronDown, LockKeyhole } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/**
 * 개인 이야기 안내 — 이 기기에만 임시 저장된다는 사실과 실명을 적지 말라는 요령을 한 줄로 늘 보여 주고,
 * AI 전송 조건 같은 자세한 내용은 펼쳐서 읽는다. 질문 화면에서 실제로 개인 정보를 적으면
 * 입력칸 아래 경고가 따로 뜬다(MyStoryAskStage).
 */
export function MyStoryPrivacyNotice({ className }: {
  readonly className?: string;
}) {
  const bt = useBilingual("MyStoryPrivacy");
  return (
    <details
      aria-labelledby="my-story-privacy-title"
      className={cn(
        "group break-keep [overflow-wrap:break-word] rounded-xl border border-line bg-panel/40",
        className,
      )}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm text-fg-2 outline-none transition-colors duration-150 hover:bg-raised/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <LockKeyhole size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-fg-2" />
        <span className="min-w-0 flex-1 leading-[1.5]">
          <h2 id="my-story-privacy-title" className="inline text-sm font-semibold tracking-[-0.015em] text-fg">
            {bt("이 기기에만 저장돼요", "Saved on this device only")}
          </h2>
          <span className="text-fg-2">
            {bt(" · 실명과 연락처는 적지 마세요", " · Leave out real names and contact details")}
          </span>
        </span>
        <span className="shrink-0 text-xs font-medium text-fg-3 group-open:hidden">{bt("자세히", "Details")}</span>
        <ChevronDown size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <ul className="space-y-1.5 px-3.5 pb-3.5 pt-0.5 text-sm leading-[1.6] tracking-[-0.01em] text-fg-2">
        <li>
          {bt(
            "쓰는 중인 답변은 이 기기의 브라우저에만 임시 저장돼요. 서버로 보내지 않아요.",
            "Answers you are writing are kept only in this browser on this device. They are not sent to a server.",
          )}
        </li>
        <li>
          {bt(
            "AI로 다듬기를 직접 누를 때만, 그 순간 나레이션이 될 답변이 클라우드 AI로 전송돼요.",
            "Only when you press the AI polish button are the answers that become narration sent to the cloud AI.",
          )}
        </li>
        <li>
          {bt(
            "실명·연락처·주소·계좌번호는 적지 않는 게 안전해요. 가족이나 이웃 이야기는 이름 대신 ‘엄마’, ‘옆집 아저씨’처럼 호칭으로 적어 주세요.",
            "It is safest not to write real names, contact details, addresses or account numbers. For family or neighbors, use a title such as “Mom” or “the man next door” instead of a name.",
          )}
        </li>
      </ul>
    </details>
  );
}
