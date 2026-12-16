//! local `rustls` 서버 기반 Keep-Alive·인증서 검증·1바이트 청크드 SSE·타임아웃·SSRF 단위 테스트.

use super::pool::PoolKey;
use super::wire::decode_chunked_for_test;
use super::*;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use rustls::{ServerConfig, ServerConnection, StreamOwned};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

const CA_DER: &[u8] = &[
    0x30, 0x82, 0x01, 0x7f, 0x30, 0x82, 0x01, 0x25, 0xa0, 0x03, 0x02, 0x01, 0x02, 0x02, 0x09, 0x00,
    0x92, 0x34, 0x89, 0x9b, 0x9d, 0x3e, 0x12, 0xb7, 0x30, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce,
    0x3d, 0x04, 0x03, 0x02, 0x30, 0x22, 0x31, 0x20, 0x30, 0x1e, 0x06, 0x03, 0x55, 0x04, 0x03, 0x0c,
    0x17, 0x54, 0x6f, 0x6f, 0x6e, 0x53, 0x74, 0x75, 0x64, 0x69, 0x6f, 0x20, 0x54, 0x65, 0x73, 0x74,
    0x20, 0x52, 0x6f, 0x6f, 0x74, 0x20, 0x43, 0x41, 0x30, 0x20, 0x17, 0x0d, 0x32, 0x36, 0x31, 0x32,
    0x31, 0x36, 0x31, 0x30, 0x30, 0x34, 0x34, 0x30, 0x5a, 0x18, 0x0f, 0x32, 0x30, 0x35, 0x31, 0x30,
    0x38, 0x30, 0x37, 0x31, 0x30, 0x30, 0x34, 0x34, 0x30, 0x5a, 0x30, 0x22, 0x31, 0x20, 0x30, 0x1e,
    0x06, 0x03, 0x55, 0x04, 0x03, 0x0c, 0x17, 0x54, 0x6f, 0x6f, 0x6e, 0x53, 0x74, 0x75, 0x64, 0x69,
    0x6f, 0x20, 0x54, 0x65, 0x73, 0x74, 0x20, 0x52, 0x6f, 0x6f, 0x74, 0x20, 0x43, 0x41, 0x30, 0x59,
    0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48,
    0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04, 0x1b, 0xfc, 0xd7, 0xf8, 0x7d, 0x3a, 0x6c,
    0x81, 0x58, 0xa8, 0x02, 0x75, 0xe8, 0x81, 0x04, 0xfa, 0xcf, 0x1e, 0xb9, 0x2e, 0xe9, 0x47, 0x0b,
    0x03, 0xc0, 0x7c, 0xf9, 0xbc, 0x6d, 0x2c, 0x92, 0xca, 0x5e, 0xd5, 0xf9, 0x41, 0x91, 0x54, 0xb4,
    0xbd, 0x51, 0x1e, 0xcf, 0xe5, 0x72, 0xb2, 0x79, 0x0b, 0xd6, 0xf1, 0x52, 0x4a, 0xb8, 0xd9, 0x0b,
    0xc4, 0x6c, 0x7b, 0x48, 0x70, 0x2a, 0x86, 0x92, 0x7c, 0xa3, 0x42, 0x30, 0x40, 0x30, 0x0f, 0x06,
    0x03, 0x55, 0x1d, 0x13, 0x01, 0x01, 0xff, 0x04, 0x05, 0x30, 0x03, 0x01, 0x01, 0xff, 0x30, 0x0e,
    0x06, 0x03, 0x55, 0x1d, 0x0f, 0x01, 0x01, 0xff, 0x04, 0x04, 0x03, 0x02, 0x01, 0x06, 0x30, 0x1d,
    0x06, 0x03, 0x55, 0x1d, 0x0e, 0x04, 0x16, 0x04, 0x14, 0xa1, 0x88, 0x7b, 0x1b, 0xb8, 0x68, 0x6c,
    0x0b, 0xc1, 0x48, 0x1e, 0x60, 0x56, 0x6e, 0x54, 0x9c, 0x9d, 0xa5, 0x1d, 0x95, 0x30, 0x0a, 0x06,
    0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02, 0x03, 0x48, 0x00, 0x30, 0x45, 0x02, 0x21,
    0x00, 0xbe, 0x76, 0x9c, 0x76, 0xc9, 0x91, 0x16, 0xb6, 0x62, 0x45, 0x8a, 0x49, 0x1c, 0xce, 0x2c,
    0xd7, 0xe4, 0x98, 0x5e, 0x94, 0xfe, 0xae, 0x60, 0x9a, 0x94, 0xd1, 0xaf, 0xe3, 0x8d, 0x61, 0x9c,
    0x25, 0x02, 0x20, 0x14, 0x8c, 0xad, 0x4f, 0xb5, 0xdd, 0x29, 0x39, 0xe9, 0x47, 0x09, 0xe9, 0x3d,
    0x0a, 0x8f, 0xa6, 0x6a, 0x8c, 0xb3, 0xb3, 0x2c, 0xb5, 0xe8, 0xda, 0xcc, 0x88, 0xd4, 0x3a, 0x23,
    0x25, 0x06, 0xbe,
];
const LEAF_DER: &[u8] = &[
    0x30, 0x82, 0x01, 0x80, 0x30, 0x82, 0x01, 0x26, 0xa0, 0x03, 0x02, 0x01, 0x02, 0x02, 0x09, 0x00,
    0xb7, 0x73, 0x82, 0xf3, 0xc3, 0x88, 0xc8, 0x3c, 0x30, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce,
    0x3d, 0x04, 0x03, 0x02, 0x30, 0x22, 0x31, 0x20, 0x30, 0x1e, 0x06, 0x03, 0x55, 0x04, 0x03, 0x0c,
    0x17, 0x54, 0x6f, 0x6f, 0x6e, 0x53, 0x74, 0x75, 0x64, 0x69, 0x6f, 0x20, 0x54, 0x65, 0x73, 0x74,
    0x20, 0x52, 0x6f, 0x6f, 0x74, 0x20, 0x43, 0x41, 0x30, 0x20, 0x17, 0x0d, 0x32, 0x36, 0x31, 0x32,
    0x31, 0x36, 0x31, 0x30, 0x30, 0x34, 0x34, 0x30, 0x5a, 0x18, 0x0f, 0x32, 0x30, 0x35, 0x31, 0x30,
    0x38, 0x30, 0x37, 0x31, 0x30, 0x30, 0x34, 0x34, 0x30, 0x5a, 0x30, 0x14, 0x31, 0x12, 0x30, 0x10,
    0x06, 0x03, 0x55, 0x04, 0x03, 0x0c, 0x09, 0x6c, 0x6f, 0x63, 0x61, 0x6c, 0x68, 0x6f, 0x73, 0x74,
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a,
    0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04, 0x82, 0x14, 0x2c, 0x70, 0x75,
    0x8c, 0x3e, 0xc3, 0x96, 0x3e, 0xca, 0x87, 0x16, 0x08, 0x77, 0x8e, 0xab, 0x8b, 0x01, 0x66, 0xac,
    0x79, 0x40, 0x92, 0xd7, 0xcf, 0xe6, 0x8c, 0xfa, 0x66, 0x5b, 0x37, 0x4b, 0xbe, 0x23, 0xf2, 0x52,
    0x64, 0x04, 0x8f, 0xe9, 0x69, 0x96, 0x94, 0x3b, 0xb4, 0x43, 0xfc, 0x13, 0x36, 0x4a, 0x81, 0xb2,
    0x3e, 0xe2, 0x7d, 0xdf, 0x9f, 0xb1, 0x42, 0xee, 0xd3, 0x41, 0x78, 0xa3, 0x51, 0x30, 0x4f, 0x30,
    0x0c, 0x06, 0x03, 0x55, 0x1d, 0x13, 0x01, 0x01, 0xff, 0x04, 0x02, 0x30, 0x00, 0x30, 0x0e, 0x06,
    0x03, 0x55, 0x1d, 0x0f, 0x01, 0x01, 0xff, 0x04, 0x04, 0x03, 0x02, 0x05, 0xa0, 0x30, 0x13, 0x06,
    0x03, 0x55, 0x1d, 0x25, 0x04, 0x0c, 0x30, 0x0a, 0x06, 0x08, 0x2b, 0x06, 0x01, 0x05, 0x05, 0x07,
    0x03, 0x01, 0x30, 0x1a, 0x06, 0x03, 0x55, 0x1d, 0x11, 0x04, 0x13, 0x30, 0x11, 0x82, 0x09, 0x6c,
    0x6f, 0x63, 0x61, 0x6c, 0x68, 0x6f, 0x73, 0x74, 0x87, 0x04, 0x7f, 0x00, 0x00, 0x01, 0x30, 0x0a,
    0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02, 0x03, 0x48, 0x00, 0x30, 0x45, 0x02,
    0x20, 0x5d, 0x54, 0x3e, 0xbe, 0xd3, 0x57, 0x14, 0xa8, 0xe8, 0xf6, 0x1c, 0xbc, 0xdb, 0xc4, 0x18,
    0xe9, 0x61, 0xcd, 0x75, 0x42, 0x02, 0xee, 0x7a, 0xb2, 0xfb, 0x57, 0xae, 0xba, 0x1d, 0x36, 0xe7,
    0x19, 0x02, 0x21, 0x00, 0xa8, 0x05, 0xc4, 0x75, 0x12, 0x80, 0x1f, 0x5d, 0x4a, 0xd1, 0x9b, 0x7e,
    0xe2, 0x5b, 0x7e, 0xf8, 0x53, 0x1f, 0x1d, 0x5c, 0xc0, 0xc1, 0xb1, 0xef, 0x31, 0xdb, 0xb5, 0xec,
    0xcc, 0x4b, 0xd4, 0x58,
];
const LEAF_KEY_DER: &[u8] = &[
    0x30, 0x81, 0x87, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02,
    0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x04, 0x6d, 0x30, 0x6b, 0x02,
    0x01, 0x01, 0x04, 0x20, 0x6c, 0x88, 0x4d, 0x15, 0xaa, 0x9e, 0xb3, 0xd4, 0x99, 0x12, 0x09, 0xbc,
    0x7d, 0x2a, 0xaa, 0x7f, 0x4b, 0x98, 0x7f, 0x34, 0x2e, 0x3c, 0x55, 0x5f, 0xb1, 0xae, 0x8b, 0x45,
    0x0b, 0xa3, 0x74, 0x0d, 0xa1, 0x44, 0x03, 0x42, 0x00, 0x04, 0x82, 0x14, 0x2c, 0x70, 0x75, 0x8c,
    0x3e, 0xc3, 0x96, 0x3e, 0xca, 0x87, 0x16, 0x08, 0x77, 0x8e, 0xab, 0x8b, 0x01, 0x66, 0xac, 0x79,
    0x40, 0x92, 0xd7, 0xcf, 0xe6, 0x8c, 0xfa, 0x66, 0x5b, 0x37, 0x4b, 0xbe, 0x23, 0xf2, 0x52, 0x64,
    0x04, 0x8f, 0xe9, 0x69, 0x96, 0x94, 0x3b, 0xb4, 0x43, 0xfc, 0x13, 0x36, 0x4a, 0x81, 0xb2, 0x3e,
    0xe2, 0x7d, 0xdf, 0x9f, 0xb1, 0x42, 0xee, 0xd3, 0x41, 0x78,
];
const BAD_DER: &[u8] = &[
    0x30, 0x82, 0x01, 0x72, 0x30, 0x82, 0x01, 0x18, 0xa0, 0x03, 0x02, 0x01, 0x02, 0x02, 0x09, 0x00,
    0x8f, 0x8f, 0x84, 0x81, 0xe6, 0xa2, 0x9c, 0x9b, 0x30, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce,
    0x3d, 0x04, 0x03, 0x02, 0x30, 0x14, 0x31, 0x12, 0x30, 0x10, 0x06, 0x03, 0x55, 0x04, 0x03, 0x0c,
    0x09, 0x6c, 0x6f, 0x63, 0x61, 0x6c, 0x68, 0x6f, 0x73, 0x74, 0x30, 0x20, 0x17, 0x0d, 0x32, 0x36,
    0x31, 0x32, 0x31, 0x36, 0x31, 0x30, 0x30, 0x34, 0x34, 0x30, 0x5a, 0x18, 0x0f, 0x32, 0x30, 0x35,
    0x31, 0x30, 0x38, 0x30, 0x37, 0x31, 0x30, 0x30, 0x34, 0x34, 0x30, 0x5a, 0x30, 0x14, 0x31, 0x12,
    0x30, 0x10, 0x06, 0x03, 0x55, 0x04, 0x03, 0x0c, 0x09, 0x6c, 0x6f, 0x63, 0x61, 0x6c, 0x68, 0x6f,
    0x73, 0x74, 0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06,
    0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04, 0x12, 0xd3, 0x89,
    0xf1, 0xc4, 0x5a, 0xbb, 0x2c, 0x73, 0x8e, 0x99, 0xe3, 0x77, 0xf5, 0x0b, 0x04, 0x10, 0xcc, 0x8c,
    0xf7, 0x35, 0x70, 0x35, 0xa8, 0xfe, 0x9b, 0xf2, 0xa5, 0xf3, 0x60, 0x5e, 0xbb, 0xc9, 0x5b, 0xf2,
    0xa0, 0x74, 0x03, 0xef, 0xc4, 0xf7, 0x7b, 0x50, 0xd0, 0xe1, 0x16, 0xc0, 0x5d, 0xc5, 0x51, 0x66,
    0xaa, 0x95, 0x80, 0xf9, 0xde, 0xa2, 0xfd, 0x33, 0x10, 0x70, 0x87, 0x84, 0xa2, 0xa3, 0x51, 0x30,
    0x4f, 0x30, 0x0c, 0x06, 0x03, 0x55, 0x1d, 0x13, 0x01, 0x01, 0xff, 0x04, 0x02, 0x30, 0x00, 0x30,
    0x0e, 0x06, 0x03, 0x55, 0x1d, 0x0f, 0x01, 0x01, 0xff, 0x04, 0x04, 0x03, 0x02, 0x05, 0xa0, 0x30,
    0x13, 0x06, 0x03, 0x55, 0x1d, 0x25, 0x04, 0x0c, 0x30, 0x0a, 0x06, 0x08, 0x2b, 0x06, 0x01, 0x05,
    0x05, 0x07, 0x03, 0x01, 0x30, 0x1a, 0x06, 0x03, 0x55, 0x1d, 0x11, 0x04, 0x13, 0x30, 0x11, 0x82,
    0x09, 0x6c, 0x6f, 0x63, 0x61, 0x6c, 0x68, 0x6f, 0x73, 0x74, 0x87, 0x04, 0x7f, 0x00, 0x00, 0x01,
    0x30, 0x0a, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02, 0x03, 0x48, 0x00, 0x30,
    0x45, 0x02, 0x20, 0x40, 0xd7, 0xb3, 0x81, 0x75, 0xbc, 0x67, 0x3e, 0x65, 0x3f, 0x5d, 0xa0, 0xe2,
    0xa3, 0x26, 0x39, 0x03, 0xa1, 0xb0, 0x97, 0xf0, 0xa6, 0xb3, 0xf4, 0x89, 0xa6, 0x2f, 0x63, 0xff,
    0xf2, 0x12, 0xb0, 0x02, 0x21, 0x00, 0x8e, 0x67, 0xa6, 0xc9, 0x5f, 0x84, 0x13, 0x48, 0xfd, 0xd1,
    0x1e, 0x33, 0xad, 0xac, 0xb9, 0xff, 0x33, 0xd9, 0x00, 0xba, 0xa2, 0x67, 0xaa, 0xe8, 0xe5, 0x51,
    0x41, 0xd2, 0x3d, 0x30, 0xec, 0xf5,
];
const BAD_KEY_DER: &[u8] = &[
    0x30, 0x81, 0x87, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02,
    0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x04, 0x6d, 0x30, 0x6b, 0x02,
    0x01, 0x01, 0x04, 0x20, 0x45, 0x85, 0xc2, 0x7c, 0x3f, 0x08, 0xc2, 0x51, 0x6a, 0x9c, 0xae, 0xc9,
    0x1e, 0xe3, 0x0d, 0x57, 0x8c, 0x7e, 0x87, 0xda, 0x46, 0xd5, 0xa8, 0xfb, 0x09, 0xab, 0x59, 0xc0,
    0x2e, 0xb9, 0xd3, 0x0d, 0xa1, 0x44, 0x03, 0x42, 0x00, 0x04, 0x12, 0xd3, 0x89, 0xf1, 0xc4, 0x5a,
    0xbb, 0x2c, 0x73, 0x8e, 0x99, 0xe3, 0x77, 0xf5, 0x0b, 0x04, 0x10, 0xcc, 0x8c, 0xf7, 0x35, 0x70,
    0x35, 0xa8, 0xfe, 0x9b, 0xf2, 0xa5, 0xf3, 0x60, 0x5e, 0xbb, 0xc9, 0x5b, 0xf2, 0xa0, 0x74, 0x03,
    0xef, 0xc4, 0xf7, 0x7b, 0x50, 0xd0, 0xe1, 0x16, 0xc0, 0x5d, 0xc5, 0x51, 0x66, 0xaa, 0x95, 0x80,
    0xf9, 0xde, 0xa2, 0xfd, 0x33, 0x10, 0x70, 0x87, 0x84, 0xa2,
];

