import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CHARACTER_CONVERSATION_PARTICIPANT_LIMIT } from "./character-chat-conversation";
import type { CharacterChatProfile } from "./character-chat-types";

export function CharacterConversationParticipants({
  primary, available, selected, disabled, onChange,
}: {
  readonly primary: CharacterChatProfile;
  readonly available: readonly CharacterChatProfile[];
  readonly selected: readonly CharacterChatProfile[];
  readonly disabled: boolean;
  readonly onChange: (ids: readonly string[]) => void;
}) {
  const t = useBilingual("characterChat");
  return (
    <details className="border-b border-line bg-card/60 px-4 text-xs text-fg-2 [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-fg">
        {t("함께 대화할 캐릭터", "Characters in this conversation")} ({selected.length}/{CHARACTER_CONVERSATION_PARTICIPANT_LIMIT})
      </summary>
      <p className="pb-2 leading-relaxed">{t(
        "고른 캐릭터가 같은 질문에 차례로 답해요. 캐릭터 한 명마다 등록한 AI 연결을 한 번 사용해요.",
        "Selected characters answer the same question in turn. Each character uses one request to your configured AI.",
      )}</p>
      <div className="flex flex-wrap gap-x-3 pb-2">
        {[primary, ...available.filter((profile) => profile.id !== primary.id && profile.chatEnabled)].map((profile) => {
          const checked = selected.some((item) => item.id === profile.id);
          return (
            <label key={profile.id} className="flex min-h-11 min-w-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-fg">
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled || profile.id === primary.id || (!checked && selected.length >= CHARACTER_CONVERSATION_PARTICIPANT_LIMIT)}
                onChange={(event) => onChange(event.target.checked
                  ? [...selected.map((item) => item.id), profile.id]
                  : selected.filter((item) => item.id !== profile.id).map((item) => item.id))}
              />
              {profile.characterName}
            </label>
          );
        })}
      </div>
    </details>
  );
}
