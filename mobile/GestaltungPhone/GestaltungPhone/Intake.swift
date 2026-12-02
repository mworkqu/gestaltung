import Foundation

// The photo inbox, as the phone sees it.
//
// The whole point: photograph a new product the moment it is in your hand,
// and let the describing happen later. A photo posted to the inbox is a photo
// in a private bucket — it is not a part, not a product, not on the shelf and
// not in the shop. Claude reads the inbox afterwards, writes a draft for each
// picture, and only when you press Add with a count does a part exist.

struct IntakePhoto: Decodable, Sendable, Identifiable, Hashable {
    let path: String
    let bytes: Int
    let at: String
    /// True once Claude has written a draft for it.
    let drafted: Bool
    /// Who put it in the inbox. Photos from before this was recorded have none.
    let by: String?
    var id: String { path }
}

struct IntakeNewPart: Decodable, Sendable, Hashable {
    let name: String
    let nameAr: String?
    let sku: String?
    let category: String?
    let unitPrice: Double?
    let description: String?
    let tags: [String]?
    let specs: [String: String]?
}

struct IntakeDraft: Decodable, Sendable, Hashable {
    let photo: String
    let title: String
    /// Set when Claude recognised something we already stock: adding tops that
    /// part up instead of making a second one.
    let existingPartId: String?
    let newPart: IntakeNewPart?
    /// "high", "medium" or "low".
    let confidence: String
    let questions: [String]?
    let notes: String?
    let suggestedQty: Int?
    let at: String

    var isNew: Bool { existingPartId == nil }

    var confidenceText: String {
        switch confidence {
        case "high": return "Sure"
        case "medium": return "Fairly sure"
        default: return "Not sure — look"
        }
    }

    /// One line under the title: what kind of thing this is.
    var subtitle: String {
        if let c = newPart?.category, !c.isEmpty { return c }
        return existingPartId == nil ? "New part" : "Already in the catalogue"
    }
}

struct IntakeDraftFile: Decodable, Sendable, Identifiable, Hashable {
    let path: String
    let draft: IntakeDraft
    var id: String { path }
}

struct IntakeTotals: Decodable, Sendable, Hashable {
    let waiting: Int
    let ready: Int
}

/// One person's photos, for a screen arranged by who sent what.
struct IntakePhotoGroup: Decodable, Sendable, Identifiable, Hashable {
    let by: String?
    let label: String
    let photos: [IntakePhoto]
    /// Still waiting for Claude to describe them.
    let waiting: Int
    let lastAt: String
    var id: String { by ?? "\u{0}unattributed" }
}

struct IntakeView: Decodable, Sendable {
    let waiting: [IntakePhoto]
    /// The same photos, arranged by who sent them.
    let groups: [IntakePhotoGroup]
    let ready: [IntakeDraftFile]
    let totals: IntakeTotals
    /// Photo path → a signed URL good for a quarter of an hour.
    let urls: [String: String]

    func url(for photo: String) -> URL? {
        guard let s = urls[photo] else { return nil }
        return URL(string: s)
    }
}

struct IntakeSaved: Decodable, Sendable {
    let path: String
}

struct IntakeApplied: Decodable, Sendable {
    let partId: String
    let created: Bool
    let name: String?
    let qty: Int
    let enriched: [String]

    var plain: String {
        let what = name ?? "the item"
        let head = created ? "Created \(what) and counted \(qty)" : "Counted \(qty) of \(what)"
        return "\(head). It now sells from our own shelf first, next day."
    }
}

/// What the Add button on a draft produced — Swift's Result needs an Error,
/// and the site's refusals are sentences, not error types.
enum IntakeApplyResult: Sendable {
    case done(IntakeApplied)
    case failed(String)
}
