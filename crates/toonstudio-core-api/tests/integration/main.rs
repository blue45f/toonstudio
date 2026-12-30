#![forbid(unsafe_code)]
//! `toonstudio-core-api` 단일 통합 테스트 바이너리 진입점.

#[path = "../common/mod.rs"]
mod common;
#[path = "../graduated_support/mod.rs"]
mod graduated_support;

mod contract_replay;
mod domain_journal;
mod entrypoint_standalone_mode;
mod image_lockfile_parity;
mod integration_audit_security_regressions;
mod integration_b2b_support_messaging_domains;
mod integration_cutover_and_stateless;
mod integration_ecosystem_community_admin_market;
mod integration_education_wallet_integrations_intel;
mod integration_graduated_project_graph;
mod integration_graduated_studio_ai;
mod integration_http;
mod integration_lti_and_marketplace_cutover;
mod integration_marketplace_payment_security;
mod integration_migrated_domains;
mod integration_pg_read_and_cover;
mod integration_production_collaboration_cutover;
mod integration_realtime_and_domains;
mod integration_realtime_ws_crdt;
mod integration_rust_cutover_domains;
mod integration_standalone_cutover_parity;
mod integration_strangler_and_db;
mod integration_zero501_ai_graph_kmas;
mod rust_standalone_parity;
mod shared_rate_limit_parity;
