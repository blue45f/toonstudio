#![forbid(unsafe_code)]
//! 고정밀 10진 `NUMERIC`/`DECIMAL` 파싱·산술·비교·정렬 코덱.

use crate::storage_traits::ToonDbError;
use std::cmp::Ordering;

const MAX_DECIMAL_PRECISION: usize = 38;
const MAX_DECIMAL_SCALE: u8 = 28;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Decimal {
    coeff: i128,
    scale: u8,
}

impl Decimal {
    pub const ZERO: Self = Self { coeff: 0, scale: 0 };

    pub fn from_parts(coeff: i128, scale: u8) -> Result<Self, ToonDbError> {
        if scale > MAX_DECIMAL_SCALE {
            return Err(ToonDbError::ConstraintViolation(format!(
                "DECIMAL 소수 자릿수 상한({MAX_DECIMAL_SCALE}) 초과: {scale}"
            )));
        }
        Ok(Self { coeff, scale }.normalized())
    }

    pub fn coeff(self) -> i128 {
        self.coeff
    }

    pub fn scale(self) -> u8 {
        self.scale
    }

    pub fn parse(raw: &str) -> Result<Self, ToonDbError> {
        let s = raw.trim();
        if s.is_empty() {
            return Err(ToonDbError::TypeMismatch(
                "빈 문자열은 DECIMAL이 아닙니다".into(),
            ));
        }
        let (neg, body) = if let Some(rest) = s.strip_prefix('-') {
            (true, rest)
        } else if let Some(rest) = s.strip_prefix('+') {
            (false, rest)
        } else {
            (false, s)
        };
        let (mantissa, exp) = split_exponent(body)?;
        let (int_part, frac_part) = match mantissa.split_once('.') {
            Some((a, b)) => (a, b),
            None => (mantissa, ""),
        };
        if (int_part.is_empty() && frac_part.is_empty())
            || !int_part.bytes().all(|b| b.is_ascii_digit())
            || !frac_part.bytes().all(|b| b.is_ascii_digit())
        {
            return Err(ToonDbError::TypeMismatch(format!(
                "유효하지 않은 DECIMAL 리터럴: {raw}"
            )));
        }
        let mut digits = String::with_capacity(int_part.len() + frac_part.len());
        digits.push_str(int_part);
        digits.push_str(frac_part);
        let raw_scale = frac_part.len() as i32 - exp;
        let trimmed = digits.trim_start_matches('0');
        if trimmed.is_empty() {
            return Ok(Self::ZERO);
        }
        if raw_scale < 0 {
            let zeros = (-raw_scale) as usize;
            if trimmed.len() + zeros > MAX_DECIMAL_PRECISION {
                return Err(ToonDbError::ConstraintViolation(
                    "DECIMAL 정밀도 상한(38자리) 초과".into(),
                ));
            }
            let mut full = trimmed.to_string();
            full.extend(std::iter::repeat_n('0', zeros));
            let val: i128 = full
                .parse()
                .map_err(|_| ToonDbError::ConstraintViolation("DECIMAL 범위 초과".into()))?;
            let signed = if neg { -val } else { val };
            return Ok(Self {
                coeff: signed,
                scale: 0,
            }
            .normalized());
        }
        if raw_scale as u8 > MAX_DECIMAL_SCALE || trimmed.len() > MAX_DECIMAL_PRECISION {
            return Err(ToonDbError::ConstraintViolation(
                "DECIMAL 정밀도 또는 소수 자릿수 상한 초과".into(),
            ));
        }
        let val: i128 = trimmed
            .parse()
            .map_err(|_| ToonDbError::ConstraintViolation("DECIMAL 범위 초과".into()))?;
        let signed = if neg { -val } else { val };
        Ok(Self {
            coeff: signed,
            scale: raw_scale as u8,
        }
        .normalized())
    }

    pub fn normalized(mut self) -> Self {
        if self.coeff == 0 {
            return Self::ZERO;
        }
        while self.scale > 0 && self.coeff % 10 == 0 {
            self.coeff /= 10;
            self.scale -= 1;
        }
        self
    }

