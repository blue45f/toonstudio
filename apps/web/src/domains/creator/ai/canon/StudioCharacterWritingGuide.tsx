import type { CanonWritingGuide } from "@toonstudio/contracts/studio-character-canon";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioCharacterWritingGuide({ guide }: { readonly guide: CanonWritingGuide }) {
  const bt = useBilingual("canon.writingGuide");
  const groups = [
    { label: bt("말투 규칙", "Speech patterns"), lines: guide.speechEndings },
    { label: bt("참고 대사", "Example dialogue"), lines: guide.sampleLines },
    { label: bt("피할 대사·표현", "Dialogue to avoid"), lines: guide.forbiddenLines },
    { label: bt("행동·연출 참고", "Action and direction"), lines: [guide.visualDirection] },
  ];
  return (
    <section aria-label={bt("캐릭터 집필 가이드", "Character writing guide")} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3 text-sm leading-relaxed [overflow-wrap:anywhere] [word-break:keep-all]">
      <h4 className="font-semibold text-fg">{guide.label}</h4>
      <p className="text-xs text-fg-2">{bt(
        "말투와 행동을 참고하는 유형이에요. 캐릭터의 이름·외모·의상은 직접 정하고, 확정한 원고의 대사는 그대로 유지해요.",
        "Use this guide for speech and actions. Choose the character’s name, appearance, and outfit yourself, and keep approved script dialogue unchanged.",
      )}</p>
      <dl className="space-y-3">
        {groups.map((group) => (
          <div key={group.label}>
            <dt className="text-xs font-semibold text-fg-2">{group.label}</dt>
            <dd className="mt-1 space-y-1 text-fg">
              {group.lines.length > 0 ? group.lines.map((line, index) => (
                <p key={`${index}:${line}`} className="whitespace-pre-wrap">{line || bt("지정하지 않음", "Not specified")}</p>
              )) : <p>{bt("지정하지 않음", "Not specified")}</p>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