#[allow(deprecated)]
fn ring_crypto_provider() -> rustls::crypto::CryptoProvider {
    rustls::crypto::ring::default_provider()
}

fn build_tls_server_cfg(cert_der: &[u8], key_der: &[u8]) -> Arc<ServerConfig> {
    let provider = Arc::new(ring_crypto_provider());
    let certs = vec![CertificateDer::from(cert_der.to_vec())];
    let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(key_der.to_vec()));
    let mut cfg = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("tls versions")
        .with_no_client_auth()
        .with_single_cert(certs, key)
        .expect("valid test cert/key");
    cfg.alpn_protocols = vec![b"http/1.1".to_vec()];
    Arc::new(cfg)
}

fn read_one_http_req(stream: &mut impl Read) -> std::io::Result<String> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 512];
    loop {
        let n = stream.read(&mut tmp)?;
        if n == 0 {
            return Err(std::io::Error::from(std::io::ErrorKind::UnexpectedEof));
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            // Vectored requests may deliver the body in a separate TLS record.
            let len = String::from_utf8_lossy(&buf[..end])
                .lines()
                .filter_map(|l| l.split_once(':'))
                .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
                .and_then(|(_, v)| v.trim().parse::<usize>().ok())
                .unwrap_or(0);
            if buf.len() >= end + 4 + len {
                return Ok(String::from_utf8_lossy(&buf).into_owned());
            }
        }
    }
}

