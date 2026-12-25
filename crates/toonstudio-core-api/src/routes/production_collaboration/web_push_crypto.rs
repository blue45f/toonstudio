#![forbid(unsafe_code)]
//! 순수 안전 Rust NIST P-256(`secp256r1`) ECDH · ES256 VAPID JWT · HKDF-SHA256 ·
//! RFC 8291 `aes128gcm` Web Push 암호화 모듈 (외부 암호 크레이트 무의존).

use std::cmp::Ordering;
use serde_json::json;
use crate::aes_gcm::aes128_gcm_encrypt;
use crate::crypto::{base64url_encode, hmac_sha256, random_bytes, sha256};

type U256 = [u64; 4];

// NIST P-256 (FIPS 186-4 / SEC 2 secp256r1) 상수 (little-endian [u64; 4])
const P: U256 = [0xffff_ffff_ffff_ffff, 0x0000_0000_ffff_ffff, 0x0000_0000_0000_0000, 0xffff_ffff_0000_0001];
const B: U256 = [0x3bce_3c3e_27d2_604b, 0x651d_06b0_cc53_b0f6, 0xb3eb_bd55_7698_86bc, 0x5ac6_35d8_aa3a_93e7];
const N: U256 = [0xf3b9_cac2_fc63_2551, 0xbce6_faad_a717_9e84, 0xffff_ffff_ffff_ffff, 0xffff_ffff_0000_0000];
const GX: U256 = [0xf4a1_3945_d898_c296, 0x7703_7d81_2deb_33a0, 0xf8bc_e6e5_63a4_40f2, 0x6b17_d1f2_e12c_4247];
const GY: U256 = [0xcbb6_4068_37bf_51f5, 0x2bce_3357_6b31_5ece, 0x8ee7_eb4a_7c0f_9e16, 0x4fe3_42e2_fe1a_7f9b];
const ZERO: U256 = [0, 0, 0, 0];
const ONE: U256 = [1, 0, 0, 0];

fn is_zero(a: &U256) -> bool { (a[0] | a[1] | a[2] | a[3]) == 0 }
fn get_bit(a: &U256, bit: usize) -> bool { ((a[bit / 64] >> (bit % 64)) & 1) == 1 }

fn cmp_u256(a: &U256, b: &U256) -> Ordering {
    for i in (0..4).rev() {
        if a[i] != b[i] { return a[i].cmp(&b[i]); }
    }
    Ordering::Equal
}

fn from_be_bytes(bytes: &[u8; 32]) -> U256 {
    let mut out = [0_u64; 4];
    for (i, slot) in out.iter_mut().enumerate() {
        let off = (3 - i) * 8;
        *slot = u64::from_be_bytes(bytes[off..off + 8].try_into().unwrap_or([0; 8]));
    }
    out
}

fn to_be_bytes(a: &U256) -> [u8; 32] {
    let mut out = [0_u8; 32];
    for (i, limb) in a.iter().enumerate() {
        out[(3 - i) * 8..(4 - i) * 8].copy_from_slice(&limb.to_be_bytes());
    }
    out
}

fn add_raw(a: &U256, b: &U256) -> (U256, u64) {
    let (mut out, mut carry) = ([0_u64; 4], 0_u128);
    for i in 0..4 {
        let s = u128::from(a[i]) + u128::from(b[i]) + carry;
        out[i] = s as u64;
        carry = s >> 64;
    }
    (out, carry as u64)
}

fn sub_raw(a: &U256, b: &U256) -> (U256, u64) {
    let (mut out, mut borrow) = ([0_u64; 4], 0_u64);
    for i in 0..4 {
        let (d1, b1) = a[i].overflowing_sub(b[i]);
        let (d2, b2) = d1.overflowing_sub(borrow);
        out[i] = d2;
        borrow = u64::from(b1) + u64::from(b2);
    }
    (out, borrow)
}

#[derive(Clone, Copy)]
struct ModCtx { m: U256, m0_inv: u64, r1: U256, r2: U256 }

