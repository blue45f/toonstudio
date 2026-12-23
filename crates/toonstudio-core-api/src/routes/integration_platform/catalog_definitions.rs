#![forbid(unsafe_code)]
//! 외부 연동 49개 공급자 카탈로그, 9개 분류, 14 이벤트, 14 액션, 10 레시피 템플릿 및 환경 상태 해석.

use serde_json::{json, Map, Value};

use super::{env_non_empty, EnvLookup};

pub(super) const INTEGRATION_CATEGORIES: [&str; 9] = [
    "storage",
    "work-management",
    "communication",
    "creation",
    "publishing",
    "trust",
    "data",
    "commerce",
    "developer",
];

pub(super) const INTEGRATION_EVENTS: [&str; 14] = [
    "project.created",
    "episode.created",
    "episode.approved",
    "review.requested",
    "review.completed",
    "task.assigned",
    "task.overdue",
    "asset.updated",
    "localization.ready",
    "publication.ready",
    "publication.published",
    "payment.completed",
    "license.expiring",
    "member.joined",
];

pub(super) const INTEGRATION_ACTIONS: [&str; 14] = [
    "calendar.create",
    "meeting.create",
    "file.upload",
    "task.upsert",
    "message.send",
    "translation.draft",
    "signature.request",
    "publication.package",
    "publication.publish",
    "feed.generate",
    "webhook.emit",
    "membership.sync",
    "payment.reconcile",
    "merch.create",
];

pub(super) struct RecipeTemplateDef {
    pub id: &'static str,
    pub name: &'static str,
    pub trigger: &'static str,
    pub actions: &'static [&'static str],
}

pub(super) const INTEGRATION_RECIPE_TEMPLATES: [RecipeTemplateDef; 10] = [
    RecipeTemplateDef {
        id: "episode-approval-delivery",
        name: "Episode approval delivery",
        trigger: "episode.approved",
        actions: &["file.upload", "task.upsert", "message.send"],
    },
    RecipeTemplateDef {
        id: "review-meeting",
        name: "Review meeting",
        trigger: "review.requested",
        actions: &["calendar.create", "meeting.create", "message.send"],
    },
    RecipeTemplateDef {
        id: "publication-release",
        name: "Publication release",
        trigger: "publication.ready",
        actions: &[
            "publication.package",
            "publication.publish",
            "feed.generate",
            "message.send",
        ],
    },
    RecipeTemplateDef {
        id: "localization-review",
        name: "Localization review",
        trigger: "localization.ready",
        actions: &["translation.draft", "task.upsert", "message.send"],
    },
    RecipeTemplateDef {
        id: "rights-signing",
        name: "Rights and signature",
        trigger: "episode.approved",
        actions: &["signature.request", "file.upload"],
    },
    RecipeTemplateDef {
        id: "asset-update",
        name: "External asset update",
        trigger: "asset.updated",
        actions: &["task.upsert", "message.send"],
    },
    RecipeTemplateDef {
        id: "membership-entitlement",
        name: "Membership entitlement",
        trigger: "member.joined",
        actions: &["membership.sync", "webhook.emit"],
    },
    RecipeTemplateDef {
        id: "payment-reconciliation",
        name: "Payment reconciliation",
        trigger: "payment.completed",
        actions: &["payment.reconcile", "webhook.emit"],
    },
    RecipeTemplateDef {
        id: "merch-release",
        name: "Merch release",
        trigger: "publication.published",
        actions: &["merch.create", "message.send"],
    },
    RecipeTemplateDef {
        id: "license-expiry",
        name: "License expiry warning",
        trigger: "license.expiring",
        actions: &["task.upsert", "calendar.create", "message.send"],
    },
];

pub(super) struct ProviderDef {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub summary: &'static str,
    pub capabilities: &'static [&'static str],
    pub connection_mode: &'static str,
    pub activation: &'static str,
    pub existing_path: Option<&'static str>,
    pub required_config_groups: Option<&'static [&'static [&'static str]]>,
    pub approval_note: Option<&'static str>,
}

#[allow(clippy::too_many_arguments)]
const fn pdef(
    id: &'static str,
    name: &'static str,
    category: &'static str,
    summary: &'static str,
    capabilities: &'static [&'static str],
    connection_mode: &'static str,
    activation: &'static str,
    existing_path: Option<&'static str>,
    required_config_groups: Option<&'static [&'static [&'static str]]>,
    approval_note: Option<&'static str>,
) -> ProviderDef {
    ProviderDef {
        id,
        name,
        category,
        summary,
        capabilities,
        connection_mode,
        activation,
        existing_path,
        required_config_groups,
        approval_note,
    }
}

