// Runs in Gmail. Two jobs:
// 1. When you press Send, ask the CRM for tracking (only given when a recipient is a contact), put the open
//    pixel and tracked links into the email, then let Gmail send it.
// 2. In the sender's own Gmail (the account the key belongs to), stop their views from counting as an "open" or "click" when you look at your sent emails.
(() => {
  const PIXEL = "/api/t/o/";
  const CLICK = "/api/t/c/";
  const EDITOR = 'div[contenteditable="true"][role="textbox"], div[contenteditable="true"].editable';
  const SEND = 'div[role="button"][data-tooltip^="Send"], div[role="button"].aoO';

  /** Compose windows already handled (tracked, or decided not to track), so the real send goes through. */
  const handled = new WeakSet();
  const busy = new WeakSet();

  // ---------- helpers ----------

  function composeRoot(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (!n.querySelector) continue;
      if (n.querySelector(EDITOR) && n.querySelector('input[name="subjectbox"], input[name="to"], [data-hovercard-id*="@"], span[email]')) return n;
    }
    return null;
  }

  const EMAIL_RE = /[^\s<>"',;]+@[^\s<>"',;]+\.[^\s<>"',;]+/g;

  function recipients(root) {
    const out = { to: new Set(), cc: new Set(), bcc: new Set() };
    root.querySelectorAll('input[name="to"], input[name="cc"], input[name="bcc"]').forEach((i) => {
      (i.value.match(EMAIL_RE) || []).forEach((e) => out[i.name].add(e.toLowerCase()));
    });
    root.querySelectorAll('[data-hovercard-id*="@"], span[email], div[email]').forEach((el) => {
      if (el.closest(EDITOR)) return;
      const e = (el.getAttribute("data-hovercard-id") || el.getAttribute("email") || "").trim().toLowerCase();
      if (e.includes("@") && !out.cc.has(e) && !out.bcc.has(e)) out.to.add(e);
    });
    return { to: [...out.to], cc: [...out.cc], bcc: [...out.bcc] };
  }

  /** Top-level child of the editor that holds the quoted email in a reply, if any. */
  function quoteBlock(editor) {
    let q = editor.querySelector(".gmail_quote");
    if (!q) return null;
    while (q.parentElement && q.parentElement !== editor) q = q.parentElement;
    return q.parentElement === editor ? q : null;
  }

  function toast(text, good) {
    const t = document.createElement("div");
    t.textContent = text;
    Object.assign(t.style, {
      position: "fixed", left: "24px", bottom: "24px", zIndex: 2147483647, padding: "8px 14px", borderRadius: "8px",
      font: "13px Arial, sans-serif", color: "#fff", background: good ? "#163a40" : "#b45309", boxShadow: "0 2px 8px rgba(0,0,0,.25)",
    });
    document.documentElement.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  const ask = (msg) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (r) => resolve(r || { ok: false, error: chrome.runtime.lastError?.message || "No answer" }));
      } catch (e) {
        resolve({ ok: false, error: "Extension was updated: reload Gmail." });
      }
    });

  // ---------- 1. tracking on send ----------

  async function addTracking(root) {
    const editor = root.querySelector(EDITOR);
    if (!editor) return;
    const quote = quoteBlock(editor);
    const own = [...editor.querySelectorAll("a[href]")].filter((a) => /^https?:\/\//i.test(a.href) && !(quote && quote.contains(a)));
    const subject = root.querySelector('input[name="subjectbox"]')?.value || document.querySelector("h2.hP")?.textContent || "";
    const textOnly = editor.cloneNode(true);
    textOnly.querySelectorAll(".gmail_quote, .gmail_signature_prefix").forEach((n) => n.remove());
    // An email you undid and are sending again keeps the tracking it already had (no second copy on the timeline).
    const existing = [...editor.querySelectorAll(`img[src*="${PIXEL}"]`)].find((img) => !(quote && quote.contains(img)))?.getAttribute("src") || null;
    const email = { ...recipients(root), existing, subject, text: textOnly.innerText.slice(0, 20000), urls: [...new Set(own.map((a) => a.href))] };
    if (!email.to.length && !email.cc.length && !email.bcc.length) return;

    const r = await ask({ type: "track", email });
    if (!r.ok) return toast(`CRM: email not tracked (${r.error})`, false);
    if (!r.data.track) return; // no contact on it, or tracking is switched off

    // Old pixels in the quoted email would count the earlier email as opened again.
    editor.querySelectorAll(`img[src*="${PIXEL}"]`).forEach((img) => img.remove());
    own.forEach((a) => {
      const tracked = r.data.links[a.href];
      if (tracked) a.setAttribute("href", tracked);
    });
    const img = document.createElement("img");
    img.src = r.data.pixel;
    img.width = 1;
    img.height = 1;
    img.alt = "";
    img.setAttribute("style", "display:block;width:1px;height:1px;border:0");
    if (quote) editor.insertBefore(img, quote);
    else editor.appendChild(img);
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    toast("CRM: tracking added", true);
  }

  function pressSend(btn) {
    const opts = { bubbles: true, cancelable: true, view: window };
    btn.dispatchEvent(new MouseEvent("mousedown", opts));
    btn.dispatchEvent(new MouseEvent("mouseup", opts));
    btn.dispatchEvent(new MouseEvent("click", opts));
  }

  async function intercept(e, btn) {
    const root = composeRoot(btn);
    if (!root || handled.has(root)) return; // let Gmail send
    e.preventDefault();
    e.stopImmediatePropagation();
    if (busy.has(root)) return;
    busy.add(root);
    try {
      await addTracking(root);
    } catch (err) {
      toast(`CRM: email not tracked (${err.message || err})`, false);
    } finally {
      handled.add(root);
      busy.delete(root);
    }
    pressSend(btn);
  }

  const sendButtonOf = (target) => (target instanceof Element ? target.closest(SEND) : null);

  for (const type of ["mousedown", "mouseup", "click"]) {
    window.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted) return; // our own pressSend
        const btn = sendButtonOf(e.target);
        if (!btn) return;
        const root = composeRoot(btn);
        if (!root || handled.has(root)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (type === "click") intercept(e, btn);
      },
      true,
    );
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted) return;
      const sendKeys = e.key === "Enter" && (e.ctrlKey || e.metaKey);
      const onButton = (e.key === "Enter" || e.key === " ") && sendButtonOf(e.target);
      if (!sendKeys && !onButton) return;
      const target = e.target instanceof Element ? e.target : null;
      const root = target && composeRoot(target);
      if (!root || handled.has(root)) return;
      const btn = root.querySelector(SEND);
      if (!btn) return;
      intercept(e, btn);
    },
    true,
  );

  // ---------- 2. don't count your own views ----------

  function realUrl(tracked) {
    try {
      const u = new URL(tracked).searchParams.get("u");
      return u && /^https?:\/\//i.test(u) ? u : null;
    } catch {
      return null;
    }
  }

  // Only the sender's own mailbox is cleaned: another account open in this Chrome (a teammate, or a test
  // recipient) is a real reader and must still count.
  let ownMailbox = false;
  let lastAccount = null;

  function currentAccount() {
    const t = document.title.match(/([^\s@]+@[^\s@]+\.[^\s@]+) - Gmail/);
    if (t) return t[1].toLowerCase();
    const a = document.querySelector('a[aria-label*="@"][href*="accounts.google.com"]')?.getAttribute("aria-label")?.match(/[^\s()@]+@[^\s()@]+\.[^\s()@]+/);
    return a ? a[0].toLowerCase() : null;
  }

  async function checkAccount() {
    const account = currentAccount();
    if (!account || account === lastAccount) return;
    lastAccount = account;
    const r = await ask({ type: "mailbox", account });
    ownMailbox = !!(r.ok && r.data.own);
    if (ownMailbox) clean(document.documentElement);
  }

  function clean(node) {
    if (!ownMailbox || !(node instanceof Element)) return;
    const imgs = node.matches("img") ? [node] : node.querySelectorAll("img");
    for (const img of imgs) {
      const src = img.getAttribute("src") || "";
      // In emails you read, Gmail loads images through its proxy: ".../proxy-url#https://crm/api/t/o/...".
      if (src.includes(PIXEL) && !img.closest('[contenteditable="true"]')) {
        img.removeAttribute("src");
        img.remove();
      }
    }
    const links = node.matches("a") ? [node] : node.querySelectorAll("a[href]");
    for (const a of links) {
      const href = a.getAttribute("href") || "";
      if (!href.includes(CLICK) || a.closest('[contenteditable="true"]')) continue;
      let target = href;
      // Gmail wraps links in emails you read as google.com/url?q=<link>.
      if (/^https:\/\/www\.google\.com\/url\?/.test(href)) {
        try {
          target = new URL(href).searchParams.get("q") || href;
        } catch {}
      }
      const url = target.includes(CLICK) ? realUrl(target) : null;
      if (url) {
        a.setAttribute("href", url);
        a.removeAttribute("data-saferedirecturl");
      }
    }
  }

  setInterval(checkAccount, 2000);
  document.addEventListener("DOMContentLoaded", checkAccount);

  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "attributes") clean(r.target);
      else r.addedNodes.forEach(clean);
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "href"] });
})();