impl ModCtx {
    fn new(m: U256) -> Self {
        let mut inv = 1_u64;
        for _ in 0..6 { inv = inv.wrapping_mul(2_u64.wrapping_sub(m[0].wrapping_mul(inv))); }
        let r1 = sub_raw(&ZERO, &m).0;
        let mut r2 = r1;
        for _ in 0..256 {
            let (s, c) = add_raw(&r2, &r2);
            r2 = if c != 0 || cmp_u256(&s, &m) != Ordering::Less { sub_raw(&s, &m).0 } else { s };
        }
        Self { m, m0_inv: inv.wrapping_neg(), r1, r2 }
    }
    fn add(&self, a: &U256, b: &U256) -> U256 {
        let (s, c) = add_raw(a, b);
        if c != 0 || cmp_u256(&s, &self.m) != Ordering::Less { sub_raw(&s, &self.m).0 } else { s }
    }
    fn sub(&self, a: &U256, b: &U256) -> U256 {
        let (d, borrow) = sub_raw(a, b);
        if borrow != 0 { add_raw(&d, &self.m).0 } else { d }
    }
    fn mont_mul(&self, a: &U256, b: &U256) -> U256 {
        let mut t = [0_u64; 5];
        for &ai in a {
            let mut carry = 0_u128;
            for j in 0..4 {
                let prod = u128::from(ai) * u128::from(b[j]) + u128::from(t[j]) + carry;
                t[j] = prod as u64;
                carry = prod >> 64;
            }
            let sum = u128::from(t[4]) + carry;
            t[4] = sum as u64;
            let t_hi = (sum >> 64) as u64;
            let k = t[0].wrapping_mul(self.m0_inv);
            let mut carry = (u128::from(k) * u128::from(self.m[0]) + u128::from(t[0])) >> 64;
            for j in 1..4 {
                let prod = u128::from(k) * u128::from(self.m[j]) + u128::from(t[j]) + carry;
                t[j - 1] = prod as u64;
                carry = prod >> 64;
            }
            let sum = u128::from(t[4]) + carry;
            t[3] = sum as u64;
            t[4] = t_hi + (sum >> 64) as u64;
        }
        let res = [t[0], t[1], t[2], t[3]];
        if t[4] != 0 || cmp_u256(&res, &self.m) != Ordering::Less { sub_raw(&res, &self.m).0 } else { res }
    }
    fn encode_mont(&self, a: &U256) -> U256 { self.mont_mul(a, &self.r2) }
    fn decode_mont(&self, a: &U256) -> U256 { self.mont_mul(a, &ONE) }
    fn mul(&self, a: &U256, b: &U256) -> U256 { self.decode_mont(&self.mont_mul(&self.encode_mont(a), &self.encode_mont(b))) }
    fn reduce(&self, a: &U256) -> U256 { if cmp_u256(a, &self.m) != Ordering::Less { sub_raw(a, &self.m).0 } else { *a } }
    fn inv_mont(&self, a_mont: &U256) -> U256 {
        if is_zero(a_mont) { return ZERO; }
        let exp = sub_raw(&self.m, &[2, 0, 0, 0]).0;
        let mut acc = self.r1;
        for bit in (0..256).rev() {
            acc = self.mont_mul(&acc, &acc);
            if get_bit(&exp, bit) { acc = self.mont_mul(&acc, a_mont); }
        }
        acc
    }
    fn inv(&self, a: &U256) -> U256 { if is_zero(a) { ZERO } else { self.decode_mont(&self.inv_mont(&self.encode_mont(a))) } }
}

#[derive(Clone, Copy)]
struct JacPoint { x: U256, y: U256, z: U256 }

