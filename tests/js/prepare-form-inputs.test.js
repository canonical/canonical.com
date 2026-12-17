/** @jest-environment jsdom */

jest.mock("intl-tel-input", () =>
  jest.fn(() => ({ isValidNumber: jest.fn().mockReturnValue(true) }))
);

import { setupIntlTelInput } from "../../static/js/prepare-form-inputs.js";

// Fields that intlTelInput is allowed to submit as hidden inputs.
// Matches ALLOWED_HIDDEN_FIELDS in tests/helpers.py.
const ALLOWED_HIDDEN_FIELDS = new Set(["phone"]);

describe("setupIntlTelInput", () => {
  let intlTelInput;

  beforeEach(() => {
    intlTelInput = jest.requireMock("intl-tel-input");
    intlTelInput.mockClear();
    document.body.innerHTML = "";
  });

  function renderPhoneInput() {
    const wrapper = document.createElement("div");
    wrapper.innerHTML =
      '<div class="iti"><input type="tel" name="phone" /></div>';
    document.body.appendChild(wrapper);
    return wrapper.querySelector("input");
  }

  it("hiddenInput callback only returns allowed field names", () => {
    const phoneInput = renderPhoneInput();

    setupIntlTelInput("gb", phoneInput);

    const config = intlTelInput.mock.calls[0][1];
    const hiddenFields = config.hiddenInput();

    Object.keys(hiddenFields).forEach((key) => {
      expect(ALLOWED_HIDDEN_FIELDS.has(key)).toBe(true);
    });
  });

  it("validates each phone input against its own instance", () => {
    const firstInput = renderPhoneInput();
    const secondInput = renderPhoneInput();

    setupIntlTelInput("gb", firstInput);
    setupIntlTelInput("gb", secondInput);

    const [first, second] = intlTelInput.mock.results.map((r) => r.value);
    first.isValidNumber.mockReturnValue(false);

    firstInput.dispatchEvent(new Event("blur"));
    secondInput.dispatchEvent(new Event("blur"));

    expect(first.isValidNumber).toHaveBeenCalledTimes(1);
    expect(second.isValidNumber).toHaveBeenCalledTimes(1);
    expect(firstInput.closest(".p-form-validation").classList).toContain(
      "is-error"
    );
    expect(secondInput.closest(".p-form-validation").classList).not.toContain(
      "is-error"
    );
  });
});
