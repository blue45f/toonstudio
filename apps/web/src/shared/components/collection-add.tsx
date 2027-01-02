import { FolderHeart, Check, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CollectionIcon } from "./visual-marks";
import { COLLECTION_ICON_OPTIONS } from "./visual-marks-utils";

import { MAX_COLLECTION_NAME_LENGTH } from "@/shared/lib/collection-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";

const DEFAULT_COLLECTION_ICON = COLLECTION_ICON_OPTIONS[0].value;

export function CollectionAdd({ titleId }: { titleId: string }) {
  const bt = useBilingual("collection-add");
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const collections = useApp((s) => s.collections);
  const toggle = useApp((s) => s.toggleInCollection);
  const create = useApp((s) => s.createCollection);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const inCount = hydrated
    ? collections.filter((c) => c.titleIds.includes(titleId)).length
    : 0;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition-colors",
          inCount > 0
            ? "border-accent/40 bg-accent-soft text-accent"
            : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
        )}
      >
        <FolderHeart size={16} />
        {bt("컬렉션에 담기", "Add to collection")}{inCount > 0 ? ` (${inCount})` : ""}
      </button>

      {open && (
        <>
          <button type="button" className="fixed inset-0 z-10" aria-label={bt("닫기", "Close")} onClick={() => setOpen(false)} />
          <div className="absolute left-0 right-0 top-full z-20 mt-2 rounded-xl border border-line-strong bg-panel p-2 shadow-xl shadow-[oklch(0.1_0.02_70/0.42)]">
            <div className="max-h-52 overflow-y-auto">
              {collections.map((c) => {
                const has = c.titleIds.includes(titleId);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggle(c.id, titleId)}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors hover:bg-raised"
                  >
                    <CollectionIcon value={c.emoji} size="sm" />
                    <span className="flex-1 truncate text-left text-fg-2">{c.name}</span>
                    {has && <Check size={15} className="text-accent" />}
                  </button>
                );
              })}
            </div>
            <div className="mt-1 flex items-center gap-1.5 border-t border-line pt-2">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                aria-label={bt("새 컬렉션 이름", "New collection name")}
                placeholder={bt("새 컬렉션", "New collection")}
                maxLength={MAX_COLLECTION_NAME_LENGTH}
                className="min-h-11 flex-1 rounded-lg border border-line bg-canvas px-2.5 text-sm outline-none focus:border-accent/50"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && newName.trim()) {
                    e.preventDefault();
                    const id = create(newName.trim(), DEFAULT_COLLECTION_ICON);
                    toggle(id, titleId);
                    setNewName("");
                  }
                }}
              />
              <button
                type="button"
                onClick={() => {
                  if (newName.trim()) {
                    const id = create(newName.trim(), DEFAULT_COLLECTION_ICON);
                    toggle(id, titleId);
                    setNewName("");
                  }
                }}
                className="grid min-h-11 min-w-11 place-items-center rounded-lg bg-accent text-on-accent disabled:opacity-50"
                disabled={!newName.trim()}
                aria-label={bt("새 컬렉션 만들기", "Create collection")}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
