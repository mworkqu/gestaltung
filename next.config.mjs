import { fileURLToPath } from "node:url";
import createNextIntlPlugin from "next-intl/plugin";

import { guessedAddressRedirects } from "./lib/routing/guessed-addresses.mjs";
import { securityHeaders } from "./lib/security/headers.mjs";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

// Routes whose server code imports sharp (lib/store/store-image-sharp.ts or
// lib/store/load-sharp.ts): API route handlers ONLY. No page may reach sharp, or
// every page bundle that shares a file with it grows by ~20 MB. Keep in step
// with `grep -rlE "store-image-sharp|load-sharp" app lib`.
const SHARP_FILES = ["./node_modules/sharp-admin/**/*", "./node_modules/@img/**/*"];
const SHARP_ROUTES = [
  "/api/admin/drive-import",
  "/api/admin/sourcing-backup",
  "/api/admin/starter-parts",
  "/api/admin/store-cleanup",
  "/api/admin/store-image",
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-hosted (Mac mini): let a rebuild write to a different folder so the
  // running `next start` keeps serving the old build until the new one is
  // finished and swapped in. Unset everywhere else, so this is ".next".
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // F-053: the two stylesheets (~19 kB gzip) were render-blocking <link>s, two
  // extra round trips before first paint. Inline them in the HTML instead. On a
  // throttled link (400 kbps, 400 ms RTT) /en FCP went 2.7 s -> 0.9 s. Pages
  // stay static/ISR. Cost: the CSS is no longer cached across hard loads.
  experimental: { inlineCss: true },
  // Pin the file-tracing root to this folder. Next otherwise infers the root
  // from the nearest lockfile and walks upward, so a stray package-lock.json in
  // a parent directory (or several lockfiles) makes it trace from the wrong
  // place and print the "inferred workspace root" warning. Vercel builds from a
  // clean checkout and is unaffected.
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),

  // WEB-03: no X-Powered-By, and the security headers (CSP report-only for
  // now) on every route. headers() applies at the edge, so static/ISR pages
  // stay static.
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },

  // P4-04: the case-study pages and the sitemap read content/case-studies at
  // ISR time (fs), so the markdown files must ship with those functions.
  outputFileTracingIncludes: {
    "/[locale]/case-studies": ["./content/case-studies/**/*"],
    "/[locale]/case-studies/[slug]": ["./content/case-studies/**/*"],
    "/sitemap.xml": ["./content/case-studies/**/*"],
    // sharp only where it is really used (lib/store/load-sharp.ts hides it from the tracer; API routes only).
    ...Object.fromEntries(SHARP_ROUTES.map((r) => [r, SHARP_FILES])),
  },
  // Vercel "Function Storage" (2026-10-14): a package named "sharp" is traced
  // into EVERY route by Next's image optimizer (~20 MB x 500 outputs = ~5 GB
  // per deployment). It is installed as "sharp-admin" instead and imported only
  // by lib/store/load-sharp.ts; the includes above ship it with SHARP_ROUTES.
  // Native module: keep it out of the webpack bundle.
  serverExternalPackages: ["sharp-admin"],
  // sharp's WebAssembly fallback (@img/sharp-wasm32, ~10 MB) and the other
  // platforms' binaries are never used on Vercel (linux-x64 native is), so
  // they are dropped from every function. Applied after the includes above.
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/@img/sharp-wasm32/**/*",
      "./node_modules/@img/sharp-win32-*/**/*",
      "./node_modules/@img/sharp-darwin-*/**/*",
      "./node_modules/@img/sharp-libvips-darwin-*/**/*",
    ],
  },

  // Phase G caching: /<locale>/store without query params is a static (ISR)
  // page. With any listing param (lib/store/catalog.ts STORE_URL_PARAMS —
  // keep the two lists in step; catalog.test.ts checks) the request is
  // rewritten to the dynamic /store/search route, which renders the same
  // listing. The browser URL stays /store?..., the query is passed through.
  // beforeFiles runs after the middleware and before the page lookup.
  async rewrites() {
    return {
      beforeFiles: ["q", "category", "material", "stock", "sort", "page"].map((key) => ({
        source: "/:locale(en|ar)/store",
        has: [{ type: "query", key }],
        destination: "/:locale/store/search",
      })),
    };
  },

  // Store-first Stage 2: the customer store moved /parts -> /store. Permanent
  // (308) redirects keep old links + bookmarks working, for both locales.
  async redirects() {
    return [
      // Self-hosted (Mac mini) replacement for the www -> apex redirect that
      // used to live only in vercel.json. Kept here so it also covers paths the
      // middleware matcher skips (/api, /sitemap.xml, /robots.txt, /_next).
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.gestaltung360.com" }],
        destination: "https://gestaltung360.com/:path*",
        permanent: true,
      },
      // 2026-11 consolidation: the site_v2 flag is gone and the former /v2
      // pages ARE the public pages. Old /v2 links (previews, shares) land on
      // the public path.
      {
        source: "/:locale(en|ar)/v2",
        destination: "/:locale",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/v2/:path*",
        destination: "/:locale/:path*",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/parts",
        destination: "/:locale/store",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/parts/:path*",
        destination: "/:locale/store/:path*",
        permanent: true,
      },
      // Redesign (Dec 2026): "Order a project" became the project brief.
      // The /order short link (sent on WhatsApp) keeps working. An unprefixed
      // /order gets its locale from the middleware first, then lands here.
      {
        source: "/:locale(en|ar)/order",
        destination: "/:locale/projects/new",
        permanent: true,
      },
      // Stage 3: custom-manufacturing consolidated under /design.
      {
        source: "/:locale(en|ar)/cad-assistance",
        destination: "/:locale/design/drawing",
        permanent: true,
      },
      // The jobs pipeline was retired. Every legacy job URL — and the old
      // authenticated /design/upload route — now lands on the public quote
      // flow, which is the surviving way to send us a CAD file.
      {
        source: "/:locale(en|ar)/design/upload/:path*",
        destination: "/:locale/design/quote",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/design/upload",
        destination: "/:locale/design/quote",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/design/jobs/:path*",
        destination: "/:locale/design/quote",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/design/jobs",
        destination: "/:locale/design/quote",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/dashboard/jobs/:path*",
        destination: "/:locale/design/quote",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/dashboard/jobs",
        destination: "/:locale/design/quote",
        permanent: true,
      },
      // P1-06: "Get credits" became the #credits section of /pricing. Next drops a
      // hash in a redirect destination, so the links we control carry
      // "/pricing#credits" themselves.
      {
        source: "/:locale(en|ar)/credits",
        destination: "/:locale/pricing",
        permanent: true,
      },
      // The workshop/tenant inventory (/inventory, formerly /dashboard/inventory)
      // was retired in 2026-11 (consolidation O3). Old links land on the
      // customer's own inventory, the surviving inventory page.
      {
        source: "/:locale(en|ar)/dashboard/inventory",
        destination: "/:locale/my-inventory",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/dashboard/inventory/:path*",
        destination: "/:locale/my-inventory",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/inventory",
        destination: "/:locale/my-inventory",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/inventory/:path*",
        destination: "/:locale/my-inventory",
        permanent: true,
      },
      // Stage 5: admin parts store renamed dashboard/parts -> dashboard/store.
      {
        source: "/:locale(en|ar)/dashboard/parts",
        destination: "/:locale/dashboard/store",
        permanent: true,
      },
      {
        source: "/:locale(en|ar)/dashboard/parts/:path*",
        destination: "/:locale/dashboard/store/:path*",
        permanent: true,
      },
      // /en/login, /en/register, /en/contact-us… -> our own pages.
      ...guessedAddressRedirects(),
    ];
  },

  // P5-16: manifold-3d (WASM, loaded lazily in the Studio geometry worker only) has an
  // `await import("node:module")` behind its Node-only branch, which browsers never run.
  // Map that node: import to an empty module in client bundles (manifold-3d only).
  webpack(config, { isServer, webpack }) {
    if (!isServer) {
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^node:/, (resource) => {
          if (/[\\/]manifold-3d([\\/]|$)/.test(resource.context ?? "")) resource.request = resource.request.replace(/^node:/, "");
        }),
      );
      config.resolve.fallback = { ...(config.resolve.fallback ?? {}), module: false };
    }
    return config;
  },
};

export default withNextIntl(nextConfig);
