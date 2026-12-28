/// <reference types="vite/client" />
/// <reference path="./shared/types/webgpu-flag-constants.d.ts" />

import "./shared/types/vendor/pigment-libraries";

declare global {
interface ImportMetaEnv {
  // Studio live ink: auto(default) selects the low-latency Canvas2D overlay before an operation.
  // `webgpu` is an explicit measured rollout; device/pipeline failure ends as unavailable.
  readonly VITE_STUDIO_LIVE_INK_BACKEND?: "auto" | "webgpu" | "canvas2d";
  // Virtual space furniture placement: `1`/`true`/`on` lets the space read and write placements
  // through the Core API. Missing or off keeps the browser-local path exactly as it behaves now,
  // so a server outage or a rollback can never cost a user their room.
  readonly VITE_STUDIO_SPACE_SYNC?: string;
  // Percentage of locally bucketed, WebGPU-capable browsers admitted when the backend is `auto`.
  // Missing/invalid values are 0; explicit backend controls remain the pre-operation override.
  readonly VITE_STUDIO_LIVE_INK_ROLLOUT_PERCENT?: string;
  // Emergency build-time off switch. `1`, `true`, or `on` marks live ink unavailable without
  // selecting another renderer.
  readonly VITE_STUDIO_LIVE_INK_KILL_SWITCH?: string;
  // 장기 실행 Socket.IO origin. HTTP Core API와 realtime을 분리할 때 사용한다.
  readonly VITE_STUDIO_LIVE_ORIGIN?: string;
  // 로컬 Vite의 /socket.io + /studio-live 프록시를 실제 Nest 개발 서버에 연결할 때만 true.
  // 미설정이면 개발 빌드도 브라우저 로컬 협업으로 fail-closed한다.
  readonly VITE_STUDIO_LIVE_DEV_PROXY_ENABLED?: "true";
  // STUN-only WebRTC data-channel mesh for cursors/heartbeats/chat. Default on; `false` keeps
  // those envelopes on the server/Cloudflare path.
  readonly VITE_STUDIO_LIVE_P2P_ENABLED?: "false";
  // Cloudflare Durable Objects 기반 presence·댓글 invalidation·화면공유 signaling origin.
  // 경로·쿼리·인증정보 없는 정확한 HTTPS origin만 허용하며 미설정/오류 시 기존 transport를 유지한다.
  readonly VITE_STUDIO_REALTIME_ORIGIN?: string;
  // 별도 Rust 스트로크 HTTP·WebSocket과 영속 WAL을 함께 운영할 때만 활성화한다.
  readonly VITE_STUDIO_TSH1_STROKE_SYNC_ENABLED?: "true";
  // API와 Worker에 설정한 provider id가 기본값과 다를 때만 설정한다.
  readonly VITE_STUDIO_REALTIME_PROVIDER_ID?: string;
  // 선택형 WebTransport/QUIC origin (기본 비활성). UDP/443 QUIC 서버 엔드포인트를 운영하기 전에는
  // 비워 두며, 미설정·형식 오류 시 기존 WebSocket 경로를 유지한다.
  readonly VITE_STUDIO_WEBTRANSPORT_ORIGIN?: string;
  // 유효한 VITE_STUDIO_WEBTRANSPORT_ORIGIN이 있을 때만 `"true"` 또는 `"1"`로 비신뢰성 datagram 레인을 켠다.
  readonly VITE_STUDIO_WEBTRANSPORT_DATAGRAMS?: string;
  // DeskCloud 네이티브 통합(@heejun/deskcloud) — 각 desk 의 API 베이스 URL.
  // 미설정 시 해당 통합을 마운트하지 않는다(앱 무영향). 선택 VITE_*_PK 는 publishable 키
  // (pk_…, 미설정 시 'pk_demo' 폴백, 브라우저 노출 안전).
  // SurveyDesk — 인앱 피드백 설문.
  readonly VITE_SURVEYDESK_URL?: string;
  readonly VITE_SURVEYDESK_PK?: string;
  // ChangelogDesk — 'What's new' 인앱 체인지로그.
  readonly VITE_CHANGELOGDESK_URL?: string;
  readonly VITE_CHANGELOGDESK_PK?: string;
  // NotifyDesk — 인앱 알림 벨/인박스.
  readonly VITE_NOTIFYDESK_URL?: string;
  readonly VITE_NOTIFYDESK_PK?: string;
  // Public supporter checkout is fail-closed. Both values must be present at build time.
  // The URL must be an HTTPS provider-hosted checkout and must never contain secret credentials.
  readonly VITE_SUPPORTER_HOSTED_CHECKOUT_ENABLED?: "true" | "false";
  readonly VITE_SUPPORTER_HOSTED_CHECKOUT_URL?: string;
}
}
