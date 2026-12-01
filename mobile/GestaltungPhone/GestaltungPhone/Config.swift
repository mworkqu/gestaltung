import Foundation

/// Fixed settings for the app.
///
/// Both Supabase values here are PUBLIC: the website already sends the same
/// project URL and anon key to every browser that loads it. The anon key grants
/// nothing on its own — it only lets the app ask Supabase to sign a user in, and
/// row-level security decides the rest. The service-role key, which the Mac
/// dashboard reads from .env.local, is deliberately NOT here and must never be.
enum Config {
    /// Where the dashboard data comes from — the live site, through the tunnel.
    static let siteOrigin = URL(string: "https://gestaltung360.com")!

    /// Supabase project, for signing in only.
    static let supabaseURL = URL(string: "https://jgwuafubtmpaonsznfyw.supabase.co")!
    static let supabaseAnonKey = "sb_publishable_ynvZfV03QyXffaPXcu-RRA_sYmVKLw9"

    static var summaryURL: URL { siteOrigin.appending(path: "api/mobile/summary") }
    /// The whole-website report: store, sourcing, orders, people, champions,
    /// CAD & AI, traffic.
    static var reportURL: URL { siteOrigin.appending(path: "api/mobile/report") }
    /// Supply, inventory and demand. `?q=` searches the catalogue.
    static var businessURL: URL { siteOrigin.appending(path: "api/mobile/business") }
    /// Units onto our own shelf.
    static var stockURL: URL { siteOrigin.appending(path: "api/mobile/stock") }
    /// The photo inbox: a picture of something not in the catalogue yet. Posting
    /// here stores the photo and nothing else — no part, no product, no shelf.
    static var intakeURL: URL { siteOrigin.appending(path: "api/mobile/intake") }
    /// Turning one of Claude's drafts into a part, with the count you typed.
    static var intakeApplyURL: URL { siteOrigin.appending(path: "api/mobile/intake/apply") }
    /// Who works here and what each of them photographed. Read-only.
    static var employeesURL: URL { siteOrigin.appending(path: "api/mobile/employees") }
    /// The catalogue to browse by category, and the one edit the app can make:
    /// a product's name or its price.
    static var productsURL: URL { siteOrigin.appending(path: "api/mobile/products") }
    static var tokenURL: URL { supabaseURL.appending(path: "auth/v1/token") }
    static var userURL: URL { supabaseURL.appending(path: "auth/v1/user") }
}
