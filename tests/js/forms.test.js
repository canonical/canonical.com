/** @jest-environment jsdom */

jest.mock("../../static/js/prepare-form-inputs", () => ({
  prepareInputFields: jest.fn(),
}));

describe("form submission cookie fields", () => {
  let form;

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <form action="https://ubuntu.com/marketo/submit" method="post">
        <input type="hidden" name="formid" value="1234">
        <input type="radio" name="_radio_interest" value="cloud" checked>
        <input type="checkbox" name="_checkbox_interest" value="support" checked>
        <button type="submit">Submit</button>
      </form>
    `;
    form = document.querySelector("form");
    require("../../static/js/forms");
  });

  afterEach(() => {
    document.cookie.split(";").forEach((cookie) => {
      const name = cookie.split("=")[0].trim();
      document.cookie = `${name}=;max-age=0;path=/`;
    });
    document.body.innerHTML = "";
  });

  function submitForm() {
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    );
    return new FormData(form);
  }

  it.each(["all", "performance", "functionality", "essential", "unset"])(
    "submits the current %s consent value as a hidden field",
    (consent) => {
      document.cookie = `_cookies_accepted=${consent};path=/`;

      const data = submitForm();

      expect(data.getAll("_cookies_accepted")).toEqual([consent]);
      expect(form.querySelector('[name="_cookies_accepted"]').type).toBe(
        "hidden"
      );
      expect(data.has("_radio_interest")).toBe(false);
      expect(data.has("_checkbox_interest")).toBe(false);
      expect(data.get("formid")).toBe("1234");
    }
  );

  it("does not invent consent when the cookie is absent", () => {
    expect(submitForm().has("_cookies_accepted")).toBe(false);
  });

  it("reads consent at submission time rather than initialization", () => {
    document.cookie = "_cookies_accepted=all;path=/";
    submitForm();

    document.cookie = "_cookies_accepted=essential;path=/";

    expect(submitForm().getAll("_cookies_accepted")).toEqual(["essential"]);
  });

  it("preserves the existing cookie fields", () => {
    const cookies = {
      user_id: "visitor-id",
      consent_info: '{"analytics_storage":"granted"}',
      utms: "utm_source%3Atest%26utm_medium%3Aemail",
    };
    Object.entries(cookies).forEach(([name, value]) => {
      document.cookie = `${name}=${value};path=/`;
    });
    document.cookie = "_cookies_accepted=all;path=/";

    const data = submitForm();

    Object.entries(cookies).forEach(([name, value]) => {
      expect(data.get(name)).toBe(value);
    });
  });
});

describe("required checkbox fieldsets", () => {
  let submitButton;

  function checkbox(id) {
    return document.getElementById(id);
  }

  function toggle(id, checked) {
    const input = checkbox(id);
    input.checked = checked;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <form>
        <fieldset class="js-required-checkbox">
          <input type="checkbox" id="a1">
          <input type="checkbox" id="a2">
        </fieldset>
        <fieldset class="js-required-checkbox">
          <input type="checkbox" id="b1">
        </fieldset>
        <button type="submit" class="no-loader">Submit</button>
      </form>
    `;
    submitButton = document.querySelector("button[type='submit']");
    require("../../static/js/forms");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("starts disabled when no required fieldset is answered", () => {
    expect(submitButton.disabled).toBe(true);
  });

  it("stays disabled while another required fieldset is empty", () => {
    toggle("a1", true);
    expect(submitButton.disabled).toBe(true);
  });

  it("enables once every required fieldset has a selection", () => {
    toggle("a1", true);
    toggle("b1", true);
    expect(submitButton.disabled).toBe(false);
  });

  it("disables again when a fieldset loses its last selection", () => {
    toggle("a1", true);
    toggle("b1", true);
    toggle("b1", false);
    expect(submitButton.disabled).toBe(true);
  });

  it("stays enabled while a fieldset still has another selection", () => {
    toggle("a1", true);
    toggle("a2", true);
    toggle("b1", true);
    toggle("a1", false);
    expect(submitButton.disabled).toBe(false);
  });

  it("starts enabled when every required fieldset is already checked", () => {
    jest.resetModules();
    document.body.innerHTML = `
      <form>
        <fieldset class="js-required-checkbox">
          <input type="checkbox" id="p1" checked>
        </fieldset>
        <fieldset class="js-required-checkbox">
          <input type="checkbox" id="p2" checked>
        </fieldset>
        <button type="submit" class="no-loader">Submit</button>
      </form>
    `;
    require("../../static/js/forms");

    expect(document.querySelector("button[type='submit']").disabled).toBe(
      false
    );
  });

  it("only changes the submit button of its own form", () => {
    jest.resetModules();
    document.body.innerHTML = `
      <form id="other">
        <button type="submit" class="js-submit-button no-loader">Sign up</button>
      </form>
      <form id="contact">
        <fieldset class="js-required-checkbox">
          <input type="checkbox" id="c1">
        </fieldset>
        <button type="submit" class="js-submit-button no-loader">Submit</button>
      </form>
    `;
    require("../../static/js/forms");
    const otherButton = document.querySelector("#other button");
    const contactButton = document.querySelector("#contact button");

    expect(contactButton.disabled).toBe(true);
    toggle("c1", true);
    expect(contactButton.disabled).toBe(false);
    expect(otherButton.disabled).toBe(false);
  });
});