impl JacPoint {
    const INFINITY: Self = Self { x: ZERO, y: ZERO, z: ZERO };
    fn is_inf(&self) -> bool { is_zero(&self.z) }
    fn from_affine(fp: &ModCtx, x: &U256, y: &U256) -> Self { Self { x: fp.encode_mont(x), y: fp.encode_mont(y), z: fp.r1 } }
    fn to_affine(self, fp: &ModCtx) -> Option<(U256, U256)> {
        if self.is_inf() { return None; }
        let zi = fp.inv_mont(&self.z);
        let zi2 = fp.mont_mul(&zi, &zi);
        let zi3 = fp.mont_mul(&zi2, &zi);
        Some((fp.decode_mont(&fp.mont_mul(&self.x, &zi2)), fp.decode_mont(&fp.mont_mul(&self.y, &zi3))))
    }
}

fn jac_dbl(fp: &ModCtx, p: &JacPoint) -> JacPoint {
    if p.is_inf() || is_zero(&p.y) { return JacPoint::INFINITY; }
    let (delta, gamma) = (fp.mont_mul(&p.z, &p.z), fp.mont_mul(&p.y, &p.y));
    let beta = fp.mont_mul(&p.x, &gamma);
    let t = fp.mont_mul(&fp.sub(&p.x, &delta), &fp.add(&p.x, &delta));
    let alpha = fp.add(&fp.add(&t, &t), &t);
    let b2 = fp.add(&beta, &beta);
    let b4 = fp.add(&b2, &b2);
    let x3 = fp.sub(&fp.mont_mul(&alpha, &alpha), &fp.add(&b4, &b4));
    let yz = fp.add(&p.y, &p.z);
    let z3 = fp.sub(&fp.sub(&fp.mont_mul(&yz, &yz), &gamma), &delta);
    let gg = fp.mont_mul(&gamma, &gamma);
    let gg2 = fp.add(&gg, &gg);
    let gg4 = fp.add(&gg2, &gg2);
    let y3 = fp.sub(&fp.mont_mul(&alpha, &fp.sub(&b4, &x3)), &fp.add(&gg4, &gg4));
    JacPoint { x: x3, y: y3, z: z3 }
}

fn jac_add(fp: &ModCtx, p1: &JacPoint, p2: &JacPoint) -> JacPoint {
    if p1.is_inf() { return *p2; }
    if p2.is_inf() { return *p1; }
    let (z1z1, z2z2) = (fp.mont_mul(&p1.z, &p1.z), fp.mont_mul(&p2.z, &p2.z));
    let (u1, u2) = (fp.mont_mul(&p1.x, &z2z2), fp.mont_mul(&p2.x, &z1z1));
    let s1 = fp.mont_mul(&p1.y, &fp.mont_mul(&p2.z, &z2z2));
    let s2 = fp.mont_mul(&p2.y, &fp.mont_mul(&p1.z, &z1z1));
    let (h, r) = (fp.sub(&u2, &u1), fp.sub(&s2, &s1));
    if is_zero(&h) { return if is_zero(&r) { jac_dbl(fp, p1) } else { JacPoint::INFINITY }; }
    let hh = fp.mont_mul(&h, &h);
    let hhh = fp.mont_mul(&h, &hh);
    let u1hh = fp.mont_mul(&u1, &hh);
    let x3 = fp.sub(&fp.sub(&fp.mont_mul(&r, &r), &hhh), &fp.add(&u1hh, &u1hh));
    let y3 = fp.sub(&fp.mont_mul(&r, &fp.sub(&u1hh, &x3)), &fp.mont_mul(&s1, &hhh));
    JacPoint { x: x3, y: y3, z: fp.mont_mul(&h, &fp.mont_mul(&p1.z, &p2.z)) }
}

fn scalar_mul(fp: &ModCtx, scalar: &U256, point: &JacPoint) -> JacPoint {
    let (mut r0, mut r1) = (JacPoint::INFINITY, *point);
    for bit in (0..256).rev() {
        if get_bit(scalar, bit) { r0 = jac_add(fp, &r0, &r1); r1 = jac_dbl(fp, &r1); }
        else { r1 = jac_add(fp, &r0, &r1); r0 = jac_dbl(fp, &r0); }
    }
    r0
}

