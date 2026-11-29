import Foundation

// Rows for the company side of the business: the catalogue, what it costs,
// who supplies it, what is on the shelf, and what customers asked for that
// we could not sell them.
//
// Every property here maps to a real column. Nothing is invented: where the
// site does not record something (stock on hand, for most parts), the UI says
// so rather than showing a zero that looks like a measurement.

// MARK: - Catalogue

struct PartRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let sku: String?
    let name: String?
    let name_ar: String?
    let category: String?
    let unit_price: Double?           // what we sell it for, QAR
    let landed_cost_qar: Double?      // what it costs us, delivered
    let expected_income_qar: Double?  // margin the site expects per unit
    let income_pct: Double?
    let below_floor: Bool?            // selling under the agreed floor margin
    let stock_status: String?
    let in_own_stock: Bool?
    let is_published: Bool?
    let min_order_qty: Int?
    let lead_time_class: String?
    let is_test: Bool?
    let updated_at: String?

    var updated: Date? { SiteDate.parse(updated_at) }

    /// Margin per unit, from the two cost columns the site keeps.
    /// `nil` when either side is missing — an unknown margin is not zero.
    var marginQAR: Double? {
        guard let price = unit_price, let cost = landed_cost_qar else { return nil }
        return price - cost
    }

    var marginPct: Double? {
        guard let price = unit_price, price > 0, let margin = marginQAR else { return nil }
        return margin / price * 100
    }

    var label: String {
        if let n = name, !n.isEmpty { return n }
        if let s = sku, !s.isEmpty { return s }
        return id.prefix(8).description
    }
}

// MARK: - Supply

struct SupplierRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let code: String?
    let name: String?
    let default_currency: String?
    let commission_percent: Double?
    let landed_overhead_pct: Double?
    let min_order_value_qar: Double?
    let active: Bool?
    let rank: Int?
    let website: String?

    var label: String { name ?? code ?? id.prefix(8).description }
}

struct SupplierOfferRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let part_id: String?
    let supplier_id: String?
    let supplier_sku: String?
    let cost: Double?
    let retail_price: Double?
    let currency: String?
    let moq: Int?
    let lead_time_days: Int?
    let availability: String?
    let active: Bool?
    let last_checked_at: String?

    var checked: Date? { SiteDate.parse(last_checked_at) }
}

// MARK: - Stock

struct OwnStockRow: Decodable, Identifiable, Sendable, Hashable {
    let part_id: String
    let qty: Int?
    let updated_at: String?

    var id: String { part_id }
    var updated: Date? { SiteDate.parse(updated_at) }
}

struct RestockReceiptRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let part_id: String?
    let supplier_id: String?
    let quantity: Int?
    let received_at: String?
    let served: Int?

    var received: Date? { SiteDate.parse(received_at) }
}

// MARK: - Orders

struct PartOrderItemRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let order_id: String?
    let part_id: String?
    let part_sku: String?
    let part_name: String?
    let quantity: Int?
    let unit_price_qar: Double?
    let line_total_qar: Double?
}

struct OrderStatusRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let order_id: String?
    let status: String?
    let note: String?
    let changed_at: String?

    var at: Date? { SiteDate.parse(changed_at) }
}

// MARK: - Money the site records

struct PaymentRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let user_id: String?
    let kind: String?
    let product: String?
    let amount_qar: Double?
    let method: String?
    let status: String?
    let created_at: String?
    let is_test: Bool?

    var at: Date? { SiteDate.parse(created_at) }
}

struct CreditRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let user_id: String?
    let kind: String?
    let delta: Double?
    let reason: String?
    let note: String?
    let created_at: String?

    var at: Date? { SiteDate.parse(created_at) }
}

// MARK: - Unmet demand

struct DemandSignalRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let kind: String?
    let part_id: String?
    let quantity: Int?
    let search_term: String?
    let bom_label: String?
    let note: String?
    let source_page: String?
    let served_at: String?
    let created_at: String?

    var at: Date? { SiteDate.parse(created_at) }
    var served: Bool { served_at != nil }

    /// What the customer was actually after, in their words where we have them.
    var wanted: String {
        for candidate in [search_term, bom_label, note] {
            if let c = candidate, !c.trimmingCharacters(in: .whitespaces).isEmpty { return c }
        }
        return kind ?? "—"
    }
}

struct SourcingGapRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let project_id: String?
    let function: String?
    let function_key: String?
    let spec: String?
    let kind: String?
    let quantity: Int?
    let first_seen: String?
    let last_seen: String?

    var first: Date? { SiteDate.parse(first_seen) }
    var last: Date? { SiteDate.parse(last_seen) }

    var label: String {
        let f = function?.trimmingCharacters(in: .whitespaces) ?? ""
        return f.isEmpty ? (function_key ?? spec ?? "—") : f
    }
}

// MARK: - Derived figures

/// One supplier with the numbers that matter when deciding whether to keep
/// buying from them.
struct SupplierStanding: Identifiable, Sendable {
    let supplier: SupplierRow
    let offerCount: Int
    let activeOffers: Int
    let partsCovered: Int
    let medianLeadDays: Int?
    let staleOffers: Int        // not re-checked in 30 days

    var id: String { supplier.id }
}

/// A part the business should probably restock or reprice, with the reason.
struct StockFlag: Identifiable, Sendable {
    enum Reason: String, Sendable {
        case noStockRecord = "No stock record"
        case belowFloor = "Selling below the floor margin"
        case noCost = "No landed cost — margin unknown"
        case noOffer = "No active supplier offer"
        case unservedDemand = "Customers asked, not served"
    }

    let part: PartRow
    let reason: Reason
    let detail: String

    var id: String { part.id + reason.rawValue }
}
