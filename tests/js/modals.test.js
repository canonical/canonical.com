/** @jest-environment jsdom */

const MODAL_ID = "test-modal";

function renderPage() {
  document.body.innerHTML = `
    <a class="js-invoke-modal" href="/contact-us" aria-controls="${MODAL_ID}">
      <h4>Tell us more about your needs</h4>
    </a>
    <div class="p-modal" id="${MODAL_ID}" style="display: none">
      <div class="p-modal__dialog js-modal-content">
        <button class="p-modal-close-button" aria-controls="${MODAL_ID}">
          <span>Close</span>
        </button>
      </div>
    </div>
  `;
}

function modalDisplay() {
  return document.getElementById(MODAL_ID).style.display;
}

describe("modal click handling", () => {
  beforeAll(() => {
    renderPage();
    require("../../static/js/modals.js");
  });

  beforeEach(() => {
    renderPage();
  });

  it("opens and closes the modal when the trigger elements are clicked", () => {
    document.querySelector(".js-invoke-modal").click();
    expect(modalDisplay()).toBe("flex");

    document.querySelector(".p-modal-close-button").click();
    expect(modalDisplay()).toBe("none");
  });

  it("opens the modal when the click lands on a child of the trigger", () => {
    document.querySelector(".js-invoke-modal h4").click();
    expect(modalDisplay()).toBe("flex");

    document.querySelector(".p-modal-close-button").click();
    expect(modalDisplay()).toBe("none");
  });

  it("closes the modal when the click lands on a child of the close button", () => {
    document.querySelector(".js-invoke-modal").click();
    expect(modalDisplay()).toBe("flex");

    document.querySelector(".p-modal-close-button span").click();
    expect(modalDisplay()).toBe("none");
  });

  it("returns focus to the trigger when the modal closes", () => {
    const trigger = document.querySelector(".js-invoke-modal");
    const closeButton = document.querySelector(".p-modal-close-button");
    trigger.focus();
    trigger.click();
    closeButton.focus();

    closeButton.click();

    expect(document.activeElement).toBe(trigger);
  });
});

describe("custom field message with more than one form", () => {
  function renderForm(id, answer) {
    return `
      <form id="${id}" data-js-form-custom-fields>
        <div class="js-formfield">
          <h5 class="p-heading--5">What do you need?</h5>
          <input type="text" value="${answer}" />
        </div>
        <textarea id="Comments_from_lead__c" name="Comments_from_lead__c"></textarea>
      </form>
    `;
  }

  beforeAll(() => {
    document.body.innerHTML =
      renderForm("first", "First answer") +
      renderForm("second", "Second answer");
    document.dispatchEvent(new Event("DOMContentLoaded"));
  });

  function submit(id) {
    document
      .getElementById(id)
      .dispatchEvent(new Event("submit", { cancelable: true }));
  }

  function comments(id) {
    return document.querySelector(`#${id} textarea`).value;
  }

  it("writes the message into the textarea of the submitted form", () => {
    submit("second");

    expect(comments("second")).toContain("Second answer");
    expect(comments("first")).toBe("");
  });

  it("only includes fields from the submitted form", () => {
    submit("first");

    expect(comments("first")).toContain("First answer");
    expect(comments("first")).not.toContain("Second answer");
  });
});
