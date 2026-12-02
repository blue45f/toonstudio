// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdultOverlay } from "./adult-overlay";
import { AgeGateModal, YOUTH_PROTECTION_ART16_NOTICE } from "./age-gate-modal";
import {
  ADULT_CERTIFIED_VERIFICATION_ENABLED,
  useApp,
} from "@/shared/lib/store";

describe("Youth Protection Act Art. 16 fail-closed 19+ gate", () => {
  beforeEach(() => {
    useApp.setState({
      adultVerified: false,
      adultBirthdate: null,
      ageGateOpen: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("blocks 19+ unblur via self-typed birthdate or direct state mutation", () => {
    expect(ADULT_CERTIFIED_VERIFICATION_ENABLED).toBe(false);
    expect(useApp.getState().verifyAdultBirthdate("1985-05-05")).toBe(false);
    expect(useApp.getState().adultVerified).toBe(false);
    expect(useApp.getState().adultBirthdate).toBeNull();

    // Force client state tamper attempt
    useApp.setState({ adultVerified: true });
    render(<AdultOverlay />);

    expect(screen.getByText("19세 이상 비노출")).toBeTruthy();
    expect(screen.getByRole("button", { name: "본인확인 안내" })).toBeTruthy();
  });

  it("renders statutory Art. 16 notice without any birthdate input in AgeGateModal", () => {
    render(
      <>
        <AdultOverlay />
        <AgeGateModal />
      </>,
    );

    fireEvent.click(screen.getByRole("button", { name: "본인확인 안내" }));

    expect(screen.getByText("19세 이상 이용가 접근 제한")).toBeTruthy();
    expect(screen.getByText(YOUTH_PROTECTION_ART16_NOTICE)).toBeTruthy();
    expect(document.querySelector('input[type="date"], input[type="number"]')).toBeNull();
  });
});