#[test]
fn chunked_wire_validation_and_plain_http_limits() {
    assert!(ssrf::has_ctl("x\ty"));
    assert!(decode_chunked_for_test(b"3\r\nabc\r\n", 1024).is_err());
    assert!(decode_chunked_for_test(b"3\r\nabcXX0\r\n\r\n", 1024).is_err());
    assert_eq!(
        decode_chunked_for_test(b"3\r\nabc\r\n0\r\n\r\n", 1024)
            .unwrap()
            .as_ref(),
        b"abc"
    );

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        for _ in 0..2 {
            if let Ok((mut s, _)) = listener.accept() {
                let mut req_buf = [0u8; 1024];
                let _ = s.read(&mut req_buf);
                let resp = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n9\r\n{\"ok\":12}\r\n0\r\n\r\n";
                let _ = s.write_all(resp);
            }
        }
    });

    let client = SystemOutboundHttpClient::for_tests(true, &[], &[]);
    let ok = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{addr}/probe"),
            headers: vec![("Accept".into(), "application/json".into())],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 1024,
        })
        .expect("ok response");
    assert_eq!(ok.status, 200);
    assert_eq!(ok.body.as_ref(), br#"{"ok":12}"#);

    let too_big = client.execute(&OutboundRequest {
        method: "GET".into(),
        url: format!("http://{addr}/probe"),
        headers: vec![],
        body: None,
        timeout_ms: 2_000,
        max_response_bytes: 4,
    });
    assert_eq!(too_big.unwrap_err(), OutboundError::TooLarge);
    let _ = srv.join();
}

