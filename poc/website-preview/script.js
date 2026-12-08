const toggle = document.querySelector(".nav-toggle");
const navigation = document.querySelector("#navigation");
const mobile = window.matchMedia("(max-width: 680px)");

function setMenu(open) {
  navigation.hidden = mobile.matches && !open;
  toggle.setAttribute("aria-expanded", String(open));
}

function syncNavigation() {
  toggle.hidden = !mobile.matches;
  setMenu(false);
}

toggle.addEventListener("click", () => setMenu(navigation.hidden));
navigation.addEventListener("click", (event) => {
  if (mobile.matches && event.target.closest("a")) {
    const destination = document.querySelector(event.target.hash);
    setMenu(false);
    destination.tabIndex = -1;
    destination.focus({ preventScroll: true });
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && mobile.matches && !navigation.hidden) {
    setMenu(false);
    toggle.focus();
  }
});
mobile.addEventListener("change", syncNavigation);
syncNavigation();

const inquiry = document.querySelector("#inquiry");
const draft = document.querySelector("#draft");
const draftText = document.querySelector("#draft-text");
const status = document.querySelector("#inquiry-status");
inquiry.querySelector("button").disabled = false;

inquiry.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = new FormData(inquiry);
  draftText.value = [
    "Hello Aruna Catering,",
    values.get("event").trim(),
    [values.get("name").trim(), values.get("email").trim()].join("\n"),
  ].join("\n\n");
  draft.hidden = false;
  status.textContent =
    "Sample inquiry ready to copy. This preview does not send messages.";
});

inquiry.addEventListener("input", (event) => {
  if (event.target === draftText) return;
  draft.hidden = true;
  status.textContent = "";
});
