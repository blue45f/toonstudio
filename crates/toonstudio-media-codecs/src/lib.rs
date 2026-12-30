#![forbid(unsafe_code)]
//! 순수 안전 Rust(`std` 전용, 외부 의존성 0개) 미디어 코덱 및 gzip/DEFLATE 압축·해제 크레이트.

pub mod catalog_jpeg;
pub mod catalog_transcode;
pub mod cover_jpeg_decoder;
pub mod cover_png_codec;
pub mod gzip_deflate;
pub mod gzip_inflate;
