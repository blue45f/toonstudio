//! ToonStudio 순수 Rust 네이티브 Core HTTP/1.1 API 서버 크레이트 (`toonstudio_core_api`).

#![forbid(unsafe_code)]

pub use toonstudio_crypto_tls::aes_gcm;
mod api_error_responses;
pub mod catalog_episodes;
pub mod catalog_intern;
pub mod catalog_query_cache;
pub mod catalog_store;
pub mod config;
pub use toonstudio_crypto_tls::crypto;
pub use toonstudio_db_ops as db_ops;
pub mod fortune_zodiac;
pub use toonstudio_media_codecs::gzip_inflate;
pub mod http_metrics;
pub mod http_server;
mod http_server_read;
mod http_server_write;
pub mod http_types;
pub mod operation_policy_logic;
pub use toonstudio_outbound_http as outbound_http;
pub mod pg_read;
pub mod pg_read_queries;
pub mod pg_rw;
pub use toonstudio_crypto_tls::pg_tls;
mod pg_write;
pub mod realtime;
pub mod routes;
pub mod rust_db_adapter;
pub mod rust_db_community_ops;
pub mod rust_db_domains;
pub mod rust_db_graph_sync;
pub mod rust_db_hydration;
pub mod rust_db_uploads;
pub mod security_middleware;
pub mod storage;
pub mod storage_community_ops;
pub mod storage_domain_types;
pub mod storage_graph;
pub mod storage_graph_recovery;
pub mod storage_inner;
pub mod storage_me;
pub mod storage_reviews;
pub mod storage_types;
pub mod storage_uploads;

use std::net::TcpListener;
use std::sync::Arc;

use config::ServerConfig;
use http_server::{serve_blocking, start_server, ServerHandle};
use outbound_http::OutboundHttpClient;
use routes::CoreState;
use storage::CoreStorage;

pub struct CoreApiApp {
    state: Arc<CoreState>,
}

impl CoreApiApp {
    pub fn try_new(config: ServerConfig) -> Result<Self, String> {
        Ok(Self {
            state: Arc::new(CoreState::try_new(config)?),
        })
    }

    pub fn new(config: ServerConfig) -> Self {
        Self {
            state: Arc::new(CoreState::new(config)),
        }
    }

    pub fn try_with_storage(
        config: ServerConfig,
        storage: Arc<dyn CoreStorage>,
        rust_db_backend: impl Into<String>,
    ) -> Result<Self, String> {
        Ok(Self {
            state: Arc::new(CoreState::try_with_storage(
                config,
                storage,
                rust_db_backend,
            )?),
        })
    }

    pub fn with_storage(
        config: ServerConfig,
        storage: Arc<dyn CoreStorage>,
        rust_db_backend: impl Into<String>,
    ) -> Self {
        Self {
            state: Arc::new(CoreState::with_storage(config, storage, rust_db_backend)),
        }
    }

    pub fn with_outbound(config: ServerConfig, outbound: Arc<dyn OutboundHttpClient>) -> Self {
        Self {
            state: Arc::new(CoreState::new(config).with_outbound(outbound)),
        }
    }

    pub fn state(&self) -> &Arc<CoreState> {
        &self.state
    }

    pub fn spawn_ephemeral(&self) -> std::io::Result<ServerHandle> {
        start_server("127.0.0.1:0", Arc::clone(&self.state))
    }

    pub fn spawn_on(&self, bind_addr: &str) -> std::io::Result<ServerHandle> {
        start_server(bind_addr, Arc::clone(&self.state))
    }

    pub fn serve_listener(&self, listener: TcpListener) -> std::io::Result<()> {
        serve_blocking(listener, Arc::clone(&self.state))
    }
}