    pub fn round_scale(self, target_scale: u8) -> Result<Self, ToonDbError> {
        if target_scale > MAX_DECIMAL_SCALE {
            return Err(ToonDbError::ConstraintViolation(
                "DECIMAL 소수 자릿수 상한 초과".into(),
            ));
        }
        if self.scale <= target_scale {
            return Ok(self);
        }
        let drop_digits = (self.scale - target_scale) as u32;
        let div = pow10_i128(drop_digits)?;
        let q = self.coeff / div;
        let rem = (self.coeff % div).abs();
        let half = div / 2;
        let rounded = if rem >= half {
            if self.coeff >= 0 {
                q.checked_add(1)
            } else {
                q.checked_sub(1)
            }
            .ok_or_else(|| ToonDbError::ConstraintViolation("DECIMAL 반올림 오버플로".into()))?
        } else {
            q
        };
        Ok(Self {
            coeff: rounded,
            scale: target_scale,
        }
        .normalized())
    }

    pub fn fit_precision_scale(
        self,
        precision: Option<u16>,
        scale: Option<u16>,
    ) -> Result<Self, ToonDbError> {
        let mut out = if let Some(s) = scale {
            let s_u8 = u8::try_from(s)
                .map_err(|_| ToonDbError::ConstraintViolation("DECIMAL scale 범위 초과".into()))?;
            self.round_scale(s_u8)?
        } else {
            self.normalized()
        };
        if let Some(p) = precision {
            let s = scale.unwrap_or(u16::from(out.scale));
            if p == 0 || p as usize > MAX_DECIMAL_PRECISION || s > p {
                return Err(ToonDbError::ConstraintViolation(format!(
                    "유효하지 않은 NUMERIC({p}, {s}) 스펙입니다"
                )));
            }
            let max_int_digits = (p - s) as u32;
            let s_u8 = s as u8;
            let scaled_abs = if out.scale < s_u8 {
                out.coeff
                    .unsigned_abs()
                    .checked_mul(pow10_u128(u32::from(s_u8 - out.scale))?)
                    .ok_or_else(|| {
                        ToonDbError::ConstraintViolation("NUMERIC 자릿수 오버플로".into())
                    })?
            } else {
                out.coeff.unsigned_abs() / pow10_u128(u32::from(out.scale - s_u8))?
            };
            let limit = pow10_u128(u32::from(s_u8) + max_int_digits)?;
            if scaled_abs >= limit {
                return Err(ToonDbError::ConstraintViolation(format!(
                    "NUMERIC({p}, {s}) 정수부 자릿수 초과"
                )));
            }
            out = out.normalized();
        }
        Ok(out)
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, ToonDbError> {
        let (a, b, scale) = align_scales(self, rhs)?;
        let sum = a
            .checked_add(b)
            .ok_or_else(|| ToonDbError::ConstraintViolation("DECIMAL 덧셈 오버플로".into()))?;
        Ok(Self { coeff: sum, scale }.normalized())
    }

    pub fn checked_sub(self, rhs: Self) -> Result<Self, ToonDbError> {
        let (a, b, scale) = align_scales(self, rhs)?;
        let diff = a
            .checked_sub(b)
            .ok_or_else(|| ToonDbError::ConstraintViolation("DECIMAL 뺄셈 오버플로".into()))?;
        Ok(Self { coeff: diff, scale }.normalized())
    }

    pub fn checked_mul(self, rhs: Self) -> Result<Self, ToonDbError> {
        let prod = self
            .coeff
            .checked_mul(rhs.coeff)
            .ok_or_else(|| ToonDbError::ConstraintViolation("DECIMAL 곱셈 오버플로".into()))?;
        let total_scale = self.scale.saturating_add(rhs.scale);
        if total_scale > MAX_DECIMAL_SCALE {
            let trim = (total_scale - MAX_DECIMAL_SCALE) as u32;
            let div = pow10_i128(trim)?;
            return Ok(Self {
                coeff: prod / div,
                scale: MAX_DECIMAL_SCALE,
            }
            .normalized());
        }
        Ok(Self {
            coeff: prod,
            scale: total_scale,
        }
        .normalized())
    }

    pub fn checked_div(self, rhs: Self, result_scale: u8) -> Result<Self, ToonDbError> {
        if rhs.coeff == 0 {
            return Err(ToonDbError::ConstraintViolation(
                "DECIMAL 0으로 나눌 수 없습니다".into(),
            ));
        }
        let shift = i32::from(result_scale) + i32::from(rhs.scale) - i32::from(self.scale);
        let scaled_num = if shift >= 0 {
            self.coeff
                .checked_mul(pow10_i128(shift as u32)?)
                .ok_or_else(|| ToonDbError::ConstraintViolation("DECIMAL 나눗셈 오버플로".into()))?
        } else {
            self.coeff / pow10_i128((-shift) as u32)?
        };
        let q = scaled_num / rhs.coeff;
        Ok(Self {
            coeff: q,
            scale: result_scale.min(MAX_DECIMAL_SCALE),
        }
        .normalized())
    }

    pub fn to_canonical_string(self) -> String {
        let norm = self.normalized();
        if norm.coeff == 0 {
            return "0".into();
        }
        let neg = norm.coeff < 0;
        let abs_str = norm.coeff.unsigned_abs().to_string();
        let scale = norm.scale as usize;
        let mut out = if neg {
            String::from("-")
        } else {
            String::new()
        };
        if scale == 0 {
            out.push_str(&abs_str);
            return out;
        }
        if abs_str.len() <= scale {
            out.push_str("0.");
            out.extend(std::iter::repeat_n('0', scale - abs_str.len()));
            out.push_str(&abs_str);
        } else {
            let split = abs_str.len() - scale;
            out.push_str(&abs_str[..split]);
            out.push('.');
            out.push_str(&abs_str[split..]);
        }
        out
    }

    pub fn to_f64(self) -> f64 {
        let div = 10_f64.powi(i32::from(self.scale));
        (self.coeff as f64) / div
    }
}

impl Ord for Decimal {
    fn cmp(&self, other: &Self) -> Ordering {
        if let Ok((a, b, _)) = align_scales(*self, *other) {
            return a.cmp(&b);
        }
        self.to_f64().total_cmp(&other.to_f64())
    }
}

impl PartialOrd for Decimal {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn split_exponent(body: &str) -> Result<(&str, i32), ToonDbError> {
    if let Some((m, e)) = body.split_once(['e', 'E']) {
        let exp: i32 = e
            .trim()
            .parse()
            .map_err(|_| ToonDbError::TypeMismatch(format!("유효하지 않은 DECIMAL 지수: {e}")))?;
        Ok((m, exp))
    } else {
        Ok((body, 0))
    }
}

fn align_scales(a: Decimal, b: Decimal) -> Result<(i128, i128, u8), ToonDbError> {
    let target = a.scale.max(b.scale);
    let ac = if a.scale < target {
        a.coeff
            .checked_mul(pow10_i128(u32::from(target - a.scale))?)
            .ok_or_else(|| {
                ToonDbError::ConstraintViolation("DECIMAL 스케일 정렬 오버플로".into())
            })?
    } else {
        a.coeff
    };
    let bc = if b.scale < target {
        b.coeff
            .checked_mul(pow10_i128(u32::from(target - b.scale))?)
            .ok_or_else(|| {
                ToonDbError::ConstraintViolation("DECIMAL 스케일 정렬 오버플로".into())
            })?
    } else {
        b.coeff
    };
    Ok((ac, bc, target))
}

fn pow10_i128(exp: u32) -> Result<i128, ToonDbError> {
    10_i128
        .checked_pow(exp)
        .ok_or_else(|| ToonDbError::ConstraintViolation("DECIMAL 10^n 오버플로".into()))
}

fn pow10_u128(exp: u32) -> Result<u128, ToonDbError> {
    10_u128
        .checked_pow(exp)
        .ok_or_else(|| ToonDbError::ConstraintViolation("DECIMAL u128 10^n 오버플로".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decimal_arithmetic_precision_and_order() {
        let a = Decimal::parse("10.500").unwrap();
        let b = Decimal::parse("10.5").unwrap();
        assert_eq!(a, b);
        assert_eq!(a.to_canonical_string(), "10.5");

        let sum = Decimal::parse("0.1")
            .unwrap()
            .checked_add(Decimal::parse("0.2").unwrap())
            .unwrap();
        assert_eq!(sum.to_canonical_string(), "0.3");

        let d = Decimal::parse("2").unwrap();
        let ten = Decimal::parse("10").unwrap();
        assert!(d < ten);

        assert!(Decimal::parse("999.99")
            .unwrap()
            .fit_precision_scale(Some(4), Some(2))
            .is_err());
        assert_eq!(
            Decimal::parse("12.345")
                .unwrap()
                .fit_precision_scale(Some(6), Some(2))
                .unwrap()
                .to_canonical_string(),
            "12.35"
        );
    }
}
