import Foundation

// Who works here and what each of them has sent in — the admin's view of the
// staff app's uploads.
//
// The counting is done on the site (lib/mobile/employees.ts) so this phone,
// the iPad and the Mac all show the same numbers. These types only decode it.
//
// Two separate questions on every upload, kept apart on purpose:
//   result  what the Mac's AI thought — matched / no_match / waiting / no_photo
//   state   what the owner did with it — approved / skipped / open

struct StaffUpload: Decodable, Sendable, Identifiable, Hashable {
    let photo: String
    let at: String
    let by: String
    /// What the employee typed, else what the AI guessed.
    let what: String?
    let whatIsGuess: Bool
    let condition: String
    let qty: Int
    let comment: String?
    let result: String
    let state: String
    let inbox: String?
    let matchPartId: String?
    let matchName: String?
    let matchSku: String?
    let confidence: String?

    var id: String { photo }

    var resultLabel: String {
        switch result {
        case "matched": return matchName.map { "Matches \($0)" } ?? "Matched in the store"
        case "no_match": return "Nothing like it in the store"
        case "waiting": return "Not looked at yet"
        default: return "Photo gone to USB"
        }
    }

    var stateLabel: String {
        switch state {
        case "approved": return "In the catalogue"
        case "skipped": return "Skipped"
        default: return "Still to go through"
        }
    }

    var conditionLabel: String {
        switch condition {
        case "new": return "New"
        case "good": return "Good"
        case "used": return "Used"
        case "damaged": return "Damaged"
        default: return condition
        }
    }

    var when: String {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        guard let d = iso.date(from: at) ?? plain.date(from: at) else { return at }
        return d.formatted(date: .abbreviated, time: .shortened)
    }
}

struct StaffMember: Decodable, Sendable, Identifiable, Hashable {
    let id: String?
    let name: String
    let email: String?
    let role: String
    let since: String?
    let lastSignInAt: String?
    let isYou: Bool
    let uploads: Int
    let units: Int
    let firstAt: String?
    let lastAt: String?
    let matched: Int
    let noMatch: Int
    let waiting: Int
    let noPhoto: Int
    let approved: Int
    let skipped: Int
    let recent: [StaffUpload]

    /// Identifiable needs a key even for a sender with no account.
    var idKey: String { id ?? email ?? name }

    var roleLabel: String {
        switch role {
        case "super_admin": return "Full access"
        case "workshop": return "Workshop"
        case "none": return "No account"
        default: return role
        }
    }

    /// Uploads nobody has decided about yet.
    var open: Int { max(0, uploads - approved - skipped) }

    var line: String {
        if uploads == 0 { return "Nothing sent yet." }
        let items = "\(uploads) upload\(uploads == 1 ? "" : "s")"
        let unitsText = units == uploads ? "" : ", \(units) items"
        let left = open > 0 ? ", \(open) still to go through" : ""
        return "\(items)\(unitsText)\(left)."
    }
}

struct StaffTotals: Decodable, Sendable, Hashable {
    let people: Int
    let idle: Int
    let uploads: Int
    let units: Int
    let matched: Int
    let noMatch: Int
    let waiting: Int
    let noPhoto: Int
    let approved: Int
    let skipped: Int
    let open: Int
}

struct EmployeesSummary: Decodable, Sendable {
    let employees: [StaffMember]
    let totals: StaffTotals
    let log: [StaffUpload]
    let hasUnknownSenders: Bool
}
