import SwiftUI

/// The company side of the sidebar. Kept apart from `Tab` (the website side)
/// because the two answer different questions: `Tab` is "what is happening on
/// the site", this is "how is the business doing".
enum CompanyTab: String, CaseIterable, Identifiable {
    case home = "Company"
    case money = "Money"
    case inventory = "Inventory"
    case intake = "Intake"
    case employees = "Employees"
    case suppliers = "Suppliers"
    case demand = "Demand"

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .home: return "building.columns"
        case .money: return "banknote"
        case .inventory: return "shippingbox"
        case .intake: return "camera.viewfinder"
        case .employees: return "person.2"
        case .suppliers: return "building.2"
        case .demand: return "magnifyingglass"
        }
    }
}

/// What the sidebar selects: one side of the app or the other.
enum Section: Hashable {
    case site(Tab)
    case company(CompanyTab)
}