#[rustfmt::skip]
pub(super) const INTEGRATION_PROVIDER_DEFINITIONS: [ProviderDef; 49] = [
    pdef("google-workspace", "Google Workspace", "work-management", "Calendar, Gmail draft and Drive artifact handoff.", &["calendar.write", "messages.write", "files.write"], "existing", "available", Some("/production"), Some(&[&["PRODUCTION_GOOGLE_OAUTH_CLIENT_ID"], &["PRODUCTION_GOOGLE_OAUTH_CLIENT_SECRET"], &["PRODUCTION_INTEGRATION_ENCRYPTION_KEY"]]), None),
    pdef("google-drive", "Google Drive", "storage", "User-owned project backup and resumable file handoff.", &["files.read", "files.write"], "existing", "available", Some("/settings"), Some(&[&["GOOGLE_DRIVE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_ID"], &["GOOGLE_DRIVE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_CLIENT_SECRET"]]), None),
    pdef("dropbox", "Dropbox", "storage", "App-folder project backup with revision-safe conflict detection.", &["files.read", "files.write"], "existing", "available", Some("/settings"), Some(&[&["DROPBOX_OAUTH_CLIENT_ID"], &["DROPBOX_OAUTH_CLIENT_SECRET"]]), None),
    pdef("onedrive", "OneDrive", "storage", "App-folder project backup with ETag conflict detection.", &["files.read", "files.write"], "existing", "available", Some("/settings"), Some(&[&["ONEDRIVE_OAUTH_CLIENT_ID"], &["ONEDRIVE_OAUTH_CLIENT_SECRET"]]), None),
    pdef("slack", "Slack", "communication", "Project alerts and actionable review notifications.", &["messages.write", "webhooks.write"], "oauth", "operator-config", None, Some(&[&["SLACK_CLIENT_ID"], &["SLACK_CLIENT_SECRET"], &["SLACK_SIGNING_SECRET"]]), None),
    pdef("microsoft-teams", "Microsoft Teams", "communication", "Team alerts, review cards and workflow handoff.", &["messages.write", "webhooks.write"], "oauth", "operator-config", None, Some(&[&["MICROSOFT_TEAMS_CLIENT_ID"], &["MICROSOFT_TEAMS_CLIENT_SECRET"]]), None),
    pdef("discord", "Discord", "communication", "Production notifications through an operator-approved webhook.", &["messages.write", "webhooks.write"], "existing", "available", Some("/production"), Some(&[&["PRODUCTION_DISCORD_WEBHOOK_URL"]]), None),
    pdef("ntfy", "ntfy", "communication", "Self-hostable push-style production notifications.", &["messages.write", "webhooks.write"], "existing", "available", Some("/production"), Some(&[&["PRODUCTION_NTFY_BASE_URL"], &["PRODUCTION_NTFY_TOPIC"]]), None),
    pdef("generic-webhook", "Generic signed webhook", "developer", "HMAC-signed event delivery to n8n, Make, Zapier or private automation.", &["webhooks.write"], "existing", "available", Some("/production"), Some(&[&["PRODUCTION_GENERIC_WEBHOOK_URL"], &["PRODUCTION_GENERIC_WEBHOOK_SECRET"]]), None),
    pdef("notion", "Notion", "work-management", "Synchronize projects, episodes, tasks and review references.", &["tasks.read", "tasks.write", "webhooks.read"], "oauth", "operator-config", None, Some(&[&["NOTION_OAUTH_CLIENT_ID"], &["NOTION_OAUTH_CLIENT_SECRET"]]), None),
    pdef("linear", "Linear", "work-management", "Create and update production issues with explicit field authority.", &["tasks.read", "tasks.write", "webhooks.read"], "oauth", "operator-config", None, Some(&[&["LINEAR_CLIENT_ID"], &["LINEAR_CLIENT_SECRET"]]), None),
    pdef("jira", "Jira", "work-management", "Map episodes and production tasks into issue workflows.", &["tasks.read", "tasks.write", "webhooks.read"], "oauth", "operator-config", None, Some(&[&["JIRA_OAUTH_CLIENT_ID"], &["JIRA_OAUTH_CLIENT_SECRET"]]), None),
    pdef("trello", "Trello", "work-management", "Board and card handoff for lightweight production planning.", &["tasks.read", "tasks.write"], "api-key", "operator-config", None, Some(&[&["TRELLO_API_KEY"], &["TRELLO_API_SECRET"]]), None),
    pdef("figma", "Figma", "creation", "Import selected frames, comments, versions and design handoff artifacts.", &["design.read", "files.read", "webhooks.read"], "oauth", "operator-config", None, Some(&[&["FIGMA_CLIENT_ID"], &["FIGMA_CLIENT_SECRET"]]), None),
    pdef("canva", "Canva", "creation", "Send approved covers and campaign assets into reusable templates.", &["design.read", "design.write"], "oauth", "operator-config", None, Some(&[&["CANVA_CLIENT_ID"], &["CANVA_CLIENT_SECRET"]]), None),
    pdef("google-meet", "Google Meet", "communication", "Create review meetings and observe approved meeting artifacts.", &["calendar.write", "meetings.write"], "oauth", "operator-config", None, Some(&[&["PRODUCTION_GOOGLE_OAUTH_CLIENT_ID"], &["PRODUCTION_GOOGLE_OAUTH_CLIENT_SECRET"]]), None),
    pdef("zoom", "Zoom", "communication", "Create review meetings and receive completion events.", &["meetings.write", "webhooks.read"], "oauth", "operator-config", None, Some(&[&["ZOOM_CLIENT_ID"], &["ZOOM_CLIENT_SECRET"], &["ZOOM_WEBHOOK_SECRET_TOKEN"]]), None),
    pdef("deepl", "DeepL", "creation", "Machine-translation draft generation for localization review.", &["translate"], "api-key", "operator-config", None, Some(&[&["DEEPL_API_KEY"]]), None),
    pdef("libretranslate", "LibreTranslate", "creation", "Self-hostable translation draft generation.", &["translate"], "api-key", "operator-config", None, Some(&[&["LIBRETRANSLATE_BASE_URL"]]), None),
    pdef("youtube", "YouTube", "publishing", "Upload approved trailers and Shorts with resumable delivery.", &["publish.write"], "oauth", "operator-config", None, Some(&[&["YOUTUBE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_ID"], &["YOUTUBE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_CLIENT_SECRET"]]), None),
    pdef("tiktok", "TikTok Direct Post", "publishing", "Direct post only after provider audit and creator consent.", &["publish.write"], "oauth", "provider-approval", None, Some(&[&["TIKTOK_CLIENT_KEY"], &["TIKTOK_CLIENT_SECRET"]]), Some("TikTok Content Posting API audit and creator authorization are required.")),
    pdef("bluesky", "Bluesky", "publishing", "Publish release notes and approved promotional cards.", &["publish.write"], "api-key", "operator-config", None, Some(&[&["BLUESKY_SERVICE_URL"]]), None),
    pdef("mastodon", "Mastodon", "publishing", "Publish to an operator-selected Fediverse instance.", &["publish.write"], "api-key", "operator-config", None, Some(&[&["MASTODON_BASE_URL"]]), None),
    pdef("external-webtoon-platforms", "External webtoon platforms", "publishing", "Validated ZIP, metadata copy and operator-confirmed manual upload.", &["publish.manual"], "manual", "manual-handoff", None, None, None),
    pdef("rss-json-feed", "RSS and JSON Feed", "publishing", "Generate open subscription feeds for episodes and creator news.", &["feeds.write"], "protocol", "available", None, None, None),
    pdef("activitypub", "ActivityPub", "publishing", "Prepare public activity payloads for a future federated delivery worker.", &["feeds.write", "publish.manual"], "protocol", "available", None, None, None),
    pdef("documenso", "Documenso", "trust", "Self-hosted signature envelopes with explicit hosted-service opt-in.", &["sign.write"], "existing", "available", Some("/production"), Some(&[&["DOCUMENSO_BASE_URL"], &["DOCUMENSO_API_TOKEN"]]), None),
    pdef("c2pa", "C2PA credential signer", "trust", "Sign and verify provenance credentials without mislabeling local hashes.", &["sign.write", "provenance.verify"], "api-key", "operator-config", None, Some(&[&["C2PA_SIGNER_BASE_URL"], &["C2PA_SIGNER_TOKEN"]]), None),
    pdef("naver-datalab", "Naver DataLab", "data", "Read dated search-interest signals as a separate insight axis.", &["trends.read"], "api-key", "operator-config", None, Some(&[&["NAVER_CLIENT_ID"], &["NAVER_CLIENT_SECRET"]]), None),
    pdef("wikidata", "Wikidata", "data", "Resolve public adaptation and creator metadata with source attribution.", &["trends.read"], "protocol", "available", None, None, None),
    pdef("google-books", "Google Books", "data", "Resolve public book and source-novel metadata.", &["trends.read"], "existing", "available", None, None, None),
    pdef("openverse", "Openverse", "creation", "Search openly licensed image and audio references.", &["assets.search", "assets.import"], "existing", "available", Some("/research/assets"), None, None),
    pdef("pexels", "Pexels", "creation", "Search photo references with provider attribution.", &["assets.search", "assets.import"], "api-key", "operator-config", None, Some(&[&["PEXELS_API_KEY"]]), None),
    pdef("pixabay", "Pixabay", "creation", "Search image references with provider attribution.", &["assets.search", "assets.import"], "api-key", "operator-config", None, Some(&[&["PIXABAY_API_KEY"]]), None),
    pdef("poly-haven", "Poly Haven", "creation", "Discover CC0 HDRIs, textures and 3D assets.", &["assets.search", "assets.import"], "protocol", "available", Some("/research/assets"), None, None),
    pdef("fab", "Fab", "creation", "Provider-linked 3D asset discovery with license snapshots.", &["assets.search", "assets.import"], "oauth", "operator-config", None, Some(&[&["FAB_CLIENT_ID"], &["FAB_CLIENT_SECRET"]]), None),
    pdef("sketchfab", "Sketchfab", "creation", "Provider-linked 3D discovery and source-preserving import.", &["assets.search", "assets.import"], "oauth", "operator-config", None, Some(&[&["SKETCHFAB_CLIENT_ID"], &["SKETCHFAB_CLIENT_SECRET"]]), None),
    pdef("vroid-hub", "VRoid Hub", "creation", "Discover creator-authorized character models and usage conditions.", &["assets.search", "assets.import"], "oauth", "operator-config", None, Some(&[&["VROID_HUB_CLIENT_ID"], &["VROID_HUB_CLIENT_SECRET"]]), None),
    pdef("blenderkit", "BlenderKit", "creation", "Discover Blender-ready assets through an explicit user account.", &["assets.search", "assets.import"], "api-key", "operator-config", None, Some(&[&["BLENDERKIT_API_KEY"]]), None),
    pdef("patreon", "Patreon", "commerce", "Synchronize supporter tier eligibility without copying unnecessary profile data.", &["identity.read", "membership.read", "webhooks.read"], "oauth", "operator-config", None, Some(&[&["PATREON_CLIENT_ID"], &["PATREON_CLIENT_SECRET"], &["PATREON_WEBHOOK_SECRET"]]), None),
    pdef("ko-fi", "Ko-fi", "commerce", "Receive supporter eligibility events and benefit receipts.", &["membership.read", "webhooks.read"], "webhook", "operator-config", None, Some(&[&["KOFI_WEBHOOK_TOKEN"]]), None),
    pdef("buy-me-a-coffee", "Buy Me a Coffee", "commerce", "Receive supporter events with minimal retained identity.", &["membership.read", "webhooks.read"], "webhook", "operator-config", None, Some(&[&["BUYMEACOFFEE_WEBHOOK_SECRET"]]), None),
    pdef("toss-payments", "Toss Payments", "commerce", "Test-first domestic checkout confirmation with live kill switches.", &["payments.write"], "existing", "available", Some("/production"), Some(&[&["TOSS_PAYMENTS_SECRET_KEY"]]), None),
    pdef("portone", "PortOne", "commerce", "Domestic payment orchestration after order and refund ledgers are authoritative.", &["payments.write"], "api-key", "operator-config", None, Some(&[&["PORTONE_API_SECRET"]]), None),
    pdef("stripe-connect", "Stripe Connect", "commerce", "Connected-account payments and payouts with reconciliation receipts.", &["payments.write", "payouts.write", "webhooks.read"], "oauth", "operator-config", None, Some(&[&["STRIPE_SECRET_KEY"], &["STRIPE_WEBHOOK_SECRET"]]), None),
    pdef("printful", "Printful", "commerce", "Create print-on-demand products from approved artwork.", &["merch.write", "webhooks.read"], "api-key", "operator-config", None, Some(&[&["PRINTFUL_API_TOKEN"]]), None),
    pdef("gelato", "Gelato", "commerce", "Create and track print-on-demand fulfillment orders.", &["merch.write", "webhooks.read"], "api-key", "operator-config", None, Some(&[&["GELATO_API_KEY"]]), None),
    pdef("developer-api", "Developer REST API", "developer", "Expose scoped public and user-authorized platform capabilities.", &["api.expose", "webhooks.write"], "protocol", "available", Some("/developers"), None, None),
    pdef("mcp", "MCP server", "developer", "Expose reviewed tools with per-operation user approval boundaries.", &["api.expose"], "protocol", "available", Some("/developers"), None, None),
];