fn is_on_curve(fp: &ModCtx, x: &U256, y: &U256) -> bool {
    if cmp_u256(x, &P) != Ordering::Less || cmp_u256(y, &P) != Ordering::Less { return false; }
    let (xm, ym) = (fp.encode_mont(x), fp.encode_mont(y));
    let x3 = fp.mont_mul(&fp.mont_mul(&xm, &xm), &xm);
    let three_x = fp.add(&fp.add(&xm, &xm), &xm);
    fp.mont_mul(&ym, &ym) == fp.add(&fp.sub(&x3, &three_x), &fp.encode_mont(&B))
}

fn validate_scalar(bytes: &[u8; 32]) -> Result<U256, String> {
    let d = from_be_bytes(bytes);
    if is_zero(&d) || cmp_u256(&d, &N) != Ordering::Less { Err("invalid_p256_scalar".into()) } else { Ok(d) }
}

pub fn decode_uncompressed_point(bytes: &[u8]) -> Result<([u8; 32], [u8; 32]), String> {
    if bytes.len() != 65 || bytes[0] != 0x04 { return Err("invalid_p256_uncompressed_point".into()); }
    let xb: [u8; 32] = bytes[1..33].try_into().map_err(|_| "invalid_p256_x")?;
    let yb: [u8; 32] = bytes[33..65].try_into().map_err(|_| "invalid_p256_y")?;
    if !is_on_curve(&ModCtx::new(P), &from_be_bytes(&xb), &from_be_bytes(&yb)) {
        return Err("point_not_on_p256_curve".into());
    }
    Ok((xb, yb))
}

pub fn encode_uncompressed_point(x: &[u8; 32], y: &[u8; 32]) -> [u8; 65] {
    let mut out = [0_u8; 65];
    out[0] = 0x04;
    out[1..33].copy_from_slice(x);
    out[33..65].copy_from_slice(y);
    out
}

pub fn public_key_from_private(priv_scalar: &[u8; 32]) -> Result<[u8; 65], String> {
    let (d, fp) = (validate_scalar(priv_scalar)?, ModCtx::new(P));
    let (x, y) = scalar_mul(&fp, &d, &JacPoint::from_affine(&fp, &GX, &GY))
        .to_affine(&fp).ok_or_else(|| "p256_point_at_infinity".to_string())?;
    Ok(encode_uncompressed_point(&to_be_bytes(&x), &to_be_bytes(&y)))
}

pub fn p256_ecdh(priv_scalar: &[u8; 32], peer_uncompressed_65: &[u8]) -> Result<[u8; 32], String> {
    let (d, (pxb, pyb), fp) = (validate_scalar(priv_scalar)?, decode_uncompressed_point(peer_uncompressed_65)?, ModCtx::new(P));
    let peer = JacPoint::from_affine(&fp, &from_be_bytes(&pxb), &from_be_bytes(&pyb));
    let (sx, _) = scalar_mul(&fp, &d, &peer).to_affine(&fp).ok_or_else(|| "ecdh_point_at_infinity".to_string())?;
    Ok(to_be_bytes(&sx))
}

