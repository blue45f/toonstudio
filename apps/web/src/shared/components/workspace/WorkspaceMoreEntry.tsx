import { MoreHorizontal } from "lucide-react";
import { useEffect, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "@/shared/components/scene/scene.css";

type MenuModule = typeof import("./WorkspaceMoreMenu");

/**
 * 머리의 ⋯ 단추. 단추는 처음부터 있고 메뉴 몸은 화면이 뜬 뒤에 받는다.
 * 받기 전에 누르면 받자마자 열고, 받지 못했으면 누를 때 다시 받는다.
 */
export function WorkspaceMoreEntry({ withSearch, withMusic = false }: { readonly withSearch: boolean; readonly withMusic?: boolean }) {
  const bt = useBilingual("WorkspaceMoreMenu");
  const [menu, setMenu] = useState<MenuModule | null>(null);
  const [presses, setPresses] = useState(0);

  useEffect(() => {
    let alive = true;
    import("./WorkspaceMoreMenu").then(
      (module) => { if (alive) setMenu(module); },
      () => undefined,
    );
    return () => { alive = false; };
  }, [presses]);

  if (menu) return <menu.WorkspaceMoreMenu withSearch={withSearch} withMusic={withMusic} defaultOpen={presses > 0} />;
  return (
    <button
      type="button"
      className="more-menu__trigger workspace-more-trigger"
      aria-label={bt("작업 화면 도구", "Workspace tools")}
      aria-haspopup="menu"
      aria-busy={presses > 0}
      onClick={() => setPresses((count) => count + 1)}
    >
      <MoreHorizontal size={22} aria-hidden="true" />
    </button>
  );
}
