#![forbid(unsafe_code)]
//! 한국 음력 변환기 (양력 1900-01-01 ~ 2050-12-31, `korean-lunar-calendar@0.4.0` MIT 데이터).
//! Copyright (c) 2022 Jinil Lee (MIT License).
//! 비트 레이아웃: bit 30 = 양력 윤년, bits 17..=25 = 음력 연일수, bit 16 = 윤달 30일 여부,
//! bits 12..=15 = 윤달 월(0..12), bits 0..=11 = 각 월(1..=12) 30일 여부.

const LUNAR_BASE_YEAR: i32 = 1899;
const CUM_LUNAR_DAYS_BEFORE_1899: i64 = 328350;
const CUM_SOLAR_DAYS_BEFORE_1899: i64 = 328353;
const SOLAR_LUNAR_DAY_DIFF: i64 = 43;
const SOLAR_DAYS: [u32; 12] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const LUNAR_DATA_1899_2050: [u32; 152] = [
    0x82c60ab5, 0x830084bd, 0x82c404ae, 0x82c60a57, 0x82fe554d, 0xc2c40d26,
    0x82c60d95, 0x83014655, 0x82c4056a, 0xc2c609ad, 0x8300255d, 0x82c404ae,
    0x83006a5b, 0xc2c40a4d, 0x82c40d25, 0x83005da9, 0x82c60b55, 0xc2c4056a,
    0x83002ada, 0x82c6095d, 0x830074bb, 0xc2c4049b, 0x82c40a4b, 0x83005b4b,
    0x82c406a9, 0xc2c40ad4, 0x83024bb5, 0x82c402b6, 0x82c6095b, 0xc3002537,
    0x82c40497, 0x82fe6656, 0x82c40e4a, 0xc2c60ea5, 0x830156a9, 0x82c605b5,
    0x82c402b6, 0xc30138ae, 0x82c4092e, 0x83017c8d, 0x82c40c95, 0xc2c40d4a,
    0x83016d8a, 0x82c60b69, 0x82c6056d, 0xc301425b, 0x82c4025d, 0x82c4092d,
    0x83002d2b, 0xc2c40a95, 0x83007d55, 0x82c40b4a, 0x82c60b55, 0xc3015555,
    0x82c604db, 0x82c4025b, 0x83013857, 0xc2c4052b, 0x83008a9b, 0x82c40695,
    0x82c406aa, 0xc3006aea, 0x82c60ab5, 0x82c404b6, 0x83004aae, 0xc2c60a57,
    0x82c40527, 0x82fe3726, 0x82c60d95, 0xc30076b5, 0x82c4056a, 0x82c609ad,
    0x830054dd, 0xc2c404ae, 0x82c40a4e, 0x83004d4d, 0x82c40d25, 0xc3008d59,
    0x82c40b54, 0x82c60d6a, 0x8301695a, 0xc2c6095b, 0x82c4049b, 0x83004a9b,
    0x82c40a4b, 0xc300ab27, 0x82c406a5, 0x82c406d4, 0x83026b75, 0xc2c402b6,
    0x82c6095b, 0x830054b7, 0x82c40497, 0xc2c4064b, 0x82fe374a, 0x82c60ea5,
    0x830086d9, 0xc2c605ad, 0x82c402b6, 0x8300596e, 0x82c4092e, 0xc2c40c96,
    0x83004e95, 0x82c40d4a, 0x82c60da5, 0xc3002755, 0x82c4056c, 0x83027abb,
    0x82c4025d, 0xc2c4092d, 0x83005cab, 0x82c40a95, 0x82c40b4a, 0xc3013b4a,
    0x82c60b55, 0x8300955d, 0x82c404ba, 0xc2c60a5b, 0x83005557, 0x82c4052b,
    0x82c40a95, 0xc3004b95, 0x82c406aa, 0x82c60ad5, 0x830026b5, 0xc2c404b6,
    0x83006a6e, 0x82c60a57, 0x82c40527, 0xc2fe56a6, 0x82c60d93, 0x82c405aa,
    0x83003b6a, 0xc2c6096d, 0x8300b4af, 0x82c404ae, 0x82c40a4d, 0xc3016d0d,
    0x82c40d25, 0x82c40d52, 0x83005dd4, 0xc2c60b6a, 0x82c6096d, 0x8300255b,
    0x82c4049b, 0xc3007a57, 0x82c40a4b, 0x82c40b25, 0x83015b25, 0xc2c406d4,
    0x82c60ada, 0x830138b6,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct LunarDate {
    pub year: i32,
    pub month: u8,
    pub day: u8,
    pub intercalation: bool,
}

#[inline]
fn year_data(year: i32) -> u32 {
    LUNAR_DATA_1899_2050[(year - LUNAR_BASE_YEAR) as usize]
}

#[inline]
fn intercalation_month(data: u32) -> u32 {
    (data >> 12) & 0xF
}

#[inline]
fn lunar_year_days(year: i32) -> i64 {
    i64::from((year_data(year) >> 17) & 0x1FF)
}

#[inline]
fn lunar_month_days(year: i32, month: u32, is_intercalation: bool) -> i64 {
    let data = year_data(year);
    let is_big = if is_intercalation && intercalation_month(data) == month {
        ((data >> 16) & 1) > 0
    } else {
        ((data >> (12 - month)) & 1) > 0
    };
    if is_big { 30 } else { 29 }
}

fn lunar_days_before_year(year: i32) -> i64 {
    let mut days = CUM_LUNAR_DAYS_BEFORE_1899;
    for y in LUNAR_BASE_YEAR..=year {
        days += lunar_year_days(y);
    }
    days
}

fn lunar_abs_days(year: i32, month: u32, day: u32, is_intercalation: bool) -> i64 {
    let mut days = lunar_days_before_year(year - 1);
    for m in 1..month {
        days += lunar_month_days(year, m, false);
    }
    let leap = intercalation_month(year_data(year));
    if leap > 0 && leap < month {
        days += lunar_month_days(year, leap, true);
    } else if is_intercalation && leap == month {
        days += lunar_month_days(year, month, false);
    }
    days + i64::from(day)
}

#[inline]
fn is_solar_leap(year: i32) -> bool {
    ((year_data(year) >> 30) & 1) > 0
}

fn solar_abs_days(year: i32, month: u32, day: u32) -> i64 {
    let mut days = CUM_SOLAR_DAYS_BEFORE_1899;
    for y in LUNAR_BASE_YEAR..year {
        days += if is_solar_leap(y) { 366 } else { 365 };
    }
    for m in 1..month {
        days += i64::from(if m == 2 && is_solar_leap(year) { 29 } else { SOLAR_DAYS[(m - 1) as usize] });
    }
    days + i64::from(day) - SOLAR_LUNAR_DAY_DIFF
}

/// 양력 날짜(1900-01-01 ~ 2050-12-31)를 한국 음력 날짜와 윤달 여부로 변환한다.
pub(super) fn solar_to_lunar(solar_year: i32, solar_month: u32, solar_day: u32) -> Option<LunarDate> {
    if !(1900..=2050).contains(&solar_year) || !(1..=12).contains(&solar_month) {
        return None;
    }
    let day_limit = if solar_month == 2 && is_solar_leap(solar_year) {
        29
    } else {
        SOLAR_DAYS[(solar_month - 1) as usize]
    };
    if solar_day == 0 || solar_day > day_limit {
        return None;
    }
    let abs = solar_abs_days(solar_year, solar_month, solar_day);
    let lunar_year = if abs >= lunar_abs_days(solar_year, 1, 1, false) {
        solar_year
    } else {
        solar_year - 1
    };
    let leap = intercalation_month(year_data(lunar_year));
    for m in (1..=12_u32).rev() {
        let normal_start = lunar_abs_days(lunar_year, m, 1, false);
        if abs >= normal_start {
            let (is_intercalation, month_start) = if leap == m {
                let leap_start = lunar_abs_days(lunar_year, m, 1, true);
                if abs >= leap_start { (true, leap_start) } else { (false, normal_start) }
            } else {
                (false, normal_start)
            };
            let lunar_day = (abs - month_start + 1) as u8;
            return Some(LunarDate {
                year: lunar_year,
                month: m as u8,
                day: lunar_day,
                intercalation: is_intercalation,
            });
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    type LunarVector = ((i32, u32, u32), (i32, u8, u8, bool));
    const VECTORS: [LunarVector; 11] = [
    ((1900, 1, 1), (1899, 12, 1, false)),
    ((1900, 1, 31), (1900, 1, 1, false)),
    ((1984, 11, 22), (1984, 10, 30, false)),
    ((2024, 2, 10), (2024, 1, 1, false)),
    ((2024, 9, 1), (2024, 7, 29, false)),
    ((2025, 7, 25), (2025, 6, 1, true)),
    ((2025, 8, 23), (2025, 7, 1, false)),
    ((2026, 2, 17), (2026, 1, 1, false)),
    ((2026, 9, 20), (2026, 8, 10, false)),
    ((2033, 12, 22), (2033, 11, 1, true)),
    ((2050, 12, 31), (2050, 11, 18, false)),
    ];

    #[test]
    fn matches_korean_lunar_calendar_golden_vectors_and_bounds() {
        for ((sy, sm, sd), (ly, lm, ld, leap)) in VECTORS {
            assert_eq!(
                solar_to_lunar(sy, sm, sd),
                Some(LunarDate { year: ly, month: lm, day: ld, intercalation: leap }),
                "{sy}-{sm:02}-{sd:02}"
            );
        }
        assert!(solar_to_lunar(1899, 12, 31).is_none());
        assert!(solar_to_lunar(2051, 1, 1).is_none());
        assert!(solar_to_lunar(2025, 2, 29).is_none());
        assert!(solar_to_lunar(2024, 2, 29).is_some());
    }
}
