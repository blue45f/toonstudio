import { ChevronDown, Download, HardDrive, MonitorDown, Music, PenLine, RefreshCw, Wifi, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { LoadingState } from "@/shared/components/LoadingState";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { openPwaInstallShowcase } from "./pwa-install-showcase-schedule";
import { usePwaOfflineReadiness } from "./usePwaOfflineReadiness";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("pwa-offline-page", ko, en);

const OFFLINE_FEATURES = [
  {
    icon: PenLine,
    ko: "오프라인 드로잉",
    en: "Offline drawing",
    koDescription: "긴급 드로잉 보드에서 바로 그릴 수 있어요.",
    enDescription: "Sketch right away on the emergency drawing board.",
  },
  {
    icon: HardDrive,
    ko: "기기에 작업 보관",
    en: "Work stored on this device",
    koDescription: "브라우저에 저장한 작업을 다시 열 수 있어요. 중요한 작업은 파일로도 백업해 주세요.",
    enDescription: "Reopen work saved in this browser. Keep a file backup of important work.",
  },
  {
    icon: RefreshCw,
    ko: "다시 연결한 뒤 확인",
    en: "Check after reconnecting",
    koDescription: "연결이 돌아오면 저장 상태와 필요한 동기화를 확인해 주세요.",
    enDescription: "When the connection returns, check the save status and any required sync.",
  },
] as const;

async function listOwnedCaches(): Promise<Array<{ name: string; entries: number }>> {
  try {
    if (!("caches" in window)) return [];
    const keys = await caches.keys();
    const owned = keys.filter(
      (key) =>
        key.startsWith("toonstudio-sw-")
        || key.startsWith("toonstudio-pwa-")
        || key.startsWith("toonstudio-covers-"),
    );
    const result: Array<{ name: string; entries: number }> = [];
    for (const key of owned.slice(0, 8)) {
      try {
        result.push({ name: key, entries: (await (await caches.open(key)).keys()).length });
      } catch {
        result.push({ name: key, entries: -1 });
      }
    }
    return result;
  } catch {
    return [];
  }
}

function shortCacheName(name: string): string {
  return name.replace(/^toonstudio-(sw|pwa|covers)-/, "").slice(0, 28) || name;
}

/** 저장이 끝났으면 찬 점, 일부면 반만 찬 점, 없으면 빈 점. */
function ReadinessMark({ state }: { readonly state: string }) {
  const fill = state === "ready" ? "bg-good border-good"
    : state === "partial" || state === "preparing" ? "border-good bg-[linear-gradient(90deg,var(--color-good)_50%,transparent_50%)]"
      : state === "failed" ? "border-bad" : "border-line-strong";
  return <span aria-hidden="true" className={`size-3.5 shrink-0 rounded-full border-2 ${fill}`} />;
}

function Fold({ icon: Icon, title, label, mark, children }: {
  readonly icon: LucideIcon;
  readonly title: string;
  /** 화면 읽기에 들려줄 구역 이름. */
  readonly label: string;
  readonly mark?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={label}>
      <details className="group rounded-2xl border border-line bg-card">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 text-base font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <Icon size={20} aria-hidden="true" className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1">{title}</span>
          {mark}
          <ChevronDown size={18} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line p-4">{children}</div>
      </details>
    </section>
  );
}

export function PwaOfflinePage() {
  useBilingualI18nRevision();
  useDocumentTitle(bi("오프라인 안내 · ToonStudio", "Offline guide · ToonStudio"));
  const { readiness, cachedResources } = usePwaOfflineReadiness();
  const [cachesInfo, setCachesInfo] = useState<Array<{ name: string; entries: number }>>([]);
  const [cachesChecked, setCachesChecked] = useState(false);
  const [online, setOnline] = useState(
    () => typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listOwnedCaches().then((info) => {
      if (!cancelled) {
        setCachesInfo(info);
        setCachesChecked(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRetry = useCallback(() => {
    window.location.reload();
  }, []);

  const readinessLabel =
    readiness === "ready"
      ? bi("오프라인 준비 완료", "Ready for offline")
      : readiness === "preparing"
        ? bi("오프라인 팩 준비 중…", "Preparing offline pack…")
        : readiness === "partial"
          ? bi("일부 콘텐츠 오프라인 가능", "Some content available offline")
          : readiness === "empty"
            ? bi("저장된 오프라인 콘텐츠가 없어요", "No offline content saved yet")
            : readiness === "failed"
            ? bi("오프라인 팩 준비에 실패했어요", "Couldn't prepare the offline pack")
            : readiness === "unsupported"
              ? bi("이 브라우저는 오프라인 팩을 지원하지 않아요", "This browser doesn't support the offline pack")
              : bi("오프라인 팩 상태 확인 중…", "Checking offline pack…");

  return (
    <section
      className="mx-auto w-full max-w-3xl px-4 pb-16 pt-6 [word-break:keep-all]"
      aria-labelledby="pwa-offline-title"
      data-connection={online ? "online" : "offline"}
    >
      <SceneHead
        scene={online ? "sunset" : "tent"}
        title={online ? bi("연결이 돌아왔어요", "You're back online") : bi("오프라인이에요", "You're offline")}
        titleId="pwa-offline-title"
        action={{ label: bi("그리기 계속", "Keep drawing"), icon: PenLine, href: "/offline-draw/" }}
        moreLabel={bi("더보기", "More")}
        more={[
          { label: online ? bi("다시 시도", "Try again") : bi("연결 확인", "Check connection"), icon: RefreshCw, onSelect: handleRetry },
          online
            ? { id: "pack", label: bi("오프라인 팩 준비", "Prepare the offline pack"), icon: Download, href: "/studio" }
            : { id: "pack", label: bi("오프라인 팩 준비는 연결 후에", "Prepare the offline pack once connected"), icon: Download, disabled: true },
          { id: "install", label: bi("앱으로 설치", "Install the app"), icon: MonitorDown, opensPanel: true, onSelect: openPwaInstallShowcase },
        ]}
      />

      <p className="sr-only" role="status" aria-live="polite" data-readiness={readiness}>
        {readinessLabel}
        {cachedResources !== null ? ` ${bi(`캐시된 리소스 ${cachedResources}개`, `${cachedResources} cached resources`)}` : null}
      </p>

      <div className="mt-6 grid gap-3">
        <Fold
          icon={online ? Wifi : WifiOff}
          title={bi("이 기기에 저장된 것", "Saved on this device")}
          mark={<ReadinessMark state={readiness} />}
          label={bi("오프라인 저장소", "Offline storage")}
        >
          <p className="m-0 flex items-center gap-2 text-sm font-semibold text-fg">
            <ReadinessMark state={readiness} />
            {readinessLabel}
          </p>
          {readiness === "unknown" || readiness === "checking" ? (
            <LoadingState variant="pulse" label={bi("오프라인 팩 상태 확인 중", "Checking offline pack status")} />
          ) : null}
          {cachedResources !== null ? (
            <p className="m-0 mt-2 text-sm text-fg-2">{bi(`캐시된 리소스 ${cachedResources}개`, `${cachedResources} cached resources`)}</p>
          ) : null}
          {cachesChecked && cachesInfo.length === 0 ? (
            <p className="m-0 mt-2 text-sm leading-6 text-fg-2">
              {bi(
                "아직 기기에 저장된 콘텐츠가 없어요. 온라인에서 스튜디오를 한 번 열면 자주 쓰는 화면이 기기에 저장돼요.",
                "Nothing is saved on this device yet. Open the studio once while online and the screens you use most will be saved here.",
              )}
            </p>
          ) : null}
          {cachesInfo.length > 0 ? (
            <ul className="m-0 mt-3 grid list-none gap-2 p-0 text-sm">
              {cachesInfo.map((cache) => (
                <li key={cache.name} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate text-fg">{shortCacheName(cache.name)}</span>
                  <span className="shrink-0 tabular-nums text-fg-2">
                    {cache.entries >= 0 ? bi(`${cache.entries}개`, `${cache.entries} items`) : bi("확인 불가", "unknown")}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </Fold>

        <Fold icon={PenLine} title={bi("오프라인에서 되는 것", "What works offline")} label={bi("오프라인에서 할 수 있는 것", "What you can do offline")}>
          <ul className="m-0 grid list-none gap-4 p-0">
            {OFFLINE_FEATURES.map((feature) => (
              <li key={feature.ko} className="flex gap-3">
                <feature.icon size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
                <span className="min-w-0 text-sm leading-6 text-fg-2">
                  <strong className="block text-fg">{bi(feature.ko, feature.en)}</strong>
                  <span>{bi(feature.koDescription, feature.enDescription)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Fold>

        <Fold icon={Music} title={bi("음악", "Music")} label={bi("음악 설정", "Music settings")}>
          <div id="workspace-audio-dock" className="flex min-h-11 items-center" />
        </Fold>
      </div>
    </section>
  );
}
