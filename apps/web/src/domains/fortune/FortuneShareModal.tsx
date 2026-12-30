import { Download, Share2, Link2, X, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { renderFortuneShareCardPng } from "./fortune-share-card-canvas";
import { FortuneShareCard } from "./FortuneShareCard";
import { fortuneStatusText } from "./fortune-status-i18n";

import type { FortuneResult, FortuneTab } from "./FortunePage";

interface ShareCharacter {
  id: string;
  name: string;
  origin: string;
  avatarUrl: string;
}

interface FortuneShareModalProps {
  result: FortuneResult;
  character: ShareCharacter;
  tab: FortuneTab;
  onClose: () => void;
}

const TAB_LABEL: Record<FortuneTab, string> = {
  today: "오늘의 운세",
  monthly: "이달의 운세",
  yearly: "올해의 운세",
  zodiac: "별자리 운세",
  saju: "사주팔자",
  compatibility: "인연 궁합",
  tarot: "오늘의 타로",
  prescription: "독서 처방",
};

export function FortuneShareModal({
  result,
  character,
  tab,
  onClose,
}: FortuneShareModalProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dateLabel = new Date().toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const fileName = `toonstudio-fortune-${character.id}-${tab}.png`;
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/fortune`
      : "https://www.toonstudio.cloud/fortune";

  // Esc로 닫기 + 진입 시 초기 포커스 + Tab/Shift+Tab 순환 트랩 + 닫기 후 트리거 포커스 복귀
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (closeButtonRef.current ?? dialogRef.current)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"])",
        ),
      );
      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const target = triggerRef.current;
      if (target && document.contains(target)) {
        target.focus();
      }
    };
  }, []);

  async function renderPng(): Promise<string | null> {
    if (!cardRef.current) return null;
    // 외부 DOM 캡처 라이브러리 대신 Canvas 2D로 직접 그려 크로스도메인 폰트/CORS 오염을 피한다.
    return renderFortuneShareCardPng({
      result,
      character,
      tab,
      dateLabel,
      cardElement: cardRef.current,
      pixelRatio: 3,
      cacheBust: true,
    });
  }

  async function handleSave() {
    setBusy(true);
    setError(null);
    try {
      const dataUrl = await renderPng();
      if (!dataUrl) return;
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = fileName;
      a.click();
    } catch (e) {
      console.error(e);
      setError(fortuneStatusText("fortune.status.shareModal.imageSaveFailed", "이미지 저장에 실패했어요. 다시 시도해 주세요."));
    } finally {
      setBusy(false);
    }
  }

  async function handleShare() {
    setBusy(true);
    setError(null);
    try {
      const dataUrl = await renderPng();
      const nav = navigator as Navigator & {
        canShare?: (d: ShareData) => boolean;
      };
      if (dataUrl && typeof nav.share === "function") {
        const blob = await (await fetch(dataUrl)).blob();
        const file = new File([blob], fileName, { type: "image/png" });
        const data: ShareData & { files?: File[] } = {
          title: "ToonStudio 캐릭터 운세",
          text: `${character.name}가 본 나의 ${TAB_LABEL[tab]} 🔮`,
          url: shareUrl,
        };
        if (nav.canShare && nav.canShare({ files: [file] }))
          data.files = [file];
        await nav.share(data);
      } else {
        await copyLink();
      }
    } catch (e) {
      // 사용자가 공유 시트를 닫은 경우(AbortError)는 무시
      if ((e as Error)?.name !== "AbortError") {
        console.error(e);
        await copyLink();
      }
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError(fortuneStatusText("fortune.status.shareModal.linkCopyFailed", "링크 복사에 실패했어요."));
    }
  }

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-scrim/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="운세 결과 공유"
        tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full max-w-[420px] flex-col gap-4 overflow-y-auto rounded-2xl border border-line bg-panel p-4 outline-none"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-fg">운세 결과 공유</h3>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="inline-flex h-11 w-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line p-1.5 text-fg-2 transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 카드 미리보기 (이 노드를 그대로 PNG로 캡처) */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
        <div className="flex justify-start overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:justify-center" tabIndex={0} role="region" aria-label="공유 카드 미리보기">
          <FortuneShareCard
            ref={cardRef}
            result={result}
            character={character}
            tab={tab}
            dateLabel={dateLabel}
          />
        </div>

        {error && <p role="alert" className="text-center text-xs text-bad">{error}</p>}

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={busy}
            className="flex flex-col items-center gap-1 rounded-xl border border-line bg-card py-2.5 text-xs font-bold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            이미지 저장
          </button>
          <button
            type="button"
            onClick={handleShare}
            disabled={busy}
            className="flex flex-col items-center gap-1 rounded-xl bg-accent py-2.5 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2 disabled:opacity-50"
          >
            <Share2 className="h-4 w-4" />
            공유하기
          </button>
          <button
            type="button"
            onClick={copyLink}
            disabled={busy}
            className="flex flex-col items-center gap-1 rounded-xl border border-line bg-card py-2.5 text-xs font-bold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50"
          >
            {copied ? (
              <Check className="h-4 w-4 text-good" />
            ) : (
              <Link2 className="h-4 w-4" />
            )}
            {copied ? "복사됨" : "링크 복사"}
          </button>
        </div>
        {busy && (
          <p className="text-center text-xs text-fg-3">
            이미지를 만드는 중…
          </p>
        )}
      </div>
    </div>
  );
}
