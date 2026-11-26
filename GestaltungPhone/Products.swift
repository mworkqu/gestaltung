import Foundation

// The catalogue as /api/mobile/products sends it: one category at a time, each
// item with a thumbnail, plus the list of categories so the picker needs no
// second request.

struct ProductCategory: Codable, Sendable, Hashable, Identifiable {
    var key: String
    var label: String
    var count: Int

    var id: String { key }
}

struct ProductItem: Codable, Sendable, Hashable, Identifiable {
    var id: String
    var sku: String?
    var name: String
    var category: String
    var categoryKey: String
    /// Nil means no price is recorded — which is not the same as a price of 0.
    var price: Double?
    var cost: Double?
    /// Nil means we do not hold this product; 0 means we do and the shelf is empty.
    var stock: Int?
    var status: String
    var published: Bool
    /// An https thumbnail from a host the site allows, or nil to draw an icon.
    var photo: String?

    var photoURL: URL? {
        guard let photo, let url = URL(string: photo), url.scheme == "https" else { return nil }
        return url
    }
}

struct ProductList: Codable, Sendable {
    var categories: [ProductCategory] = []
    /// The key these items belong to, or nil when the list is everything.
    var category: String?
    /// How many products match before the cap, so the app can say what is hidden.
    var total: Int = 0
    var items: [ProductItem] = []
}

/// The category the owner last chose, kept on the device.
///
/// Deliberately local: the owner said moving between devices does not matter,
/// and a preference stored here cannot fail, cannot need a migration, and
/// cannot be read by anyone who gets hold of the account.
enum CategoryMemory {
    private static let key = "store.category"

    static func load() -> String? {
        UserDefaults.standard.string(forKey: key)
    }

    static func save(_ category: String?) {
        if let category {
            UserDefaults.standard.set(category, forKey: key)
        } else {
            UserDefaults.standard.removeObject(forKey: key)
        }
    }
}

enum ProductsResult: Sendable {
    case loaded(ProductList)
    case failed(String)
}

enum EditProductResult: Sendable {
    case saved(ProductItem)
    case failed(String)
}
