import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

export const { auth: middleware } = NextAuth(authConfig);

export const config = {
  // Everything except auth routes, lead intake, webhooks, email tracking (api/t/), the Gmail tracker extension (api/ext/, checks its own key), the public booking page, agreement signing links (sign/ and api/sign/), the website popup, AI assistant connections (api/mcp, api/oauth and .well-known; they check their own tokens), static files (including the home-screen app files) and the sign-in page.
  matcher: ["/((?!api/auth|api/intake|api/webhooks|api/cron|api/t/|api/ext/|api/book/|api/widget|widget.js|book|signature/|sign/|api/sign/|c/|api/c/|api/mcp|api/oauth|\\.well-known|signin|reset|_next/static|_next/image|favicon.ico|icon.svg|icon.png|logo.svg|logo.png|apple-icon.png|manifest.webmanifest|sw.js|offline.html|icons/).*)"],
};