pub(super) struct ResolvedProvider {
    pub def: &'static ProviderDef,
    pub configured: bool,
    pub executable: bool,
    pub status: &'static str,
    pub status_reason: &'static str,
}

impl ResolvedProvider {
    pub(super) fn to_json(&self) -> Value {
        let mut obj = Map::new();
        obj.insert("id".into(), json!(self.def.id));
        obj.insert("name".into(), json!(self.def.name));
        obj.insert("category".into(), json!(self.def.category));
        obj.insert("summary".into(), json!(self.def.summary));
        obj.insert("capabilities".into(), json!(self.def.capabilities));
        obj.insert("connectionMode".into(), json!(self.def.connection_mode));
        obj.insert("activation".into(), json!(self.def.activation));
        if let Some(path) = self.def.existing_path {
            obj.insert("existingPath".into(), json!(path));
        }
        if let Some(groups) = self.def.required_config_groups {
            obj.insert("requiredConfigGroups".into(), json!(groups));
        }
        if let Some(note) = self.def.approval_note {
            obj.insert("approvalNote".into(), json!(note));
        }
        obj.insert("configured".into(), json!(self.configured));
        obj.insert("executable".into(), json!(self.executable));
        obj.insert("status".into(), json!(self.status));
        obj.insert("statusReason".into(), json!(self.status_reason));
        Value::Object(obj)
    }
}

