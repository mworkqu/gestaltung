import Foundation

// Supply, inventory and demand, as /api/mobile/business sends them.
//
// Mirrors lib/mobile/business.ts on the site. The field names match the JSON
// exactly, so there is no CodingKeys mapping to drift.

struct BusinessSummary: Decodable, Sendable {
    var generatedAt: String
    var inventory: Inventory
    var supply: Supply
    var demand: Demand

    struct Inventory: Decodable, Sendable {
        var lines: Int
        var units: Int
        var value: Double
        var rows: [InventoryRow]
        /// Parts marked as ours but with nothing counted — a mismatch worth fixing.
        var flaggedButEmpty: Int
    }

    struct Supply: Decodable, Sendable {
        var suppliers: [SupplierRow]
        var parts: Int
        var partsWithNoLiveOffer: Int
        var offers: Int
        var liveOffers: Int
    }

    struct Demand: Decodable, Sendable {
        var gaps: [DemandRow]
        var openGaps: Int
        var cartUnits: Int
        var orders: Int
    }
}

struct InventoryRow: Decodable, Sendable, Identifiable {
    var partId: String
    var sku: String?
    var name: String?
    var nameAr: String?
    var category: String?
    var qty: Int
    var unitPrice: Double
    var value: Double
    var image: String?
    var updatedAt: String?

    var id: String { partId }
    /// The Arabic name when there is one, so an Arabic shelf reads naturally.
    var title: String { name ?? nameAr ?? sku ?? "Untitled" }
}

struct SupplierRow: Decodable, Sendable, Identifiable {
    var id: String
    var code: String?
    var name: String?
    var rank: Int?
    var active: Bool
    var offers: Int
    var liveOffers: Int
    /// Parts only this supplier can currently supply.
    var soleSource: Int

    var isOwnStock: Bool { code == "own_stock" }
    var title: String { name ?? code ?? "Supplier" }
}

struct DemandRow: Decodable, Sendable, Identifiable {
    var id: String
    var projectId: String?
    var what: String?
    var spec: String?
    var kind: String?
    var quantity: Int
    var firstSeen: String?
    var lastSeen: String?
    var ageDays: Int

    var title: String { what ?? "Something unnamed" }
}

/// One catalogue hit on the "add an item" screen.
struct PartHit: Decodable, Sendable, Identifiable {
    var id: String
    var sku: String?
    var name: String?
    var nameAr: String?
    var category: String?
    var unitPrice: Double
    /// Units already counted on our shelf for this part.
    var onShelf: Int
    var image: String?

    var title: String { name ?? nameAr ?? sku ?? "Untitled" }
}

struct PartHits: Decodable, Sendable {
    var parts: [PartHit]
}

/// What the site reports back after units are put on the shelf.
struct AddStockOutcome: Decodable, Sendable {
    var partId: String
    /// True when the part was not in the catalogue and has just been created.
    var created: Bool
    var sku: String?
    var name: String?
    var shelf: Shelf

    struct Shelf: Decodable, Sendable {
        var ok: Bool?
        var qty: Int?
        /// "added", "parked", "none" or "failed" — what happened to our own offer.
        var offer: String?
        var reason: String?
        var priceFixed: Double?
        var error: String?
    }

    /// A short, plain sentence for the person who just tapped Save.
    var plainResult: String {
        let what = name ?? sku ?? "the item"
        if let err = shelf.error { return "Saved nothing — \(err)." }
        let n = shelf.qty ?? 0
        let head = created ? "Added \(what) to the catalogue and counted \(n)" : "Counted \(n) of \(what)"
        switch shelf.offer {
        case "added": return "\(head). It is now sold from our own shelf first, next day."
        case "parked": return "\(head). At zero, our own offer is parked, so customers see other suppliers."
        case "failed": return "\(head), but our own offer could not be set\(shelf.reason.map { " (\($0))" } ?? "")."
        default: return "\(head)."
        }
    }
}

/// What came back from trying to put units on the shelf.
///
/// Not `Result`, because the failure here is a sentence to show the owner, not
/// an `Error` to throw any further.
enum AddStockResult: Sendable {
    case done(AddStockOutcome)
    case failed(String)
}
