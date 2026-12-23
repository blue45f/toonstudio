import {
  ClipboardCopy,
  ExternalLink,
  FileJson2,
  PlugZap,
  TerminalSquare,
} from "lucide-react";

import {
  buildMusicProviderHandoff,
  MUSIC_PROVIDER_CATALOG,
  MUSIC_PROVIDER_VERIFIED_AT,
  type MusicProviderCapability,
  type MusicProviderId,
} from "./studio-music-provider-catalog";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";

import type { MusicBrief } from "@toonstudio/contracts/studio-music";

interface MusicProviderToolkitProps {
  readonly brief: MusicBrief;
  readonly prompt: string;
  readonly onNotice: (message: string) => void;
  readonly onError: (message: string) => void;
}

const capabilityLabels: Record<MusicProviderCapability, string> = {
  browser: "웹 브라우저",
  api: "외부 연동",
  cli: "명령줄 도구",
  mcp: "비서 연동",
  local: "내 PC 실행",
};
const policyLabels = {
  "site-original": "사이트 원본 제작",
  "commercial-review": "상업 이용 검수",
  "license-review": "라이선스 검수",
  "draft-only": "시안 전용",
} as const;

function safeFilename(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9가-힣_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 60);
  return normalized || "untitled";
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([`${JSON.stringify(value, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
export function MusicProviderToolkit({
  brief,
  prompt,
  onNotice,
  onError,
}: MusicProviderToolkitProps) {
  const copyPrompt = async (providerName: string) => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error(subStatusText("studio.subStatus.provider.clipboardUnavailable", "이 브라우저에서는 클립보드 복사를 사용할 수 없어요."));
      }
      await navigator.clipboard.writeText(prompt);
      onNotice(subStatusText("studio.subStatus.provider.promptCopied", { provider: providerName }, "{provider}에 붙여 넣을 음악 프롬프트를 복사했어요."));
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : subStatusText("studio.subStatus.provider.copyFailed", "음악 프롬프트를 복사하지 못했어요."));
    }
  };

  const downloadHandoff = (providerId: MusicProviderId) => {
    try {
      const handoff = buildMusicProviderHandoff(providerId, brief, prompt);
      downloadJson(
        `ai-music-handoff-${providerId}-${safeFilename(brief.title)}.json`,
        handoff,
      );
      onNotice(subStatusText("studio.subStatus.provider.handoffSaved", "외부 AI 음악 생성·권리 검수용 인계 JSON을 저장했어요."));
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : subStatusText("studio.subStatus.provider.handoffFailed", "음악 인계 파일을 만들지 못했어요."));
    }
  };
  return (
    <section
      aria-label="외부 AI 음악 툴킷"
      className="grid gap-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {MUSIC_PROVIDER_CATALOG.map((provider) => (
          <div
            key={provider.id}
            className="flex min-w-0 flex-col rounded-2xl border border-line bg-canvas p-4"
            aria-label={`${provider.name} 음악 공급자`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-bold">{provider.name}</h3>
                
              </div>
              <span className="shrink-0 rounded-full border border-accent/30 bg-accent/5 px-2 py-1 text-xs font-bold text-accent">
                {policyLabels[provider.publicationPolicy]}
              </span>
            </div>

            <details className="mt-1 flex-1 text-xs text-fg-2">
              <summary className="min-h-11 cursor-pointer content-center font-semibold">어떤 도구인가요</summary>
              <p className="m-0 leading-5">{provider.freeAccess}</p>
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label={`${provider.name} 연동 방식`}>
              {provider.capabilities.map((capability) => (
                <span
                  key={capability}
                  className="rounded-md border border-line px-2 py-1 text-xs font-bold tracking-wider text-fg-2"
                >
                  {capabilityLabels[capability]}
                </span>
              ))}
            </div>

            <p className="mt-3 text-xs leading-5 text-fg-2">{provider.recommendedFor}</p>
            <p className="mt-2 text-xs leading-5 text-fg-3">{provider.rightsNote}</p>

            {provider.mcp ? (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-fg-2">
                <PlugZap size={13} aria-hidden /> 외부 계정 로그인 연동 지원
              </p>
            ) : provider.cli ? (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-fg-2">
                <TerminalSquare size={13} aria-hidden /> 터미널 도구 지원
              </p>
            ) : null}
            </details>

            <div className="mt-2 grid grid-cols-2 gap-2">
              <a
                href={provider.homeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line px-2 text-xs font-semibold hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
              >
                <ExternalLink size={14} aria-hidden /> 열기
              </a>
              <button
                type="button"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line px-2 text-xs font-semibold hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => void copyPrompt(provider.name)}
              >
                <ClipboardCopy size={14} aria-hidden /> 프롬프트
              </button>
              <button
                type="button"
                className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-accent/40 px-2 text-xs font-semibold text-accent hover:bg-accent/5 focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => downloadHandoff(provider.id)}
              >
                <FileJson2 size={14} aria-hidden /> 검수 인계 JSON
              </button>
            </div>
          </div>
        ))}
      </div>
      <details className="rounded-xl border border-line px-3 text-xs text-fg-2 [word-break:keep-all]">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">가져가기 전에 볼 것 · 정보 확인 {MUSIC_PROVIDER_VERIFIED_AT}</summary>
        <ul className="m-0 grid gap-2 pb-3 pl-4 leading-5">
          <li>외부 결과는 자동 게시하지 않으며, 생성 당시 라이선스와 원본을 확인한 뒤 작품에 연결해요.</li>
          <li><strong className="text-fg">게시 경계:</strong> 무료 크레딧이 곧 상업 이용권을 뜻하지 않아요. 시안 전용 공급자의 결과는 사이트 BGM으로 자동 승격하지 않아요.</li>
          <li><strong className="text-fg">계정·보안 경계:</strong> 외부 연동 인증은 각 서비스 로그인이나 내 PC 환경에서 진행하며, 작업 화면에 개인 키를 저장하지 않아요.</li>
        </ul>
      </details>
    </section>
  );
}
