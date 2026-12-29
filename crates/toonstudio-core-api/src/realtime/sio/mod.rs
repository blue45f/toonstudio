#![forbid(unsafe_code)]
//! Engine.IO v4 / Socket.IO v5 서버 서브모듈.

pub mod acoustic_binding;
pub mod crdt_node_load;
pub mod crdt_protocol;
pub mod crdt_state;
pub mod eio;
pub mod gesture_preview;
pub mod lock_leases;
pub mod packet;
pub mod pg17_adapters;
pub(crate) mod pg17_crdt_db_admission;
pub mod pg17_crdt_guards;
pub mod pg17_crdt_raster_guards;
mod pg17_crdt_raster_schema;
mod pg17_crdt_reader_caps;
pub mod pg17_crdt_root_schema;
pub(crate) mod pg17_crdt_scoped_authoring;
mod pg17_crdt_scoped_decode;
mod pg17_crdt_scoped_projection;
pub(crate) mod pg17_crdt_scoped_write;
pub mod pg17_crdt_shared3d_guards;
pub mod pg17_crdt_store;
mod pg17_crdt_store_scoped;
mod pg_pubsub_bridge;
pub mod project_space;
pub mod room_types;
pub mod screen_share;
pub mod screen_voice;
pub mod server;
mod server_crdt;
pub mod sink;
pub mod transport;

#[cfg(test)]
mod pg17_crdt_deletion_ack_tests;
#[cfg(test)]
mod pg17_crdt_guards_tests;
#[cfg(test)]
mod pg17_crdt_scoped_write_tests;
#[cfg(test)]
mod pg17_crdt_raster_guards_tests;
#[cfg(test)]
mod room_crdt_lock_tests;
#[cfg(test)]
mod room_events_tests;
#[cfg(test)]
mod room_events_voice_space_tests;
