import type { ComponentType } from "react";

export type RouteSilhouetteFamily =
  | "virtual-space" | "studio-home" | "learn" | "site-home" | "market" | "fortune"
  | "catalog-grid" | "catalog-rank" | "create" | "create-wizard" | "poser" | "pricing" | "community" | "editor";

/** 페이지 실루엣 스켈레톤 공용 규격: 레이아웃 골격만 token class + skeleton 유틸로 표현한다. */
const range = (n: number): readonly number[] => Array.from({ length: n }, (_, i) => i);
const S = ({ c }: { readonly c: string }) => <span className={`skeleton ${c}`} />;
const Head = ({ center = false }: { readonly center?: boolean }) => (
  <div className={center ? "flex flex-col items-center gap-3 text-center" : "flex flex-col gap-3"}>
    <S c={center ? "h-3.5 w-28" : "h-3 w-24"} /><S c="h-9 w-2/3 max-w-md" /><S c="h-4 w-1/2 max-w-sm opacity-80" />
  </div>
);
const FieldStack = () => (
  <div className="mt-4 grid gap-3">{range(4).map((i) => <div key={i} className="grid gap-2"><S c="h-3.5 w-1/3 opacity-80" /><S c="block h-9 w-full rounded-xl" /></div>)}</div>
);
const CardGrid4 = ({ aspect, count = 4 }: { readonly aspect: string; readonly count?: number }) => (
  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    {range(count).map((i) => (
      <div key={i} className="overflow-hidden rounded-xl border border-line bg-card">
        <S c={`block ${aspect} w-full rounded-none`} />
        <div className="space-y-2 p-3.5"><S c="block h-4 w-4/5" /><S c="block h-3 w-2/5 opacity-80" /></div>
      </div>
    ))}
  </div>
);

function VirtualSpaceSilhouette() {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="overflow-hidden rounded-3xl border border-line bg-panel p-4">
        <S c="block aspect-[16/10] w-full rounded-2xl" />
        <div className="mt-4 flex gap-2"><S c="h-8 w-24 rounded-full" /><S c="h-8 w-24 rounded-full opacity-80" /><S c="h-8 w-24 rounded-full opacity-60" /></div>
      </div>
      <div className="rounded-3xl border border-line bg-panel p-4">
        <S c="block h-5 w-2/3" /><S c="mt-2 block h-3.5 w-1/2 opacity-80" />
        <div className="mt-4 grid grid-cols-3 gap-2">{range(6).map((i) => <S key={i} c="block aspect-square w-full rounded-xl" />)}</div>
        <S c="mt-4 block h-11 w-full rounded-xl" /><S c="mt-2 block h-11 w-full rounded-xl opacity-80" />
      </div>
    </div>
  );
}

function StudioHomeSilhouette() {
  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-3xl border border-line bg-panel">
        <div className="grid gap-4 p-5 sm:p-7 md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
          <div className="grid content-center gap-3"><S c="h-6 w-44 rounded-full" /><S c="h-9 w-full max-w-md" /><S c="h-9 w-3/4 max-w-sm" /><S c="h-4 w-full max-w-lg opacity-80" /><S c="h-12 w-full max-w-lg rounded-xl" /></div>
          <S c="hidden min-h-56 rounded-xl md:block" />
        </div>
        <div className="grid grid-cols-2 gap-2.5 border-t border-line p-3 sm:grid-cols-3 lg:grid-cols-5">
          {range(5).map((i) => <div key={i} className="grid gap-2 rounded-xl border border-line bg-card p-2"><S c="aspect-[2/1] w-full rounded-md" /><S c="h-3.5 w-2/3" /></div>)}
        </div>
      </div>
      <div className="rounded-3xl border border-line bg-panel p-4">
        <S c="block h-5 w-40" />
        <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4">{range(4).map((i) => <S key={i} c="block aspect-[3/4] w-full rounded-xl" />)}</div>
      </div>
    </div>
  );
}