#[test]
fn keep_alive_https_reuses_single_rustls_connection() {
    let srv_cfg = build_tls_server_cfg(LEAF_DER, LEAF_KEY_DER);
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind tls listener");
    let addr = listener.local_addr().unwrap();
    let accept_count = Arc::new(AtomicUsize::new(0));
    let req_count = Arc::new(AtomicUsize::new(0));
    let ac = Arc::clone(&accept_count);
    let rc = Arc::clone(&req_count);

    let srv = thread::spawn(move || {
        for conn_idx in 0..2 {
            let Ok((tcp, _)) = listener.accept() else {
                break;
            };
            ac.fetch_add(1, Ordering::SeqCst);
            let conn = ServerConnection::new(Arc::clone(&srv_cfg)).unwrap();
            let mut tls = StreamOwned::new(conn, tcp);
            let max_reqs = if conn_idx == 0 { 3 } else { 1 };
            for step in 0..max_reqs {
                if read_one_http_req(&mut tls).is_err() {
                    break;
                }
                let seq = rc.fetch_add(1, Ordering::SeqCst) + 1;
                let close_hdr = if conn_idx == 1 || step == 2 {
                    "Connection: close\r\n"
                } else {
                    ""
                };
                let body = format!("{{\"req\":{seq}}}");
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{close_hdr}\r\n{body}",
                    body.len()
                );
                let _ = tls.write_all(resp.as_bytes());
                let _ = tls.flush();
                if conn_idx == 0 && step == 2 {
                    break;
                }
            }
        }
    });

    let origin = format!("https://127.0.0.1:{}", addr.port());
    let client = SystemOutboundHttpClient::for_tests(false, &[&origin], &[CA_DER.to_vec()]);
    let key = PoolKey {
        is_https: true,
        host: "127.0.0.1".to_string(),
        port: addr.port(),
    };

    for i in 1..=3 {
        let resp = client
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: format!("{origin}/step/{i}"),
                headers: vec![],
                body: None,
                timeout_ms: 2_000,
                max_response_bytes: 4096,
            })
            .expect("pooled https response");
        assert_eq!(resp.status, 200);
        assert_eq!(
            String::from_utf8_lossy(&resp.body),
            format!("{{\"req\":{i}}}")
        );
        if i < 3 {
            assert_eq!(client.pool.idle_count(&key), 1);
        } else {
            assert_eq!(client.pool.idle_count(&key), 0);
        }
    }
    assert_eq!(accept_count.load(Ordering::SeqCst), 1);
    assert_eq!(req_count.load(Ordering::SeqCst), 3);

    // Next request sees Connection: close caused clean pool skip -> second TCP accept
    let resp4 = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("{origin}/step/4"),
            headers: vec![],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 4096,
        })
        .expect("fresh https response");
    assert_eq!(resp4.body.as_ref(), br#"{"req":4}"#);
    assert_eq!(accept_count.load(Ordering::SeqCst), 2);
    let _ = srv.join();
}

