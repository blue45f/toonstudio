import type { ClassroomConversationMessage } from "@toonstudio/contracts/classroom-conversation";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function EducationConversationMessages({ messages }: { readonly messages: readonly ClassroomConversationMessage[] }) {
  const bt = useBilingual("EducationConversationSharing");
  return <ol className="grid min-w-0 gap-3" aria-label={bt("선택한 대화 사본", "Selected conversation copy")}>
    {messages.map((message) => <li key={message.id} className="min-w-0 rounded-xl border border-line bg-panel p-3">
      <strong className="text-sm text-fg [overflow-wrap:anywhere]">{message.speaker}</strong>
      <p className="mt-1 whitespace-pre-wrap text-sm text-fg [overflow-wrap:anywhere] [word-break:keep-all]">{message.content}</p>
    </li>)}
  </ol>;
}