function LearnSilhouette() {
  return (
    <div>
      <div className="flex gap-2">{range(4).map((i) => <S key={i} c="h-10 w-24 rounded-xl" />)}</div>
      <S c="mt-4 block h-40 w-full rounded-3xl" />
      <div className="mt-4 grid overflow-hidden rounded-3xl border border-line bg-panel lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="grid content-center gap-3 p-6 sm:p-10">
          <S c="h-3.5 w-40" /><S c="h-10 w-full max-w-md" /><S c="h-10 w-3/4 max-w-sm" /><S c="h-4 w-full max-w-lg opacity-80" /><S c="h-4 w-2/3 max-w-md opacity-80" />
          <div className="mt-2 flex gap-2"><S c="h-11 w-36 rounded-xl" /><S c="h-11 w-36 rounded-xl opacity-80" /></div>
        </div>
        <S c="hidden min-h-64 lg:block" />
      </div>
    </div>
  );
}

function SiteHomeSilhouette() {
  return (
    <div className="grid gap-5">
      <div className="overflow-hidden rounded-[20px] border border-line bg-panel">
        <div className="grid min-h-[420px] content-end gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] lg:items-end">
          <div className="grid max-w-[680px] content-end gap-3">
            <S c="h-10 w-56" /><S c="h-4 w-72 max-w-full opacity-80" /><S c="mt-1 h-11 w-full max-w-lg" /><S c="h-11 w-2/3 max-w-sm" /><S c="h-4 w-full max-w-md opacity-80" />
            <div className="mt-2 flex gap-2"><S c="h-8 w-28 rounded-full" /><S c="h-8 w-28 rounded-full opacity-80" /></div>
            <S c="block h-[58px] w-full rounded-full" />
          </div>
          <div className="hidden rounded-2xl border border-line bg-card p-3.5 lg:block">
            <div className="flex items-center gap-2.5"><S c="size-11 shrink-0 rounded-xl" /><S c="h-4 w-1/2" /></div>
            <S c="mt-3 block h-4 w-full opacity-80" /><S c="mt-2 block h-4 w-5/6 opacity-80" /><S c="mt-3 block h-24 w-full rounded-xl opacity-90" /><S c="mt-3 block h-10 w-full rounded-xl" />
          </div>
        </div>
      </div>
      <S c="block h-12 w-full rounded-2xl" />
      <div><S c="block h-5 w-44" /><div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-6">{range(6).map((i) => <S key={i} c="block aspect-[3/4] w-full rounded-xl" />)}</div></div>
      <div><S c="block h-5 w-48" /><div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">{range(6).map((i) => <div key={i} className="overflow-hidden rounded-xl border border-line bg-card"><S c="block h-[76px] w-full rounded-none" /><S c="mx-2.5 mt-2.5 block h-3.5 w-4/5" /><S c="mx-2.5 mb-3 mt-1.5 block h-3 w-3/5 opacity-80" /></div>)}</div></div>
      <div><S c="block h-5 w-32" /><div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">{range(6).map((i) => <S key={i} c="block h-[120px] w-full rounded-[10px]" />)}</div></div>
    </div>
  );
}

function MarketSilhouette() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
        <div className="grid content-start gap-3">
          <S c="h-3.5 w-28" /><S c="h-10 w-full max-w-md" /><S c="h-10 w-1/2 max-w-xs" /><S c="h-4 w-full max-w-lg opacity-80" /><S c="mt-1 block h-12 w-full max-w-xl rounded-xl" />
          <div className="mt-1 flex items-center gap-2.5"><S c="h-11 w-32 rounded-xl" /><S c="h-8 w-36 rounded-full opacity-80" /></div>
        </div>
        <S c="hidden min-h-64 w-full rounded-3xl lg:block" />
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {range(5).map((i) => <div key={i} className="overflow-hidden rounded-xl border border-line bg-card"><S c="block aspect-[16/10] w-full rounded-none" /><S c="mx-3 my-2.5 block h-3.5 w-2/3" /></div>)}
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-3"><S c="h-5 w-36" /><S c="h-4 w-16 opacity-80" /></div>
        <div className="mt-4"><CardGrid4 aspect="aspect-video" count={8} /></div>
      </div>
    </div>
  );
}