#[test]
fn untrusted_and_self_signed_tls_certs_are_rejected() {
    let bad_cfg = build_tls_server_cfg(BAD_DER, BAD_KEY_DER);
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind bad tls");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        for _ in 0..2 {
            if let Ok((tcp, _)) = listener.accept() {
                let conn = ServerConnection::new(Arc::clone(&bad_cfg)).unwrap();
                let mut tls = StreamOwned::new(conn, tcp);
                let mut buf = [0u8; 64];
                let _ = tls.read(&mut buf);
            }
        }
    });

    let origin = format!("https://127.0.0.1:{}", addr.port());
    let ca_client = SystemOutboundHttpClient::for_tests(false, &[&origin], &[CA_DER.to_vec()]);
    let err = ca_client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("{origin}/secret"),
            headers: vec![],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 4096,
        })
        .unwrap_err();
    assert_eq!(err, OutboundError::Network);

    // Default webpki-roots trust store must also reject self-signed/unknown CA
    let default_client = SystemOutboundHttpClient::with_trusted_origins([origin.as_str()]);
    let err_default = default_client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("{origin}/secret"),
            headers: vec![],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 4096,
        })
        .unwrap_err();
    assert_eq!(err_default, OutboundError::Network);
    let _ = srv.join();
}

#[test]
fn sse_parser_and_tls_chunked_stream_split_across_one_byte_boundaries() {
    let raw_sse = b"\xef\xbb\xbf: keepalive\r\nevent: token\r\nid: 42\r\nretry: 1500\r\ndata: hello\r\ndata: world\r\n\r\ndata: {\"done\":true}\n\n";
    let mut parser = SseParser::new(4096);
    for b in raw_sse {
        parser.push(std::slice::from_ref(b)).unwrap();
    }
    parser.finish().unwrap();
    let e1 = parser.pop_event().expect("event 1");
    assert_eq!(e1.event_type(), "token");
    assert_eq!(e1.id.as_deref(), Some("42"));
    assert_eq!(e1.retry_ms, Some(1500));
    assert_eq!(e1.data, "hello\nworld");
    let e2 = parser.pop_event().expect("event 2");
    assert_eq!(e2.event_type(), "message");
    assert_eq!(e2.data, "{\"done\":true}");
    assert!(parser.pop_event().is_none());

    // End-to-end TLS chunked SSE written 1 byte per flush
    let srv_cfg = build_tls_server_cfg(LEAF_DER, LEAF_KEY_DER);
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind sse tls");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        let (tcp, _) = listener.accept().unwrap();
        let conn = ServerConnection::new(srv_cfg).unwrap();
        let mut tls = StreamOwned::new(conn, tcp);
        assert!(read_one_http_req(&mut tls)
            .unwrap()
            .ends_with(r#"{"prompt":"hi"}"#));
        let chunk_payload = b"event: delta\r\nid: 7\r\ndata: part1\r\n\r\ndata: [DONE]\r\n\r\n";
        let frame = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{}\r\n0\r\n\r\n",
            chunk_payload.len(),
            std::str::from_utf8(chunk_payload).unwrap()
        );
        for byte in frame.as_bytes() {
            let _ = tls.write_all(std::slice::from_ref(byte));
            let _ = tls.flush();
        }
    });

    let origin = format!("https://localhost:{}", addr.port());
    let client = SystemOutboundHttpClient::for_tests(false, &[&origin], &[CA_DER.to_vec()]);
    let stream = client
        .execute_sse(&OutboundRequest {
            method: "POST".into(),
            url: format!("{origin}/v1/stream"),
            headers: vec![("Accept".into(), "text/event-stream".into())],
            body: Some(br#"{"prompt":"hi"}"#.to_vec().into()),
            timeout_ms: 3_000,
            max_response_bytes: 8192,
        })
        .expect("sse stream");
    assert_eq!(stream.status, 200);
    let events: Vec<SseEvent> = stream.collect::<Result<Vec<_>, _>>().expect("all events");
    assert_eq!(events.len(), 2);
    assert_eq!(events[0].event_type(), "delta");
    assert_eq!(events[0].id.as_deref(), Some("7"));
    assert_eq!(events[0].data, "part1");
    assert_eq!(events[1].data, "[DONE]");
    let _ = srv.join();
}

