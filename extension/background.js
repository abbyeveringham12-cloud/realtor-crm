// Talks to the CRM for the Gmail page (keeps the key out of Gmail's page).

const settings = () => chrome.storage.sync.get({ crmUrl: "", key: "", enabled: true, account: "" });

async function call(path, init = {}, timeoutMs = 6000) {
  const { crmUrl, key } = await settings();
  if (!crmUrl || !key) throw new Error("Not set up: click the extension icon and add the CRM address and key.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${crmUrl.replace(/\/+$/, "")}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, ...(init.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `CRM answered ${res.status}`);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === "track") {
      const { enabled } = await settings();
      if (!enabled) return { track: false, off: true };
      return call("/api/ext/track", { method: "POST", body: JSON.stringify(msg.email) });
    }
    if (msg.type === "test") {
      const me = await call("/api/ext/me");
      await chrome.storage.sync.set({ account: String(me.email || "").toLowerCase() });
      return me;
    }
    if (msg.type === "mailbox") {
      // Block the open pixel in this tab only when it's the sender's own Gmail (their views aren't opens).
      const { account } = await settings();
      const own = !!account && msg.account === account;
      const tabId = sender.tab && sender.tab.id;
      if (tabId != null) {
        const rule = {
          id: 1000 + (tabId % 1_000_000),
          priority: 1,
          action: { type: "block" },
          condition: { urlFilter: "/api/t/o/", resourceTypes: ["image"], tabIds: [tabId] },
        };
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [rule.id], addRules: own ? [rule] : [] });
      }
      return { own };
    }
    throw new Error("Unknown request");
  })().then(
    (data) => reply({ ok: true, data }),
    (e) =>
      reply({
        ok: false,
        error:
          e && e.name === "AbortError"
            ? "The CRM took too long to answer."
            : e instanceof TypeError
              ? "Couldn't reach the CRM. Check the address, and that the CRM has the latest update."
              : String((e && e.message) || e),
      }),
  );
  return true;
});