fn rfc6979_sign_es256(priv_scalar: &[u8; 32], msg_hash: &[u8; 32]) -> Result<[u8; 64], String> {
    let (d, fp, fn_ctx) = (validate_scalar(priv_scalar)?, ModCtx::new(P), ModCtx::new(N));
    let z = fn_ctx.reduce(&from_be_bytes(msg_hash));
    let (mut v, mut k_mac, mut seed) = ([0x01_u8; 32], [0x00_u8; 32], [0_u8; 97]);
    seed[0..32].copy_from_slice(&v);
    seed[33..65].copy_from_slice(priv_scalar);
    seed[65..97].copy_from_slice(&to_be_bytes(&z));
    k_mac = hmac_sha256(&k_mac, &seed);
    v = hmac_sha256(&k_mac, &v);
    seed[0..32].copy_from_slice(&v);
    seed[32] = 0x01;
    k_mac = hmac_sha256(&k_mac, &seed);
    v = hmac_sha256(&k_mac, &v);
    let g = JacPoint::from_affine(&fp, &GX, &GY);
    for _ in 0..64 {
        v = hmac_sha256(&k_mac, &v);
        let k = from_be_bytes(&v);
        if !is_zero(&k) && cmp_u256(&k, &N) == Ordering::Less {
            if let Some((rx, _)) = scalar_mul(&fp, &k, &g).to_affine(&fp) {
                let r = fn_ctx.reduce(&rx);
                if !is_zero(&r) {
                    let s = fn_ctx.mul(&fn_ctx.inv(&k), &fn_ctx.add(&z, &fn_ctx.mul(&r, &d)));
                    if !is_zero(&s) {
                        let mut sig = [0_u8; 64];
                        sig[0..32].copy_from_slice(&to_be_bytes(&r));
                        sig[32..64].copy_from_slice(&to_be_bytes(&s));
                        return Ok(sig);
                    }
                }
            }
        }
        let mut next = [0_u8; 33];
        next[0..32].copy_from_slice(&v);
        k_mac = hmac_sha256(&k_mac, &next);
        v = hmac_sha256(&k_mac, &v);
    }
    Err("es256_nonce_exhausted".into())
}

pub fn verify_es256_signature(pub_uncompressed_65: &[u8], msg: &[u8], sig64: &[u8; 64]) -> bool {
    let Ok((qx, qy)) = decode_uncompressed_point(pub_uncompressed_65) else { return false; };
    let r = from_be_bytes(sig64[0..32].try_into().unwrap_or(&[0; 32]));
    let s = from_be_bytes(sig64[32..64].try_into().unwrap_or(&[0; 32]));
    if is_zero(&r) || cmp_u256(&r, &N) != Ordering::Less || is_zero(&s) || cmp_u256(&s, &N) != Ordering::Less { return false; }
    let (fp, fn_ctx) = (ModCtx::new(P), ModCtx::new(N));
    let w = fn_ctx.inv(&s);
    let (u1, u2) = (fn_ctx.mul(&fn_ctx.reduce(&from_be_bytes(&sha256(msg))), &w), fn_ctx.mul(&r, &w));
    let (g, q) = (JacPoint::from_affine(&fp, &GX, &GY), JacPoint::from_affine(&fp, &from_be_bytes(&qx), &from_be_bytes(&qy)));
    jac_add(&fp, &scalar_mul(&fp, &u1, &g), &scalar_mul(&fp, &u2, &q))
        .to_affine(&fp).is_some_and(|(px, _)| fn_ctx.reduce(&px) == r)
}