#[test]
fn tls_timeouts_and_size_caps_are_enforced() {
    let srv_cfg = build_tls_server_cfg(LEAF_DER, LEAF_KEY_DER);
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind limits");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        for case in 0..3 {
            let (tcp, _) = listener.accept().unwrap();
            let conn = ServerConnection::new(Arc::clone(&srv_cfg)).unwrap();
            let mut tls = StreamOwned::new(conn, tcp);
            let _ = read_one_http_req(&mut tls);
            match case {
                0 => {
                    thread::sleep(Duration::from_millis(350));
                }
                1 => {
                    let _ = tls.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 9999\r\nConnection: close\r\n\r\nabcdef");
                    let _ = tls.flush();
                }
                _ => {
                    let _ = tls.write_all(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\na\r\n0123456789\r\n0\r\n\r\n");
                    let _ = tls.flush();
                }
            }
        }
    });

    let origin = format!("https://127.0.0.1:{}", addr.port());
    let client = SystemOutboundHttpClient::for_tests(false, &[&origin], &[CA_DER.to_vec()]);
    let timeout_err = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("{origin}/slow"),
            headers: vec![],
            body: None,
            timeout_ms: 100,
            max_response_bytes: 1024,
        })
        .unwrap_err();
    assert_eq!(timeout_err, OutboundError::Timeout);

    let cl_err = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("{origin}/too-big-cl"),
            headers: vec![],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 64,
        })
        .unwrap_err();
    assert_eq!(cl_err, OutboundError::TooLarge);

    let chunk_err = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("{origin}/too-big-chunk"),
            headers: vec![],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 5,
        })
        .unwrap_err();
    assert_eq!(chunk_err, OutboundError::TooLarge);
    let _ = srv.join();
}

