import type { ElementInfo } from "./snapshot.ts";

// These functions run on demand in the page, with no code left installed.
export function elements() {
  const rows: ElementInfo[] = [];
  let hasPassword = false;
  const visible = (e: Element) => !!e.getClientRects().length && getComputedStyle(e).visibility === "visible";
  const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
  const nameOf = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
    const root = el.getRootNode() as Document | ShadowRoot;
    const labelled = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/)
      .map(id => root.getElementById(id)?.textContent).filter(Boolean).join(" ");
    return normalize(labelled || el.getAttribute("aria-label") || [...(el.labels ?? [])].map(l => l.innerText).join(" ") ||
      el.getAttribute("placeholder") || el.getAttribute("title") || "");
  };
  const selector = (e: Element): string => {
    if (e.id) return "#" + CSS.escape(e.id);
    const p = e.parentElement;
    const tag = e.localName;
    const index = p ? [...p.children].filter(el => el.localName === tag).indexOf(e) + 1 : 1;
    return (p ? selector(p) + " > " : "") + tag + ":nth-of-type(" + index + ")";
  };
  const isSubmit = (el: Element) => {
    const control = el as HTMLButtonElement | HTMLInputElement;
    return !!control.form && (control.type === "submit" || control.type === "image");
  };
  const scan = (root: Document | ShadowRoot): void => {
    const hasPressed = root.querySelector("[aria-pressed]");
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot && visible(el)) scan(el.shadowRoot);
      if (el.localName === "iframe" && visible(el)) {
        const frame = (el as HTMLIFrameElement).contentDocument;
        if (frame) scan(frame);
      }
      if (el.localName === "a" && visible(el) && el.hasAttribute("href")) {
        const a = el as HTMLAnchorElement;
        try {
          const url = new URL(a.href);
          const path = a.origin === a.ownerDocument.location?.origin ? url.pathname + url.search + url.hash : a.href;
          rows.push({ role: "link", name: normalize(a.getAttribute("aria-label") || a.innerText || a.title), path });
        } catch { /* Invalid href. */ }
      }
      if (el.matches("button:not([role]), [role=button], input[type=button], input[type=submit], input[type=reset]") && visible(el) && (hasPressed || isSubmit(el))) {
        const pressed = el.getAttribute("aria-pressed");
        const label = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map(id => root.getElementById(id)?.textContent).filter(Boolean).join(" ");
        const name = normalize(label || el.getAttribute("aria-label") || (el as HTMLElement).innerText || (el as HTMLInputElement).value || "");
        rows.push({ role: "button", name, submits: isSubmit(el), pressed: pressed === "true" ? "已按" : pressed === "mixed" ? "半按" : undefined });
      }
      if (!["input", "textarea", "select"].includes(el.localName)) continue;
      const input = el as HTMLInputElement;
      if (input.type === "file" && input.ownerDocument === document) {
        const names = [visible(input) ? nameOf(input) : "", ...[...(input.labels ?? [])].filter(visible).map(l => normalize(l.innerText))].filter(Boolean);
        for (const name of new Set(names)) rows.push({ role: "dropzone", name, selector: selector(input) });
        if (!names.length && visible(input)) rows.push({ role: "dropzone", name: "文件", selector: selector(input) });
      }
      if (!visible(input)) continue;
      if (input.type === "password") hasPassword = true;
      if (input.type === "date" && input.ownerDocument === document)
        rows.push({ role: "date", name: nameOf(input), selector: selector(input), value: input.value });
      if (input.placeholder) rows.push({ role: input.type === "search" ? "searchbox" : "textbox", name: nameOf(input), placeholder: input.placeholder });
    }
  };
  scan(document);
  return { rows, hasPassword, title: document.title, url: document.URL };
}

export function focusedSubmit() {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active?.localName === "iframe") {
    const path = (el: Element): string => {
      if (el.id) return "#" + CSS.escape(el.id);
      const parent = el.parentElement;
      const same = parent ? [...parent.children].filter(sibling => sibling.localName === el.localName) : [el];
      return (parent ? path(parent) + " > " : "") + el.localName + `:nth-of-type(${same.indexOf(el) + 1})`;
    };
    return { frame: path(active) };
  }
  if (!active) return {};
  const input = active as HTMLInputElement;
  const root = active.getRootNode() as Document | ShadowRoot;
  const labelled = (active.getAttribute("aria-labelledby") ?? "").split(/\s+/)
    .map(id => root.getElementById(id)?.textContent).filter(Boolean).join(" ");
  const field = active.matches("input, textarea, [contenteditable], [role=textbox]") ? {
    type: active.getAttribute("type") ?? "", autocomplete: active.getAttribute("autocomplete") ?? "",
    label: [active.getAttribute("aria-label"), labelled, ...[...(input.labels ?? [])].map(node => node.innerText)].filter(Boolean).join(" "),
    placeholder: active.getAttribute("placeholder") || active.getAttribute("aria-placeholder") || "",
  } : undefined;
  const form = (active as HTMLInputElement).form ?? active.closest("form");
  const target = active.matches("button, a[href], [role=button], input[type=submit], input[type=button], input[type=image], [role=link]") ? active
    : active.matches("input:not([type=button]):not([type=reset]):not([type=checkbox]):not([type=radio])")
      ? form?.querySelector("button:not([type]), button[type=submit], input[type=submit], input[type=image]") : null;
  if (!target) return { field, submits: !!form && !!field && input.tagName === "INPUT", url: document.URL };
  const context = target.closest("dialog, [role=dialog], [role=alertdialog], form, section") as HTMLElement | null;
  return {
    field,
    submits: !!form && (["submit", "image"].includes((target as HTMLButtonElement).type)),
    text: target.getAttribute("aria-label") || (target as HTMLElement).innerText || (target as HTMLInputElement).value || "",
    role: target.getAttribute("role") || "",
    context: context?.innerText ?? form?.innerText ?? "",
    url: document.URL,
  };
}
