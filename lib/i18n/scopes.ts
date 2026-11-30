// Which next-intl messages each route sends to the browser (Phase G).
//
// Server components read messages on the server and need nothing in the page
// payload; only CLIENT components ("use client" files and everything they
// import) need their namespaces passed through a NextIntlClientProvider.
// Before Phase G the locale layout passed the whole messages file (2,400+ keys,
// 160–270 KB of inline script per page). Now:
//
//   - app/[locale]/layout.tsx passes BASE: what the site chrome's client
//     components use (header nav, cart badge, credit badge, language switcher,
//     cookie notice). Entries may be single keys ("Parts.cartAria").
//   - A page or route layout whose client components need more wraps its
//     output in <MessagesScope scope="..."> (components/i18n/messages-scope.tsx)
//     with one of the scopes below. A nested provider REPLACES the outer one, so
//     a scope lists every namespace its client components use, even ones BASE
//     also has. "all" passes the whole file (private, complex areas).
//   - Pages whose client components use no messages need no wrapper.
//
// Adding a client component that calls useTranslations("X"): add "X" to the
// scope of every route that renders it (or to BASE if it is in the site
// chrome). lib/i18n/scopes.test.ts walks the import graph of every page and
// layout and fails when a namespace or key is missing.

export const BASE_MESSAGES = [
  "Nav",
  "Auth.signOut",
  "CookieNotice",
  "LanguageSwitcher",
  "Parts.cartAria",
  "Credits.badge",
  "Credits.badgeAdmin",
  "Credits.badgeTitle",
  "GuestClaim",
  // Route error screens (error.tsx is a client component rendered outside any page scope).
  "RouteState",
] as const;

