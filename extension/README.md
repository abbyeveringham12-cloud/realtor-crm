# Gmail tracker (Chrome extension)

Adds the CRM's open/click tracking to emails sent from Gmail itself (when a recipient is a contact).
See `src/lib/extension.ts` for how it ties into the Gmail sync.

Install: Settings > Gmail in the CRM has the download and steps. After changing files here, rebuild the download:

    rm -f public/gmail-tracker.zip && (cd extension && mkdir -p /tmp/gt && rm -rf /tmp/gt/gmail-tracker && cp -r . /tmp/gt/gmail-tracker && cd /tmp/gt && zip -qr - gmail-tracker) > public/gmail-tracker.zip

Bump `version` in manifest.json too, then reload it in chrome://extensions.
