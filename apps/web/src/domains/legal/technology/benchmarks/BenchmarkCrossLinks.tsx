import { ArrowRight } from "lucide-react";

import { BENCHMARK_CROSS_LINKS, pickBenchmarkText, type BenchmarkLocale } from "./benchmark-types";

import Link from "@/shared/navigation/router-link";

/** 다른 비교표와 기술 자료로 가는 줄 목록. */
export function BenchmarkCrossLinks({ locale }: { readonly locale: BenchmarkLocale }) {
  return (
    <ul className="grid gap-x-10 md:grid-cols-2">
      {BENCHMARK_CROSS_LINKS.map((link) => (
        <li key={link.id} className="border-b border-line">
          <Link
            href={link.path}
            data-testid={`benchmark-cross-link-${link.id}`}
            className="flex min-h-11 items-center gap-3 py-3 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-fg">{pickBenchmarkText(link.label, locale)}</span>
              <span className="block text-sm text-fg-2">
                {pickBenchmarkText(link.badge, locale)} · {pickBenchmarkText(link.description, locale)}
              </span>
            </span>
            <ArrowRight size={18} aria-hidden="true" className="shrink-0 text-fg-2" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