export const MESSAGE_SCOPES = {
  // YourWork + Orders: the signed-in "Your work" strip on the home (P3-05).
  // StoreSearch: the instant store search combobox (W7) on home + store.
  // The home page and /design. Spelled out key by key, not as
  // whole namespaces: "Delivery", "Parts" and "StoreLanding" together are
  // 11.7 kB of en.json / 16.4 kB of ar.json, nearly all of it admin dashboard
  // text (delivery settings, stock and sourcing forms) that no client component
  // on a public landing page reads - "Run migration 0054 first" was in the
  // inline payload of every home page visit. The list below is what they really
  // read; scopes.test.ts fails the moment that stops being true.
  home: [
    // components/parts/request-item-button.tsx ("order on request" dialog)
    "Delivery.close",
    "Delivery.requestEmail",
    "Delivery.requestEmailError",
    "Delivery.requestError",
    "Delivery.requestHelp",
    "Delivery.requestItem",
    "Delivery.requestNote",
    "Delivery.requestQty",
    "Delivery.requestSent",
    "Delivery.requestSubmit",
    "Delivery.requestTitle",
    "Delivery.requestWhat",
    // components/parts/lead-time-badge.tsx
    "Delivery.lt_in_stock",
    "Delivery.lt_3_5_days",
    "Delivery.lt_1_2_weeks",
    "Delivery.lt_2_4_weeks",
    "Delivery.lt_on_request",
    // components/design/design-dropzone.tsx
    "Hero.formats",
    "StoreLanding.customKicker",
    "StoreLanding.dropBrowse",
    "StoreLanding.dropCta",
    "StoreLanding.dropError",
    "StoreLanding.dropExplore",
    "StoreLanding.dropHint",
    "StoreLanding.dropText",
    // components/store-landing/callback-form.tsx
    "Phone.invalid",
    "StoreLanding.callbackDone",
    "StoreLanding.callbackError",
    "StoreLanding.callbackName",
    "StoreLanding.callbackPhone",
    "StoreLanding.callbackPrompt",
    "StoreLanding.callbackSla",
    "StoreLanding.callbackSubmit",
    "StoreLanding.footerCta",
    // components/parts/add-to-cart-button.tsx + added-view-cart.tsx
    "Parts.addToCart",
    "Parts.addedViewCart",
    // components/turnstile.tsx + turnstile-challenge.tsx + the callback form
    "Turnstile.cancel",
    "Turnstile.captchaFailed",
    "Turnstile.challengeIntro",
    "Turnstile.challengeTitle",
    "Turnstile.failed",
    "Turnstile.loading",
    "Turnstile.required",
    "Turnstile.retry",
    // Whole namespaces, each well under 1.5 kB: the signed-in "Your work" strip
    // (P3-05, loaded only for a signed-in visitor) and the store search
    // combobox (W7) read them with keys this analysis cannot see.
    "Orders",
    "StoreSearch",
    "YourWork",
  ],
  store: ["Delivery", "Parts", "StoreSearch", "Turnstile"],
  product: ["Delivery", "Parts", "Turnstile"],
  cart: ["Cart", "Delivery", "Parts"],
  checkout: ["Checkout", "Credits", "Delivery", "Parts", "PayMethods", "Phone"],
  checkoutSuccess: ["Checkout", "Delivery", "PayMethods"],
  // Contact also carries the "Book a meeting with our engineer" booking card.
  contact: ["Contact", "Phone", "Turnstile", "Meetings"],
  designQuote: ["DesignQuote", "Phone", "Turnstile"],
  // /order: the "Order a project" form (components/project-request-form.tsx).
  projectRequest: ["ProjectRequest", "Phone", "Turnstile"],
  // /pricing#credits: only the signed-in balance (CreditsOverview) is a client component.
  pricing: [
    "Credits.overviewSignIn",
    "Credits.signInCta",
    "Credits.overviewAdmin",
    "Credits.kind_wiring",
    "Credits.kind_cad",
    "Credits.overviewRedeemable",
    "Credits.overviewExpiry",
    "PriceInvite",
  ],
  auth: ["Auth", "GuestClaim", "Phone.invalid", "Turnstile"],
  // /join: the student form. No personal data is ever asked for, so the
  // only extras are the safety banner and the guest-session bot check.
  join: ["SchoolJoin", "SchoolSafety", "Turnstile"],
  // /schools/classes and a class page: the teacher's own forms and buttons.
  schools: ["SchoolClasses", "SchoolSafety", "Parts", "Delivery", "Turnstile"],
  projects: ["Projects", "Turnstile"],
  // /handoff/<token> (chat plugin): the claim flow, its phone card and the guest bot check.
  handoff: ["Handoff", "Phone.invalid", "Turnstile"],
  // /meetings/<token>: the client's own page for one paid engineer meeting.
  meetings: ["Meetings", "Turnstile"],
  // /tokens: the pack / Maker Pass checkout with the Fawran proof upload (TokenShop).
  tokens: ["Tokens"],
  // /orders/[id]: only PaymentInstructions is a client component; the rest of
  // the Orders namespace is read on the server.
  orders: ["PayMethods"],
  // /projects/[id]/engineering: StepPanel + CopyCode + DownloadJson.
  engineering: ["Engineering", "Services", "Tokens"],
  // Intake + Phone.invalid: the front door on /projects/new (components/intake/intake-door.tsx).
  project: ["Intake", "PartsDashboard", "Phone.invalid", "ProjectCad", "Projects", "Prototyping", "Search", "Turnstile"],
  // /projects/[id]/summary: only the contact gate is a client component.
  // /projects/[id]/report: the pay button and the Fawran box (FawranCheckout reads "Tokens").
  ideaSummary: ["IdeaSummary", "Phone.invalid", "Tokens"],
  // Design Studio (P5-13): the flow + what its reused client pieces read
  // (AccessNote, the consent line, PhonePrompt, the guest check dialog).
  studio: [
    "Studio",
    // 3d: the class banner + "ask your teacher" wording on a class project.
    "SchoolSafety",
    // W2: the "Get it made" bar + pop-up (components/studio/GetItMade.tsx).
    "StudioRequest",
    "Credits",
    "Prototyping.aiConsentLabel",
    "Prototyping.aiConsentHint",
    "Prototyping.chatThinking",
    "Prototyping.chatFailed",
    "Prototyping.chatCaptchaFailed",
    "Prototyping.chatPlaceholder",
    "Prototyping.chatSend",
    "Prototyping.readAloud",
    "Prototyping.readAloudStop",
    "Projects",
    "Parts",
    "Turnstile",
    // The Make step's "Book a meeting with our engineer" card.
    "Meetings",
  ],
} as const satisfies Record<string, readonly string[]>;

export type MessageScope = keyof typeof MESSAGE_SCOPES | "all";