#[test]
fn ssrf_blocks_internal_targets_and_no_curl_command_exists() {
    let client = SystemOutboundHttpClient::new();
    let userinfo_url = ["http://", "acct", ":", "placeholder", "@example.com/api"].concat();
    let blocked_targets = [
        "http://127.0.0.1:8080/health",
        "https://localhost/internal",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/api",
        "http://172.16.0.1/api",
        "http://192.168.1.10/api",
        "http://100.64.0.1/api",
        "http://[::1]:8080/api",
        "http://[::ffff:127.0.0.1]/api",
        "http://[fe80::1]/api",
        userinfo_url.as_str(),
        "ftp://example.com/file",
    ];
    for blocked in blocked_targets {
        let err = client
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: blocked.into(),
                headers: vec![],
                body: None,
                timeout_ms: 500,
                max_response_bytes: 1024,
            })
            .unwrap_err();
        assert!(
            matches!(err, OutboundError::InvalidUrl(_)),
            "expected InvalidUrl for {blocked}, got {err:?}"
        );
    }

    for src in [
        include_str!("mod.rs"),
        include_str!("pool.rs"),
        include_str!("wire.rs"),
        include_str!("sse.rs"),
        include_str!("ssrf.rs"),
    ] {
        assert!(!src.contains("std::process::Command"));
        assert!(!src.contains("Command::new"));
    }
}

#[test]
fn pool_evicts_expired_and_over_cap_idle_connections() {
    use super::pool::{ConnectionPool, PooledConn, PooledTransport};
    use bytes::BytesMut;
    use std::net::TcpStream;

    let pool = ConnectionPool::with_idle_timeout_for_test(Duration::from_millis(40));
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().unwrap();
    let _srv = thread::spawn(move || {
        let mut accepted = Vec::new();
        for s in listener.incoming().take(6).flatten() {
            accepted.push(s);
        }
        thread::sleep(Duration::from_millis(200));
    });

    let key = PoolKey {
        is_https: false,
        host: "127.0.0.1".into(),
        port: addr.port(),
    };
    for _ in 0..6 {
        let stream = TcpStream::connect(addr).expect("connect");
        pool.put(
            key.clone(),
            PooledConn {
                transport: PooledTransport::Plain(stream),
                read_buf: BytesMut::new(),
                last_used: std::time::Instant::now(),
                from_pool: false,
            },
        );
    }
    assert!(pool.idle_count(&key) <= 4);
    thread::sleep(Duration::from_millis(60));
    assert!(pool.take(&key).is_none());
    assert_eq!(pool.idle_count(&key), 0);
}

#[test]
fn sse_enforces_max_event_bytes_and_head_ignores_body_limit() {
    let mut parser = SseParser::new(64);
    let big = format!("data: {}\n\n", "x".repeat(100));
    assert_eq!(
        parser.push(big.as_bytes()).unwrap_err(),
        OutboundError::TooLarge
    );

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        if let Ok((mut sock, _)) = listener.accept() {
            let _ = read_one_http_req(&mut sock);
            let _ = sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 999999\r\n\r\n");
            let _ = sock.flush();
        }
    });
    let client = SystemOutboundHttpClient::for_tests(true, &[], &[]);
    let resp = client
        .execute(&OutboundRequest {
            method: "HEAD".into(),
            url: format!("http://127.0.0.1:{}/big-head", addr.port()),
            headers: vec![],
            body: None,
            timeout_ms: 2_000,
            max_response_bytes: 128,
        })
        .expect("HEAD succeeds despite small max_response_bytes");
    assert_eq!(resp.status, 200);
    assert!(resp.body.is_empty());
    let _ = srv.join();
}