function FortuneSilhouette() {
  return (
    <div className="grid gap-5 lg:grid-cols-[400px_minmax(0,1fr)]">
      <div className="flex flex-col gap-4 rounded-3xl border border-line bg-panel p-6">
        <div className="flex items-center gap-3"><S c="size-12 shrink-0 rounded-full" /><div className="grid flex-1 gap-2"><S c="h-4 w-2/3" /><S c="h-3 w-1/2 opacity-80" /></div></div>
        <div className="rounded-2xl rounded-tl-md border border-line bg-card px-4 py-3"><S c="block h-4 w-full" /><S c="mt-2 block h-4 w-5/6 opacity-80" /><S c="mt-2 block h-4 w-3/5 opacity-80" /></div>
        <div className="flex flex-wrap gap-2">{range(4).map((i) => <S key={i} c="h-9 w-20 rounded-full" />)}</div>
        <div className="grid gap-1.5"><S c="h-3.5 w-24" /><S c="block h-11 w-full rounded-xl" /><S c="h-3 w-3/4 opacity-80" /></div>
        <S c="mt-auto block h-12 w-full rounded-xl" />
      </div>
      <div className="flex flex-col gap-4">
        <S c="h-5 w-32" />
        <div className="grid gap-5 sm:grid-cols-2">
          {range(4).map((i) => <div key={i} className="overflow-hidden rounded-3xl border border-line bg-panel"><S c="block h-40 w-full rounded-none sm:h-44" /><div className="space-y-2 px-4 py-3.5"><S c="block h-4 w-full" /><S c="block h-4 w-2/3 opacity-80" /></div></div>)}
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-5 py-4">
          <S c="h-4 w-1/2 max-w-xs" /><div className="flex gap-2"><S c="h-9 w-20 rounded-xl" /><S c="h-9 w-20 rounded-xl opacity-80" /></div>
        </div>
      </div>
    </div>
  );
}

function CatalogGridSilhouette() {
  return (
    <div>
      <Head />
      <div className="mt-6 flex flex-wrap gap-2">{range(5).map((i) => <S key={i} c="h-9 w-24 rounded-full" />)}<S c="ml-auto h-9 w-28 rounded-full opacity-80" /></div>
      <div className="mt-6 grid grid-cols-2 gap-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {range(10).map((i) => <div key={i} className="space-y-3"><S c="block aspect-[3/4] w-full rounded-xl" /><S c="block h-4 w-3/4" /><S c="block h-3 w-1/2 opacity-80" /></div>)}
      </div>
    </div>
  );
}

function CatalogRankSilhouette() {
  return (
    <div>
      <Head />
      <div className="mt-6 rounded-2xl border border-line bg-panel p-2 sm:p-3">
        {range(8).map((i) => (
          <div key={i} className="grid grid-cols-[2.75rem_2.5rem_1fr_auto] items-center gap-3 rounded-lg border-b border-line/60 px-2 py-2.5 last:border-b-0 sm:gap-4 sm:px-3">
            <S c="h-8 w-8" /><S c="h-12 w-10" /><span className="min-w-0 space-y-2"><S c="block h-4 w-2/3" /><S c="block h-3 w-4/5 opacity-80" /></span><S c="h-8 w-14" />
          </div>
        ))}
      </div>
    </div>
  );
}

function CreateSilhouette() {
  return (
    <div className="grid gap-5">
      <Head />
      <div className="grid gap-3 md:grid-cols-2">{range(2).map((i) => <div key={i} className="overflow-hidden rounded-2xl border border-line bg-panel p-4"><S c="block h-5 w-1/2" /><S c="mt-2 block h-3.5 w-4/5 opacity-80" /><S c="mt-4 block aspect-[16/9] w-full rounded-xl" /><S c="mt-4 block h-11 w-full rounded-xl" /></div>)}</div>
      <div className="rounded-2xl border border-line bg-panel p-4"><S c="block h-5 w-32" /><div className="mt-3 grid gap-2.5 sm:grid-cols-3">{range(3).map((i) => <S key={i} c="block h-16 w-full rounded-xl" />)}</div></div>
      <div className="flex gap-2">{range(4).map((i) => <S key={i} c="h-9 flex-1 rounded-full" />)}</div>
    </div>
  );
}

function CreateWizardSilhouette() {
  return (
    <div className="grid gap-5">
      <Head />
      <div className="flex gap-2">{range(3).map((i) => <S key={i} c="h-9 w-28 rounded-full" />)}</div>
      <div className="grid gap-3 md:grid-cols-2">{range(4).map((i) => <div key={i} className="rounded-2xl border border-line bg-panel p-4"><S c="block h-5 w-1/2" /><S c="mt-2 block h-3.5 w-4/5 opacity-80" /><S c="mt-3 block h-10 w-full rounded-xl" /></div>)}</div>
      <S c="block h-12 w-full rounded-xl" />
      <div className="grid gap-3 sm:grid-cols-3">{range(6).map((i) => <S key={i} c="block aspect-[4/3] w-full rounded-xl" />)}</div>
      <div className="flex justify-end gap-2"><S c="h-11 w-28 rounded-xl opacity-80" /><S c="h-11 w-36 rounded-xl" /></div>
    </div>
  );
}

