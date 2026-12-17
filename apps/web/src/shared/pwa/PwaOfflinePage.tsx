import { CloudOff, Download, PenLine, RefreshCw, Smartphone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { LoadingState } from "@/shared/components/LoadingState";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { openPwaInstallShowcase } from "./pwa-install-showcase-schedule";
import { usePwaOfflineReadiness } from "./usePwaOfflineReadiness";

import "./pwa-offline.css";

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
    icon: Download,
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

export function PwaOfflinePage() {
  useBilingualI18nRevision();
  useDocumentTitle(bi("오프라인 안내 · ToonStudio", "Offline guide · ToonStudio"));
  const { readiness, cachedResources, prepare } = usePwaOfflineReadiness();
  const [cachesInfo, setCachesInfo] = useState<Array<{ name: string; entries: number }>>([]);
  const [cachesChecked, setCachesChecked] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [prepareFailed, setPrepareFailed] = useState(false);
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

  const handlePrepare = useCallback(async () => {
    setPreparing(true);
    setPrepareFailed(false);
    try {
      // prepare()는 스튜디오 경로에서만 동작한다 — 이 페이지에서는 false가 돌아오므로
      // 성공한 것처럼 끝내지 않고 준비할 수 없음을 명시한다.
      const ok = await prepare();
      if (!ok) setPrepareFailed(true);
    } finally {
      setPreparing(false);
      setCachesInfo(await listOwnedCaches());
      setCachesChecked(true);
    }
  }, [prepare]);

  const readinessLabel =
    readiness === "ready"
      ? bi("오프라인 준비 완료", "Ready for offline")
      : readiness === "preparing" || preparing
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

  const more: MoreItem[] = [
    { id: "prepare", label: bi("오프라인 팩 준비", "Prepare offline pack"), icon: Download, onSelect: () => void handlePrepare(), disabled: preparing || readiness === "preparing" },
    { id: "install", label: bi("앱으로 설치", "Install the app"), icon: Smartphone, onSelect: openPwaInstallShowcase },
  ];

  return (
    <section className="pwa-offline" aria-labelledby="pwa-offline-title">
      <SceneHead
        scene="storm"
        size="hero"
        title={bi("오프라인", "Offline")}
        titleId="pwa-offline-title"
        action={{ label: bi("이어 그리기", "Keep drawing"), href: "/offline-draw/", icon: PenLine }}
        more={more}
        moreLabel={bi("더보기", "More")}
      >
        <button type="button" className="pwa-offline__retry" onClick={handleRetry}>
          <RefreshCw size={18} aria-hidden="true" />
          {online ? bi("다시 시도", "Retry") : bi("연결 확인", "Check")}
        </button>
      </SceneHead>

      <div className="pwa-offline__body">
        <div
          className="pwa-offline__readiness"
          role="status"
          aria-live="polite"
          data-readiness={readiness}
        >
          <CloudOff size={16} aria-hidden="true" />
          <span>{readinessLabel}</span>
          {readiness === "unknown" || readiness === "checking" || preparing ? (
            <LoadingState
              variant="pulse"
              label={bi("오프라인 팩 상태 확인 중", "Checking offline pack status")}
            />
          ) : null}
          {cachedResources !== null && (
            <strong>
              {bi(`캐시된 리소스 ${cachedResources}개`, `${cachedResources} cached resources`)}
            </strong>
          )}
        </div>

        {prepareFailed ? (
          <ErrorState
            title={bi(
              "지금 이 화면에서는 오프라인 팩을 준비할 수 없어요",
              "The offline pack can't be prepared from this screen",
            )}
            message={bi(
              "연결이 돌아오면 스튜디오에서 준비해 주세요.",
              "Once you're back online, prepare it from the studio.",
            )}
          />
        ) : null}

        <ul className="pwa-offline__can" aria-label={bi("오프라인에서 할 수 있는 것", "What you can do offline")}>
          {OFFLINE_FEATURES.map((feature) => (
            <li key={feature.ko}>
              <span className="pwa-offline__feature-icon" aria-hidden="true"><feature.icon size={20} /></span>
              <span>{bi(feature.ko, feature.en)}</span>
            </li>
          ))}
        </ul>

        <details className="pwa-offline__fold">
          <summary>{bi("자세히", "Details")}</summary>
          <ul className="pwa-offline__notes">
            {OFFLINE_FEATURES.map((feature) => (
              <li key={feature.ko}>{bi(feature.koDescription, feature.enDescription)}</li>
            ))}
          </ul>
          {cachesChecked && cachesInfo.length === 0 ? (
            <p className="pwa-offline__caches-empty">
              {bi(
                "아직 기기에 저장된 콘텐츠가 없어요. 온라인에서 스튜디오를 한 번 열면 자주 쓰는 화면이 기기에 저장돼요.",
                "Nothing is saved on this device yet. Open the studio once while online and the screens you use most will be saved here.",
              )}
            </p>
          ) : null}
          {cachesInfo.length > 0 ? (
            <ul className="pwa-offline__caches" aria-label={bi("오프라인 저장소", "Offline storage")}>
              {cachesInfo.map((cache) => (
                <li key={cache.name}>
                  <span className="pwa-offline__cache-name">{shortCacheName(cache.name)}</span>
                  <span className="pwa-offline__cache-count">
                    {cache.entries >= 0
                      ? bi(`${cache.entries}개`, `${cache.entries} items`)
                      : bi("확인 불가", "unknown")}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </details>

        <details className="pwa-offline__fold" open>
          <summary>{bi("음악 설정", "Music settings")}</summary>
          <section className="pwa-offline__music" aria-labelledby="pwa-offline-music-title">
            <h2 id="pwa-offline-music-title" className="sr-only">{bi("음악 설정", "Music settings")}</h2>
            <div id="workspace-audio-dock" className="pwa-offline__music-dock" />
          </section>
        </details>
      </div>
    </section>
  );
}