#[test]
fn header_tchar_validation_rejects_delimiters_and_accepts_valid_tokens() {
    let client = SystemOutboundHttpClient::for_tests(true, &[], &[]);
    for bad_name in [
        "",
        "Bad Header",
        "Bad:Header",
        "Bad\rHeader",
        "Bad\tHeader",
        "Bad(Header)",
        "Bad/Header",
        "Bad\"Header",
        "한글",
    ] {
        let err = client
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: "http://127.0.0.1:9/test".into(),
                headers: vec![(bad_name.into(), "ok".into())],
                body: None,
                timeout_ms: 200,
                max_response_bytes: 1024,
            })
            .unwrap_err();
        assert_eq!(
            err,
            OutboundError::InvalidUrl("invalid header name"),
            "expected invalid header name for {bad_name:?}"
        );
    }

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        if let Ok((mut sock, _)) = listener.accept() {
            let req = read_one_http_req(&mut sock).unwrap();
            assert!(req.contains("X-Custom_Token.!#$%&'*+-.^_`|~: val\r\n"));
            let _ = sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok");
            let _ = sock.flush();
        }
    });
    let ok = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{addr}/tchar"),
            headers: vec![("X-Custom_Token.!#$%&'*+-.^_`|~".into(), "val".into())],
            body: None,
            timeout_ms: 1_000,
            max_response_bytes: 1024,
        })
        .expect("valid tchar header accepted");
    assert_eq!(ok.body.as_ref(), b"ok");
    let _ = srv.join();
}

#[test]
fn switching_protocols_101_is_returned_not_swallowed_and_100_102_103_skipped() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        // 1) 101 Switching Protocols must return immediately without waiting for second head
        if let Ok((mut sock, _)) = listener.accept() {
            let _ = read_one_http_req(&mut sock);
            let _ = sock.write_all(
                b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
            );
            let _ = sock.flush();
        }
        // 2) 100 / 102 / 103 interim responses before final 200 OK
        if let Ok((mut sock, _)) = listener.accept() {
            let _ = read_one_http_req(&mut sock);
            let _ = sock.write_all(
                b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 102 Processing\r\n\r\nHTTP/1.1 103 Early Hints\r\nLink: </a.css>; rel=preload\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\ndone",
            );
            let _ = sock.flush();
        }
    });

    let client = SystemOutboundHttpClient::for_tests(true, &[], &[]);
    let key = PoolKey {
        is_https: false,
        host: "127.0.0.1".into(),
        port: addr.port(),
    };
    let r101 = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{addr}/ws"),
            headers: vec![],
            body: None,
            timeout_ms: 1_000,
            max_response_bytes: 1024,
        })
        .expect("101 must return directly");
    assert_eq!(r101.status, 101);
    assert_eq!(r101.header("upgrade"), Some("websocket"));
    assert!(r101.body.is_empty());
    assert_eq!(client.pool.idle_count(&key), 0);

    let r200 = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{addr}/interim"),
            headers: vec![],
            body: None,
            timeout_ms: 1_000,
            max_response_bytes: 1024,
        })
        .expect("interim 100/102/103 skipped to final 200");
    assert_eq!(r200.status, 200);
    assert_eq!(r200.body.as_ref(), b"done");
    let _ = srv.join();
}

#[test]
fn transfer_encoding_checks_final_non_empty_token_strictly() {
    use super::wire::is_chunked_transfer_encoding;

    assert!(is_chunked_transfer_encoding("chunked"));
    assert!(is_chunked_transfer_encoding("CHUNKED"));
    assert!(is_chunked_transfer_encoding("gzip, chunked"));
    assert!(is_chunked_transfer_encoding("deflate, gzip, chunked, "));
    assert!(!is_chunked_transfer_encoding("x-chunked"));
    assert!(!is_chunked_transfer_encoding("chunked-custom"));
    assert!(!is_chunked_transfer_encoding("chunked, gzip"));
    assert!(!is_chunked_transfer_encoding("identity"));
    assert!(!is_chunked_transfer_encoding(""));

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        // First: Transfer-Encoding: gzip, chunked -> chunked decoding
        if let Ok((mut sock, _)) = listener.accept() {
            let _ = read_one_http_req(&mut sock);
            let _ = sock.write_all(
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: gzip, chunked\r\nConnection: close\r\n\r\n5\r\nhello\r\n0\r\n\r\n",
            );
            let _ = sock.flush();
        }
        // Second: Transfer-Encoding: chunked, identity -> NOT chunked (reads raw until EOF)
        if let Ok((mut sock, _)) = listener.accept() {
            let _ = read_one_http_req(&mut sock);
            let _ = sock.write_all(
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked, identity\r\nConnection: close\r\n\r\nraw-body",
            );
            let _ = sock.flush();
        }
    });

    let client = SystemOutboundHttpClient::for_tests(true, &[], &[]);
    let chunked = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{addr}/c1"),
            headers: vec![],
            body: None,
            timeout_ms: 1_000,
            max_response_bytes: 1024,
        })
        .expect("gzip, chunked");
    assert_eq!(chunked.body.as_ref(), b"hello");

    let non_chunked = client
        .execute(&OutboundRequest {
            method: "GET".into(),
            url: format!("http://{addr}/c2"),
            headers: vec![],
            body: None,
            timeout_ms: 1_000,
            max_response_bytes: 1024,
        })
        .expect("chunked, identity");
    assert_eq!(non_chunked.body.as_ref(), b"raw-body");
    let _ = srv.join();
}
