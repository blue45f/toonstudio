import { Briefcase, Coins, Heart, Leaf } from "lucide-react";
import { motion } from "motion/react";
import type { TodayCategoryScores } from "@toonstudio/contracts/fortune";

import { cn } from "@/shared/lib/utils";

const CATEGORIES = [
  { key: "love", label: "애정운", Icon: Heart, text: "text-bad", fill: "bg-bad" },
  { key: "money", label: "금전운", Icon: Coins, text: "text-warn", fill: "bg-warn" },
  { key: "work", label: "직장운", Icon: Briefcase, text: "text-cool", fill: "bg-cool" },
  { key: "health", label: "건강운", Icon: Leaf, text: "text-good", fill: "bg-good" },
] as const;

/** 애정·금전·직장·건강 네 막대 — 오늘·월간 결과가 함께 쓴다. */
export function FortuneCategoryBars({ scores, tx, className }: {
  readonly scores: TodayCategoryScores;
  readonly tx: (source: string) => string;
  readonly className?: string;
}) {
  return (
    <ul className={cn("grid grid-cols-2 gap-x-6 gap-y-4", className)}>
      {CATEGORIES.map(({ key, label, Icon, text, fill }) => {
        const value = scores[key] ?? 0;
        return (
          <li key={key}>
            <div className="flex items-center gap-1.5 text-sm">
              <Icon aria-hidden="true" className={cn("h-4 w-4 shrink-0", text)} />
              <span className="font-semibold text-fg-2">{tx(label)}</span>
              <span className="ml-auto font-display font-bold text-fg">{value}</span>
            </div>
            {/* 너비 대신 위치를 옮긴다 — MotionConfig의 동작 줄이기는 transform만 멈춘다. */}
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/50" aria-hidden="true">
              <motion.div
                className={cn("h-full rounded-full", fill)}
                initial={{ x: "-100%" }}
                animate={{ x: `${value - 100}%` }}
                transition={{ duration: 0.9, ease: "easeOut" }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
