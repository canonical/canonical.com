import intlTelInput from "intl-tel-input";

/**
 * Initializes phone input field with intlTelInput and pre-fills the country input based on the user's timezone.
 *
 * @param {HTMLElement} phoneInput - The input element for the phone number.
 * @param {HTMLElement} countryInput - The select element for the country.
 */
export async function prepareInputFields(phoneInput, countryInput) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const response = await fetch(`/user-country-tz.json?tz=${timezone}`);
  if (!response.ok) {
    throw new Error(`HTTP error with status: ${response.status}`);
  }

  const data = await response.json();
  const countryCode = data.country_code || "gb";

  if (phoneInput) {
    setupIntlTelInput(countryCode, phoneInput);
  }
  if (countryInput) {
    const noPreselect = countryInput
      .closest("form")
      ?.hasAttribute("data-no-preselect-country");
    preFormatCountry(countryCode, countryInput, noPreselect);
  }
}

/**
 * Sets the value of the country input field, or moves the detected country
 * to the top of the list without selecting it when noPreselect is true.
 *
 * @param {string} countryCode - ISO country code to set as the value.
 * @param {HTMLSelectElement} countryInput - The select element for the country.
 * @param {boolean} noPreselect - If true, moves the detected country to the top of the list without selecting it.
 */
function preFormatCountry(countryCode, countryInput, noPreselect) {
  if (noPreselect) {
    const matchingOption = countryInput.querySelector(
      `option[value="${countryCode.toUpperCase()}"]`
    );
    if (matchingOption) {
      const selectOption = countryInput.querySelector('option[value=""]');
      if (selectOption) {
        selectOption.after(matchingOption);
      }
    }
  } else {
    countryInput.value = countryCode;
  }
}

/**
 * Configures intlTelInput.
 *
 * @param {string} countryCode - ISO country code for initializing the plugin.
 * @param {HTMLInputElement} phoneInput - The input element for the phone number.
 */
export function setupIntlTelInput(countryCode, phoneInput) {
  const inputName = phoneInput.name;
  const iti = intlTelInput(phoneInput, {
    utilsScript: "/static/js/modules/intl-tel-input/utils.js",
    separateDialCode: true,
    hiddenInput: () => ({ phone: inputName }),
    initialCountry: countryCode,
  });

  phoneInput.removeAttribute("name"); // Ensure only the hidden input is submitted.
  addInputValidation(phoneInput, iti);
}

/**
 * Creates and returns an error message.
 *
 * @returns {HTMLElement} errorElement - The error message element.
 *
 */
function createErrorMessage() {
  const errorElement = document.createElement("div");
  errorElement.id = "invalid-number-message";
  errorElement.className = "p-form-validation__message";
  errorElement.style.marginTop = ".5rem";
  errorElement.textContent = "Please enter a valid number.";
  errorElement.setAttribute("role", "alert");
  return errorElement;
}

/**
 * Validates the phone number and shows or hides the error message accordingly.
 *
 * @param {HTMLInputElement} phoneInput - The input element for the phone number.
 * @param {HTMLElement} errorElement - The error message element.
 * @param {object} iti - The intlTelInput instance for this phone input.
 */
function validateInput(phoneInput, errorElement, iti) {
  resetErrorState(errorElement, phoneInput);
  const isValid = isValidNumber(phoneInput.value.trim(), iti);
  if (!isValid) {
    phoneInput.parentNode.parentNode.classList.add("is-error");
    phoneInput.parentNode.after(errorElement);
  }
}

/**
 * Checks the phone number is valid.
 *
 * @param {string} number - The phone number to validate.
 * @param {object} iti - The intlTelInput instance for this phone input.
 * @returns {boolean} - True if the number is valid, otherwise false.
 */
function isValidNumber(number, iti) {
  if (iti) return iti.isValidNumber();
  const pattern = /^(?=[^a-zA-Z]*$)[0-9\s.\-()/,]{4,25}$/;
  return pattern.test(number);
}

/**
 * Resets the error states.
 *
 * @param {HTMLElement} errorElement - The error message element to remove.
 */
function resetErrorState(errorElement, phoneInput) {
  phoneInput.parentNode.parentNode.classList.remove("is-error");
  if (errorElement?.parentNode) {
    errorElement.remove();
  }
}

/**
 * Adds validation logic and styling to the phone input field.
 *
 * @param {HTMLInputElement} phoneInput - The input element for the phone number.
 * @param {object} iti - The intlTelInput instance for this phone input.
 */
function addInputValidation(phoneInput, iti) {
  const mobileInput = phoneInput.closest(".iti");
  /** @type {Element} */
  const mobileParent = mobileInput.parentNode;
  mobileParent.classList.add("p-form-validation");
  phoneInput.classList.add("p-form-validation__input");
  phoneInput.setAttribute("aria-describedby", "invalid-number-message");

  const errorElement = createErrorMessage();
  phoneInput.addEventListener("blur", () =>
    validateInput(phoneInput, errorElement, iti)
  );
  phoneInput.addEventListener("change", () =>
    resetErrorState(errorElement, phoneInput)
  );
  phoneInput.addEventListener("keyup", () =>
    resetErrorState(errorElement, phoneInput)
  );
}

/**
 * Initializes 'other' inputs. Where selecting the input triggers a textarea to appear.
 */
function setupOtherInputs() {
  const otherTextarea = document.querySelectorAll(".js-other-input");
  otherTextarea.forEach((textarea) => {
    /** @type {HTMLTextAreaElement} */
    const typedTextarea = textarea;
    /** @type {HTMLInputElement | null} */
    const triggerInputEle = document.querySelector(
      `#${typedTextarea.dataset.inputId}`
    );
    document
      .querySelectorAll(`[name=${triggerInputEle.name}]`)
      .forEach((input) => {
        /** @type {HTMLInputElement} */
        const typedInput = input;
        typedInput.onclick = () => {
          if (typedInput.type === "radio") {
            if (typedInput == triggerInputEle) {
              typedTextarea.classList.remove("u-hide");
            } else {
              typedTextarea.value = "";
              typedTextarea.classList.add("u-hide");
            }
          } else if (typedInput.type === "checkbox") {
            if (typedInput === triggerInputEle) {
              if (typedInput.checked) {
                typedTextarea.classList.remove("u-hide");
              } else {
                typedTextarea.value = "";
                typedTextarea.classList.add("u-hide");
              }
            }
          }
        };
      });
    typedTextarea.addEventListener("input", () => {
      triggerInputEle.value = typedTextarea.value;
    });
  });
}
setupOtherInputs();

export default {
  prepareInputFields,
  setupIntlTelInput,
};
