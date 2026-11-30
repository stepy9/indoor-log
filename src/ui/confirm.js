// A question in the app's own dialog rather than the browser's: a title, a line under it and two buttons, the
// one that goes ahead marked as such. Resolves true when it goes ahead, false on the other button, the cross or
// Escape.
import { node } from "./dom.js";
import { t } from "./context.js";


// The same dialog asking for one line of text: resolves the text (trimmed) on the button going ahead, null
// otherwise. check(text) false marks the field and holds the button back.
export function inputDialog({ title, text = "", label = "", value = "", placeholder = "", ok, cancel = t("cancel"), check = () => true }) {
  return new Promise((resolve) => {
    const dialog = node("dialog", { class: "intervals-dialog excuse-dialog confirm-dialog" });
    const head = node("div", { class: "dialog-head" });
    head.append(node("h2", {}, title));
    const field = node("label", { class: "settings-field" });
    const input = node("input", { type: "text", inputmode: "url", placeholder });
    input.value = value;
    field.append(node("span", {}, label), input);
    const actions = node("div", { class: "dialog-actions" });
    const back = node("button", { type: "button", class: "outline-button" }, cancel);
    const go = node("button", { type: "button", class: "export-button" }, ok);
    actions.append(node("span", { class: "dialog-spacer" }), back, go);
    const valid = () => {
      const fine = check(input.value.trim());
      if (fine) input.removeAttribute("aria-invalid");
      else input.setAttribute("aria-invalid", "true");
      go.disabled = !fine;
      return fine;
    };
    input.addEventListener("input", valid);
    let answer = null;
    back.addEventListener("click", () => dialog.close());
    const submit = () => {
      if (!valid()) return;
      answer = input.value.trim();
      dialog.close();
    };
    go.addEventListener("click", submit);
    input.addEventListener("keydown", (event) => { if (event.key === "Enter") submit(); });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(answer);
    });
    dialog.append(head, ...(text ? [node("p", { class: "field-note" }, text)] : []), field, actions);
    document.body.append(dialog);
    dialog.showModal();
    valid();
    input.focus();
  });
}

export function confirmDialog({ title, text = "", ok, cancel = t("cancel"), danger = false }) {
  return new Promise((resolve) => {
    const dialog = node("dialog", { class: "intervals-dialog excuse-dialog confirm-dialog" });
    const head = node("div", { class: "dialog-head" });
    head.append(node("h2", {}, title));
    const actions = node("div", { class: "dialog-actions" });
    const back = node("button", { type: "button", class: "outline-button" }, cancel);
    const go = node("button", { type: "button", class: `export-button${danger ? " is-danger" : ""}` }, ok);
    actions.append(node("span", { class: "dialog-spacer" }), back, go);
    let answer = false;
    back.addEventListener("click", () => dialog.close());
    go.addEventListener("click", () => {
      answer = true;
      dialog.close();
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(answer);
    });
    dialog.append(head, ...(text ? [node("p", { class: "field-note" }, text)] : []), actions);
    document.body.append(dialog);
    dialog.showModal();
    back.focus();
  });
}
