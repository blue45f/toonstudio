import type { KeyboardEvent } from "react";
import { LogIn, UserPlus } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { authFormCopy } from "./auth-form-copy";

type Mode = "login" | "signup";

interface AuthModeTabsProps {
  mode: Mode;
  panelId: string;
  onSelect: (mode: Mode) => void;
}

export function AuthModeTabs({ mode, panelId, onSelect }: AuthModeTabsProps) {
  function move(event: KeyboardEvent<HTMLButtonElement>, from: Mode) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: Mode;
    switch (event.key) {
      case "Home":
        next = "login";
        break;
      case "End":
        next = "signup";
        break;
      case "ArrowLeft":
      case "ArrowRight":
        next = from === "login" ? "signup" : "login";
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next === mode) return;
    onSelect(next);
    event.currentTarget.ownerDocument.getElementById(`${panelId}-${next}`)?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={authFormCopy("domains.auth.components.auth.modal", "ko", "로그인 방식")}
      className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-line bg-canvas/75 p-1"
    >
      {(["login", "signup"] as const).map((key) => {
        const active = mode === key;
        const Icon = key === "login" ? LogIn : UserPlus;
        return (
          <button
            key={key}
            id={`${panelId}-${key}`}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-controls={panelId}
            onClick={() => onSelect(key)}
            onKeyDown={(event) => move(event, key)}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold outline-none transition-[background-color,color,box-shadow] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
              active
                ? "bg-panel text-fg shadow-sm ring-1 ring-inset ring-line-strong"
                : "text-fg-3 hover:bg-raised/60 hover:text-fg-2"
            )}
          >
            <Icon size={16} className={active ? "shrink-0 text-accent" : "shrink-0"} aria-hidden="true" />
            {key === "login"
              ? authFormCopy("domains.auth.components.auth.modal", "ko", "로그인")
              : authFormCopy("domains.auth.components.auth.modal", "ko", "회원가입")}
          </button>
        );
      })}
    </div>
  );
}
