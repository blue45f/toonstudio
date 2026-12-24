import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { studioSearchCopy } from "../planning/studio-command-search-copy";

import type { StudioToolHelpView } from "../studio-current-tool-help";

/** 따로 적은 길잡이가 없는 명령의 도움말. 어디에서 쓰는지와 다른 앱에서 부르는 이름을 적는다. */
export function StudioCommandWhereHelp({ help }: { readonly help: StudioToolHelpView }) {
  const bt = useBilingual("studio.commandSearch");
  // 다른 앱의 한국어 이름은 한국어 화면에서만 뜻이 있다.
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const names = [...new Set(help.aliases.map(({ term }) => term))]
    .filter((term) => term !== help.label && term !== help.labelEn && (korean || !/[가-힣]/u.test(term)));
  return (
    <section data-studio-command-where-help="true" className="space-y-5 rounded-2xl border border-line bg-card p-5 sm:p-6">
      <div>
        <h3 className="text-sm font-bold text-fg">{bt("어디에 있나요", "Where to find it")}</h3>
        <p className="mt-2 text-sm leading-6 text-fg-2">{studioSearchCopy(bt, help.location)}</p>
        {help.shortcut ? (
          <p className="text-sm leading-6 text-fg-2">
            {bt("단축키", "Keyboard shortcut")} <kbd className="rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-xs text-fg">{studioSearchCopy(bt, help.shortcut)}</kbd>
          </p>
        ) : null}
      </div>
      {names.length > 0 ? (
        <div>
          <h3 className="text-sm font-bold text-fg">{bt("다른 이름", "Also called")}</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {names.map((name) => <li key={name} className="rounded-full border border-line bg-canvas px-2.5 py-1 text-xs text-fg-2">{name}</li>)}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
