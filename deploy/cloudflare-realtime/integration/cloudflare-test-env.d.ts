/// <reference types="@cloudflare/vitest-plugin/types" />

declare namespace Cloudflare {
  interface Env {
    readonly REALTIME_ROOMS: DurableObjectNamespace;
    readonly REALTIME_ACTORS: DurableObjectNamespace;
    readonly REALTIME_TICKET_SECRET: string;
    readonly REALTIME_CONTROL_SECRET: string;
    readonly REALTIME_TICKET_ISSUER: string;
    readonly REALTIME_TICKET_AUDIENCE: string;
    readonly REALTIME_ALLOWED_ORIGINS?: string;
  }
}
