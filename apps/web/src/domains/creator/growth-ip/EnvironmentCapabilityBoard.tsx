// 내 기기에서 되는 것과 안 되는 것을 그림 여덟 칸으로 보여 준다. 누르면 이유와 해결 방법이 펼쳐진다.
import { Box, Camera, ChevronDown, CloudDownload, Database, Lock, PenTool, Share2, Volume2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/utils";

import type { EnvironmentCapability, EnvironmentCapabilityId } from "./environment-capabilities";
import { bi } from "./growth-ip-shared";

const MARKS: Readonly<Record<EnvironmentCapabilityId, { readonly icon: LucideIcon; readonly ko: string; readonly en: string }>> = {
  secure: { icon: Lock, ko: "보안", en: "Secure" },
  "service-worker": { icon: CloudDownload, ko: "오프라인", en: "Offline" },
  "indexed-db": { icon: Database, ko: "저장", en: "Storage" },
  pointer: { icon: PenTool, ko: "펜", en: "Pen" },
  media: { icon: Camera, ko: "카메라", en: "Camera" },
  share: { icon: Share2, ko: "공유", en: "Share" },
  webgl2: { icon: Box, ko: "3D", en: "3D" },
  speech: { icon: Volume2, ko: "음성", en: "Voice" },
};

/** 되면 찬 점, 안 되면 빈 점. 색이 없어도 모양으로 갈린다. */
export function StateDot({ on, className }: { readonly on: boolean; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("size-3.5 shrink-0 rounded-full border-2", on ? "border-good bg-good" : "border-warn bg-canvas", className)}
    />
  );
}

export function CapabilityBoard({ capabilities, open, onToggle, controls }: {
  readonly capabilities: readonly EnvironmentCapability[];
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly controls: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className="block w-full rounded-2xl border border-line bg-card p-4 text-fg transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:p-6"
    >
      <span className="grid grid-cols-4 gap-x-2 gap-y-5 sm:grid-cols-8">
        {capabilities.map((item) => {
          const mark = MARKS[item.id];
          const Icon = mark.icon;
          return (
            <span key={item.id} className="grid justify-items-center gap-2 text-sm font-semibold">
              <span className={cn("relative grid size-14 place-items-center rounded-2xl", item.supported ? "bg-good/15" : "bg-raised text-fg-2")}>
                <Icon size={26} strokeWidth={1.75} aria-hidden />
                <StateDot on={item.supported} className="absolute -right-1 -top-1" />
              </span>
              {bi(mark.ko, mark.en)}
              <span className="sr-only">{item.supported ? bi("사용 가능", "Ready") : bi("확인 필요", "Check")}</span>
            </span>
          );
        })}
      </span>
      <ChevronDown size={20} aria-hidden className={cn("mx-auto mt-3 text-fg-2 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
    </button>
  );
}