fn is_provider_configured(def: &ProviderDef, env: EnvLookup<'_>) -> bool {
    let Some(groups) = def.required_config_groups else {
        return def.activation != "operator-config";
    };
    if groups.is_empty() {
        return def.activation != "operator-config";
    }
    groups
        .iter()
        .all(|group| group.iter().any(|key| env_non_empty(env, key).is_some()))
}

pub(super) fn resolve_provider_catalog(env: EnvLookup<'_>) -> Vec<ResolvedProvider> {
    INTEGRATION_PROVIDER_DEFINITIONS
        .iter()
        .map(|def| {
            let configured = is_provider_configured(def, env);
            if def.activation == "manual-handoff" {
                ResolvedProvider {
                    def,
                    configured: true,
                    executable: true,
                    status: "manual",
                    status_reason: "Manual handoff is available without provider credentials.",
                }
            } else if def.activation == "provider-approval" {
                ResolvedProvider {
                    def,
                    configured,
                    executable: false,
                    status: "approval-required",
                    status_reason: def
                        .approval_note
                        .unwrap_or("Provider approval is required before activation."),
                }
            } else if !configured {
                ResolvedProvider {
                    def,
                    configured: false,
                    executable: false,
                    status: "configuration-required",
                    status_reason: "Operator credentials or endpoint configuration are not active.",
                }
            } else {
                ResolvedProvider {
                    def,
                    configured: true,
                    executable: true,
                    status: "ready",
                    status_reason:
                        "The source capability is configured or available without credentials.",
                }
            }
        })
        .collect()
}

pub(super) fn action_capability(action: &str) -> Option<&'static str> {
    match action {
        "calendar.create" => Some("calendar.write"),
        "meeting.create" => Some("meetings.write"),
        "file.upload" => Some("files.write"),
        "task.upsert" => Some("tasks.write"),
        "message.send" => Some("messages.write"),
        "translation.draft" => Some("translate"),
        "signature.request" => Some("sign.write"),
        "publication.package" => Some("publish.manual"),
        "publication.publish" => Some("publish.write"),
        "feed.generate" => Some("feeds.write"),
        "webhook.emit" => Some("webhooks.write"),
        "membership.sync" => Some("membership.read"),
        "payment.reconcile" => Some("payments.write"),
        "merch.create" => Some("merch.write"),
        _ => None,
    }
}
