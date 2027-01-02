#![forbid(unsafe_code)]

//! Paid-order replay never constitutes a new confirmation. Cached results need
//! the stored exact key; an unbound Toss record requires verified GET query-back.

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum PaidReplay {
    NotPaid,
    Cached,
    QueryOnly,
    RejectUnboundMock,
}

pub(crate) fn classify(
    status: &str,
    provider: &str,
    stored_key: Option<&str>,
    supplied_key: &str,
    verified: bool,
) -> PaidReplay {
    if !matches!(status, "DONE" | "PARTIAL_CANCELED") {
        return PaidReplay::NotPaid;
    }
    let bound = !supplied_key.is_empty() && stored_key == Some(supplied_key);
    if provider == "mock" {
        return if bound { PaidReplay::Cached } else { PaidReplay::RejectUnboundMock };
    }
    if verified && bound {
        PaidReplay::Cached
    } else {
        PaidReplay::QueryOnly
    }
}

#[cfg(test)]
mod tests {
    use super::{classify, PaidReplay};

    #[test]
    fn exact_paid_key_controls_cached_result_not_confirm() {
        for status in ["DONE", "PARTIAL_CANCELED"] {
            assert_eq!(classify(status, "toss", Some("pk"), "pk", true), PaidReplay::Cached);
            assert_eq!(classify(status, "toss", Some("pk"), "pk", false), PaidReplay::QueryOnly);
            assert_eq!(classify(status, "toss", None, "pk", true), PaidReplay::QueryOnly);
            assert_eq!(classify(status, "toss", Some("other"), "pk", true), PaidReplay::QueryOnly);
            assert_eq!(classify(status, "mock", Some("pk"), "pk", false), PaidReplay::Cached);
            assert_eq!(classify(status, "mock", None, "pk", false), PaidReplay::RejectUnboundMock);
            assert_eq!(classify(status, "mock", Some("other"), "pk", true), PaidReplay::RejectUnboundMock);
        }
    }

    #[test]
    fn nonpaid_order_retains_existing_provider_admission_policy() {
        for status in ["READY", "IN_PROGRESS", "WAITING_FOR_DEPOSIT", "ABORTED", "EXPIRED"] {
            assert_eq!(classify(status, "toss", None, "pk", false), PaidReplay::NotPaid);
            assert_eq!(classify(status, "mock", Some("pk"), "pk", false), PaidReplay::NotPaid);
        }
    }
}
