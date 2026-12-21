import { NextRequest, NextResponse } from "next/server";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { ADMIN_COOKIE_NAME, verifySessionToken } from "@/lib/admin-auth";

const PUBLIC_PATHS = new Set(["/admin/login", "/api/admin/login", "/api/admin/logout"]);

// Next.js hydrates via inline <script> payloads — without a nonce, CSP has
// to fall back to 'unsafe-inline' for script-src, which barely constrains
// anything (security audit finding M-05). Generating a per-request nonce
// here and reading it via headers()/x-nonce in layouts lets script-src drop
// 'unsafe-inline' entirely; 'strict-dynamic' covers scripts those inline
// scripts create at runtime (Meta Pixel, the Packeta widget loader), so the
// explicit https:// origins only matter as a fallback for browsers that
// don't support strict-dynamic yet.
const isDev = process.env.NODE_ENV !== "production";

// connect-src lists the Heureka conversion SDK's harvester endpoints (heureka.cz and heureka.sk /ocm/harvest plus the fallback):
// without them the browser silently blocked the order POST, so Heureka recorded 0 conversions (found 2026-10-31).
function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${isDev ? "'unsafe-eval' " : ""}https://connect.facebook.net https://widget.packeta.com https://c.seznam.cz https://l.seznam.cz https://www.clarity.ms https://www.googletagmanager.com https://tracking.srovname.cz https://apis.google.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://connect.facebook.net https://widget.packeta.com https://*.packeta.com https://*.tile.openstreetmap.org https://c.seznam.cz https://h.seznam.cz https://*.seznam.cz https://*.clarity.ms https://heureka.cz https://heureka.sk https://harvester.ocm.heureka.group https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.srovname.cz https://apis.google.com https://www.google.com",
    "frame-src 'self' https://widget.packeta.com https://ps-maps.gls-czech.com https://cz.im9.cz https://apis.google.com https://www.google.com",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

const intlMiddleware = createIntlMiddleware(routing);

// The same app also answers on the .eu domain and the production *.vercel.app alias with a full 200 site
// (found in the 2026-10-31 Google audit) — duplicate content and conflicting hreflang signals for Google.
// They 308 to the canonical host, keeping path and query. /api is left alone so cron calls and webhooks
// that may still use one of these hosts keep working.
const CANONICAL_ORIGIN = "https://www.gotridperfume.cz";
const REDIRECT_HOSTS = new Set(["gotridperfume.eu", "www.gotridperfume.eu", "gotrid-perfume.vercel.app"]);

// next-intl's middleware builds its own NextResponse internally (rewrite
// for the default locale, redirect for prefixed locales), so the usual
// `NextResponse.next({ request: { headers } })` shortcut can't be used to
// forward our nonce header through it. This reapplies the same
// request-header-override mechanism Next.js itself uses for that shortcut
// (see node_modules/next/dist/server/web/spec-extension/response.js,
// handleMiddlewareField) directly to whatever response next-intl returns.
function overrideRequestHeaders(response: NextResponse, headers: Headers): NextResponse {
  // next-intl already lists its own request header (x-next-intl-locale, the
  // locale the page renders in) in x-middleware-override-headers — keep those
  // keys, otherwise Next drops that header and every page renders in the
  // default locale, ignoring the /sk prefix.
  const keys = new Set(
    (response.headers.get("x-middleware-override-headers") ?? "").split(",").filter(Boolean),
  );
  headers.forEach((value, key) => {
    response.headers.set(`x-middleware-request-${key}`, value);
    keys.add(key);
  });
  response.headers.set("x-middleware-override-headers", [...keys].join(","));
  return response;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const host = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase();
  if (REDIRECT_HOSTS.has(host) && !pathname.startsWith("/api/")) {
    return NextResponse.redirect(new URL(pathname + req.nextUrl.search, CANONICAL_ORIGIN), 308);
  }

  const nonce = crypto.randomUUID();
  const csp = buildCsp(nonce);

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const isAdminPath = pathname.startsWith("/admin") || pathname.startsWith("/api/admin");
  if (isAdminPath && !PUBLIC_PATHS.has(pathname)) {
    const isAuthed = await verifySessionToken(req.cookies.get(ADMIN_COOKIE_NAME)?.value);
    if (!isAuthed) {
      if (pathname.startsWith("/api/admin")) {
        const res = NextResponse.json({ error: "Neautorizováno." }, { status: 401 });
        res.headers.set("Content-Security-Policy", csp);
        return res;
      }
      const loginUrl = new URL("/admin/login", req.url);
      loginUrl.searchParams.set("next", pathname);
      const res = NextResponse.redirect(loginUrl);
      res.headers.set("Content-Security-Policy", csp);
      return res;
    }
  }

  // Only the storefront (routed under src/app/[locale]/(shop)) is
  // locale-aware — /admin, /api, /feeds, root-level routes like
  // sitemap.xml/robots.txt, and every static file under /public (favicon,
  // logo, and critically /uploads/products/** — ALL product images) live
  // outside [locale] and must never be rewritten/redirected by next-intl.
  // Static files are excluded generally (anything with a file extension in
  // its last path segment) rather than by an exact-path list: a hardcoded
  // list silently stops covering new assets (this is exactly how
  // /uploads/** — i.e. every product photo on the site — went unnoticed
  // and 404'd site-wide for hours after the [locale] migration, since
  // /uploads wasn't on the original list).
  const hasFileExtension = /\.[a-zA-Z0-9]+$/.test(pathname);
  const isLocaleAware =
    !pathname.startsWith("/admin") &&
    !pathname.startsWith("/api") &&
    !pathname.startsWith("/feeds") &&
    !hasFileExtension;

  if (isLocaleAware) {
    const response = intlMiddleware(req);
    overrideRequestHeaders(response, requestHeaders);
    response.headers.set("Content-Security-Policy", csp);
    return response;
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Everything except Next's own static/image assets — those are served
    // straight from disk/CDN, not through a page render that could use nonce.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg).*)",
  ],
};