pub fn vapid_es256_jwt(priv_scalar: &[u8; 32], pub_uncompressed_65: &[u8; 65], aud: &str, sub: &str, exp: u64) -> Result<String, String> {
    if public_key_from_private(priv_scalar)? != *pub_uncompressed_65 { return Err("vapid_keypair_mismatch".into()); }
    let header = base64url_encode(br#"{"typ":"JWT","alg":"ES256"}"#);
    let payload = base64url_encode(json!({ "aud": aud, "exp": exp, "sub": sub }).to_string().as_bytes());
    let signing_input = format!("{header}.{payload}");
    let sig = rfc6979_sign_es256(priv_scalar, &sha256(signing_input.as_bytes()))?;
    Ok(format!("{signing_input}.{}", base64url_encode(&sig)))
}

pub fn hkdf_sha256_extract(salt: &[u8], ikm: &[u8]) -> [u8; 32] {
    if salt.is_empty() { hmac_sha256(&[0_u8; 32], ikm) } else { hmac_sha256(salt, ikm) }
}

pub fn hkdf_sha256_expand(prk: &[u8; 32], info: &[u8], out_len: usize) -> Vec<u8> {
    let blocks = out_len.div_ceil(32).min(255);
    let (mut okm, mut prev_buf, mut has_prev) = (Vec::with_capacity(blocks * 32), [0_u8; 32], false);
    for counter in 1..=blocks {
        let mut msg = Vec::with_capacity(32 + info.len() + 1);
        if has_prev { msg.extend_from_slice(&prev_buf); }
        msg.extend_from_slice(info);
        msg.push(counter as u8);
        prev_buf = hmac_sha256(prk, &msg);
        has_prev = true;
        okm.extend_from_slice(&prev_buf);
    }
    okm.truncate(out_len);
    okm
}

pub fn encrypt_web_push_aes128gcm(client_p256dh: &[u8], client_auth: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let mut as_priv = [0_u8; 32];
    for _ in 0..16 {
        as_priv.copy_from_slice(&random_bytes(32).map_err(|_| "entropy_unavailable")?);
        if validate_scalar(&as_priv).is_ok() { break; }
    }
    let salt: [u8; 16] = random_bytes(16).map_err(|_| "entropy_unavailable")?.try_into().map_err(|_| "entropy_unavailable")?;
    encrypt_web_push_with_ephemeral(client_p256dh, client_auth, plaintext, &as_priv, &salt)
}

fn encrypt_web_push_with_ephemeral(
    client_p256dh: &[u8], client_auth: &[u8], plaintext: &[u8], as_priv: &[u8; 32], salt: &[u8; 16],
) -> Result<Vec<u8>, String> {
    if client_auth.len() != 16 { return Err("invalid_web_push_auth_secret".into()); }
    let _ = decode_uncompressed_point(client_p256dh)?;
    let (as_pub, shared) = (public_key_from_private(as_priv)?, p256_ecdh(as_priv, client_p256dh)?);
    let prk_key = hkdf_sha256_extract(client_auth, &shared);
    let mut key_info = Vec::with_capacity(144);
    key_info.extend_from_slice(b"WebPush: info\0");
    key_info.extend_from_slice(client_p256dh);
    key_info.extend_from_slice(&as_pub);
    let prk = hkdf_sha256_extract(salt, &hkdf_sha256_expand(&prk_key, &key_info, 32));
    let cek: [u8; 16] = hkdf_sha256_expand(&prk, b"Content-Encoding: aes128gcm\0", 16).try_into().map_err(|_| "hkdf_cek")?;
    let nonce: [u8; 12] = hkdf_sha256_expand(&prk, b"Content-Encoding: nonce\0", 12).try_into().map_err(|_| "hkdf_nonce")?;
    let mut padded = Vec::with_capacity(plaintext.len() + 1);
    padded.extend_from_slice(plaintext);
    padded.push(0x02);
    let (ct, tag) = aes128_gcm_encrypt(&cek, &nonce, &[], &padded);
    let rs = (padded.len() + 16).max(4096) as u32;
    let mut out = Vec::with_capacity(86 + ct.len() + 16);
    out.extend_from_slice(salt);
    out.extend_from_slice(&rs.to_be_bytes());
    out.push(65_u8);
    out.extend_from_slice(&as_pub);
    out.extend_from_slice(&ct);
    out.extend_from_slice(&tag);
    Ok(out)
}

/// 표준 Base64 및 Base64url(패딩 포함·미포함 모두) 유연 디코더.
pub fn decode_b64_flex(raw: &str) -> Option<Vec<u8>> {
    let trimmed = raw.trim().trim_end_matches('=');
    if trimmed.is_empty() || trimmed.len() % 4 == 1 { return None; }
    let val = |b: u8| match b {
        b'A'..=b'Z' => Some(b - b'A'), b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52), b'-' | b'+' => Some(62), b'_' | b'/' => Some(63), _ => None,
    };
    let mut out = Vec::with_capacity((trimmed.len() * 3) / 4);
    for chunk in trimmed.as_bytes().chunks(4) {
        let (v0, v1) = (val(chunk[0])?, val(chunk[1])?);
        out.push((v0 << 2) | (v1 >> 4));
        if chunk.len() > 2 {
            let v2 = val(chunk[2])?;
            out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
            if chunk.len() > 3 { out.push(((v2 & 0x03) << 6) | val(chunk[3])?); }
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{base64url_decode, hex_encode};

    #[test]
    fn p256_generator_and_ecdh_symmetry() {
        let fp = ModCtx::new(P);
        assert!(is_on_curve(&fp, &GX, &GY));
        assert!(scalar_mul(&fp, &N, &JacPoint::from_affine(&fp, &GX, &GY)).is_inf());
        assert_eq!(public_key_from_private(&to_be_bytes(&ONE)).unwrap(), encode_uncompressed_point(&to_be_bytes(&GX), &to_be_bytes(&GY)));
        let (a, b) = ([0x11_u8; 32], [0x22_u8; 32]);
        let (pa, pb) = (public_key_from_private(&a).unwrap(), public_key_from_private(&b).unwrap());
        assert_eq!(p256_ecdh(&a, &pb).unwrap(), p256_ecdh(&b, &pa).unwrap());
        let mut bad = pb;
        bad[64] ^= 1;
        assert!(p256_ecdh(&a, &bad).is_err());
    }

    #[test]
    fn vapid_es256_jwt_signs_and_verifies() {
        let priv_key = [0x42_u8; 32];
        let pub_key = public_key_from_private(&priv_key).unwrap();
        let jwt = vapid_es256_jwt(&priv_key, &pub_key, "https://fcm.googleapis.com", "mailto:ops@toonstudio.cloud", 1_800_000_000).unwrap();
        let parts: Vec<&str> = jwt.split('.').collect();
        assert_eq!(parts.len(), 3);
        let sig64: [u8; 64] = base64url_decode(parts[2]).unwrap().try_into().unwrap();
        let input = format!("{}.{}", parts[0], parts[1]);
        assert!(verify_es256_signature(&pub_key, input.as_bytes(), &sig64));
        let mut bad = sig64;
        bad[0] ^= 0x80;
        assert!(!verify_es256_signature(&pub_key, input.as_bytes(), &bad));
    }

    #[test]
    fn hkdf_and_rfc8291_aes128gcm_framing() {
        let rfc5869_salt = decode_b64_flex("AAECAwQFBgcICQoLDA").unwrap();
        let prk = hkdf_sha256_extract(&rfc5869_salt, &[0x0b_u8; 22]);
        assert_eq!(hex_encode(&prk), "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5");
        let okm = hkdf_sha256_expand(&prk, &[0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9], 42);
        assert_eq!(hex_encode(&okm), "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865");
        let ua_pub = decode_b64_flex("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4").unwrap();
        let auth = decode_b64_flex("BTBZMqHH6r4Tts7J_aSIgg").unwrap();
        let as_priv: [u8; 32] = decode_b64_flex("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw").unwrap().try_into().unwrap();
        let salt: [u8; 16] = decode_b64_flex("DGv6ra1nlYgDCS1FRnbzlw").unwrap().try_into().unwrap();
        let pt = b"When I grow up, I want to be a watermelon";
        let body = encrypt_web_push_with_ephemeral(&ua_pub, &auth, pt, &as_priv, &salt).unwrap();
        assert_eq!(&body[0..16], &salt);
        assert_eq!(u32::from_be_bytes(body[16..20].try_into().unwrap()), 4096);
        assert_eq!(body[20], 65);
        assert_eq!(body[21], 0x04);
        assert_eq!(body.len(), 86 + pt.len() + 1 + 16);
        assert_eq!(
            hex_encode(&body[86..]),
            "f297de5b429bba7153d3a4ae0caa091fd425f3b4b5414add8ab37a19c1bbb05cf5cb5b2a2e0562d558635641ec52812c6c8ff42e95ccb86be7cd"
        );
        let rnd_body = encrypt_web_push_aes128gcm(&ua_pub, &auth, pt).unwrap();
        assert_eq!(rnd_body.len(), 86 + pt.len() + 1 + 16);
        assert_eq!(rnd_body[20], 65);
        assert_eq!(rnd_body[21], 0x04);
    }
}