function PoserSilhouette() {
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="overflow-hidden rounded-3xl border border-line bg-panel p-4"><S c="block aspect-[16/10] w-full rounded-2xl" /><div className="mt-4 flex gap-2">{range(3).map((i) => <S key={i} c="h-9 w-24 rounded-full" />)}</div></div>
        <div className="rounded-3xl border border-line bg-panel p-4"><S c="block h-5 w-2/3" /><FieldStack /><S c="mt-4 block h-11 w-full rounded-xl" /></div>
      </div>
      <div className="mx-auto flex w-fit max-w-full flex-wrap justify-center gap-2 rounded-2xl border border-line bg-panel px-3 py-2">{range(5).map((i) => <S key={i} c="h-9 w-20 rounded-lg" />)}</div>
    </div>
  );
}

function PricingSilhouette() {
  return (
    <div className="grid gap-6">
      <Head center />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{range(4).map((i) => <div key={i} className="overflow-hidden rounded-2xl border border-line bg-panel p-4"><S c="block h-5 w-1/2" /><S c="mt-3 block h-8 w-2/3" /><S c="mt-2 block h-3.5 w-4/5 opacity-80" /><div className="mt-4 grid gap-2">{range(3).map((l) => <S key={l} c="block h-3.5 w-full opacity-80" />)}</div><S c="mt-4 block h-11 w-full rounded-xl" /></div>)}</div>
      <div className="overflow-hidden rounded-2xl border border-line bg-panel p-4"><S c="block h-5 w-40" /><div className="mt-4 grid gap-2">{range(5).map((i) => <S key={i} c="block h-9 w-full rounded-lg opacity-80" />)}</div></div>
    </div>
  );
}

function CommunitySilhouette() {
  return (
    <div className="grid gap-5">
      <Head />
      <div className="flex gap-2">{range(4).map((i) => <S key={i} c="h-10 w-24 rounded-xl" />)}</div>
      <CardGrid4 aspect="aspect-[16/10]" count={8} />
    </div>
  );
}

function EditorSilhouette() {
  return (
    <div className="grid gap-3">
      <div className="flex gap-1.5 overflow-hidden rounded-xl border border-line bg-panel px-3 py-2">{range(10).map((i) => <S key={i} c="h-8 w-16 shrink-0 rounded-lg" />)}</div>
      <div className="grid gap-3 lg:grid-cols-[3.5rem_minmax(0,1fr)_16rem]">
        <div className="hidden flex-col items-center gap-2 rounded-xl border border-line bg-panel py-3 lg:flex">{range(6).map((i) => <S key={i} c="size-9 rounded-lg" />)}</div>
        <S c="block min-h-80 w-full rounded-2xl lg:min-h-[26rem]" />
        <div className="hidden rounded-2xl border border-line bg-panel p-4 lg:block"><S c="block h-5 w-2/3" /><FieldStack /></div>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3 py-2"><S c="h-8 w-40 rounded-lg" /><S c="h-8 w-28 rounded-lg opacity-80" /></div>
    </div>
  );
}

const SILHOUETTES: Record<RouteSilhouetteFamily, ComponentType> = {
  "virtual-space": VirtualSpaceSilhouette, "studio-home": StudioHomeSilhouette, learn: LearnSilhouette,
  "site-home": SiteHomeSilhouette, market: MarketSilhouette, fortune: FortuneSilhouette,
  "catalog-grid": CatalogGridSilhouette, "catalog-rank": CatalogRankSilhouette, create: CreateSilhouette,
  "create-wizard": CreateWizardSilhouette, poser: PoserSilhouette, pricing: PricingSilhouette,
  community: CommunitySilhouette, editor: EditorSilhouette,
};

export function RouteSilhouetteSkeleton({ family, label }: { readonly family: RouteSilhouetteFamily; readonly label: string }) {
  const View = SILHOUETTES[family];
  return (
    <div data-slot="loading-state" data-variant="silhouette" data-route-silhouette={family} role="status" aria-busy="true" aria-label={label} aria-live="polite" className="skeleton-group w-full">
      <div aria-hidden="true"><View /></div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
