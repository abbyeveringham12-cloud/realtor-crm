const $ = (id) => document.getElementById(id);
const status = (text, ok) => {
  $("status").textContent = text;
  $("status").className = ok ? "ok" : "err";
};

chrome.storage.sync.get({ crmUrl: "https://abbys-realtor-crm.netlify.app", key: "", enabled: true }, (s) => {
  $("crmUrl").value = s.crmUrl;
  $("key").value = s.key;
  $("enabled").checked = s.enabled;
});

$("save").addEventListener("click", async () => {
  let crmUrl = $("crmUrl").value.trim().replace(/\/+$/, "");
  if (crmUrl && !/^https?:\/\//i.test(crmUrl)) crmUrl = `https://${crmUrl}`;
  const key = $("key").value.trim();
  await chrome.storage.sync.set({ crmUrl, key, enabled: $("enabled").checked });
  status("Checking…", true);
  chrome.runtime.sendMessage({ type: "test" }, (r) => {
    if (r && r.ok) status(`Connected as ${r.data.name} (${r.data.email}). Reload Gmail to start.`, true);
    else status((r && r.error) || "Couldn't reach the CRM.", false);
  });
});
