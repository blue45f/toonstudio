import { BookMarked, Compass, Gamepad2, KeyRound, ShieldAlert, ShieldCheck, Sun } from "lucide-react";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("MySpaceVaultAndRestBar", ko, en);

const LINK_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-[var(--site-control-radius)] border border-line px-3.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]";

/**
 * 작업 복구·연결 설정과 쉬어가기 목적을 구분하는 개인 공간 묶음.
 *
 * 카드로 감싸지 않고 위 구분선과 여백으로 나눈다. 채움 단추는 화면의 주 행동(이어서 작업)
 * 하나뿐이라 여기 단추는 모두 테두리형이다.
 */
export function MySpaceVaultAndRestBar() {
  useBilingualI18nRevision();

  return (
    <section
      aria-label={bi("작업 복구와 쉬어가기", "Work recovery and a break")}
      data-testid="my-space-vault-rest-bar"
      className="mt-8 grid gap-x-8 gap-y-6 border-t border-line pt-5 md:grid-cols-2"
    >
      <div className="min-w-0">
        <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
          <ShieldCheck size={15} aria-hidden="true" className="text-fg-3" />
          {bi("원고 복구와 연결 설정", "Recover work and manage connections")}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-fg-2">
          {bi(
            "작업 복구 자료와 외부 서비스 연결 설정을 확인하세요.",
            "Find recovery data for your work and manage connections to other services.",
          )}
        </p>
        <p
          data-testid="my-space-storage-scope-note"
          className="mt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]"
        >
          {bi(
            "작업 복구 자료는 스튜디오 원고·캔버스 전용이며, 별점·읽기 진도·리뷰·컬렉션 JSON 백업은 내 서재에서 따로 관리해요.",
            "Work recovery covers Studio manuscripts and canvases only; manage ratings, reading progress, reviews, and collection JSON backups separately in My Library.",
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/studio/recovery" className={LINK_CLASS}>
            <ShieldAlert size={14} aria-hidden="true" />
            {bi("작업 복구 자료", "Work recovery data")}
          </Link>
          <Link href="/library" data-testid="my-space-library-backup-link" className={LINK_CLASS}>
            <BookMarked size={14} aria-hidden="true" />
            {bi("내 서재 기록·백업", "Library records & backup")}
          </Link>
          <Link href="/settings/api-keys" className={LINK_CLASS}>
            <KeyRound size={14} aria-hidden="true" />
            {bi("외부 서비스 연결 설정", "Service connection settings")}
          </Link>
          <Link href="/sitemap" className={LINK_CLASS}>
            <Compass size={14} aria-hidden="true" />
            {bi("전체 기능", "All tools")}
          </Link>
        </div>
      </div>

      <div className="min-w-0">
        <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
          <Sun size={15} aria-hidden="true" className="text-fg-3" />
          {bi("잠깐 쉬어가기", "Take a break")}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-fg-2">
          {bi(
            "작업에서 잠시 벗어나 새로운 아이디어를 찾아보세요.",
            "Step away from your work for a moment and explore new ideas.",
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/fortune" className={LINK_CLASS}>
            <Compass size={14} aria-hidden="true" />
            {bi("창작 운세", "Creator Fortune")}
          </Link>
          <Link href="/play" className={LINK_CLASS}>
            <Gamepad2 size={14} aria-hidden="true" />
            {bi("미니 놀이터", "Playground")}
          </Link>
          <Link href="/now" className={LINK_CLASS}>
            <Sun size={14} aria-hidden="true" />
            {bi("영감 둘러보기", "Explore inspiration")}
          </Link>
        </div>
      </div>
    </section>
  );
}
