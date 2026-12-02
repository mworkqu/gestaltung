import Foundation

// Arrivals: what the employees photographed on the staff iPhone app.
//
// The site (which runs on this Mac) writes each one into a plain folder —
// a photo, a small note file beside it, and a line in list.csv
// (lib/mobile/arrivals-server.ts). This app is on the same Mac, so it reads
// that folder directly: no network, no key.
//
// An arrival is NOT a product. Approving one here only hands its photo to the
// photo inbox, where it is described and where you press Add; the note file
// then remembers which inbox photo it became, so the employee's count and
// comment can be read next to it.

struct Arrival: Identifiable, Hashable, Sendable {
    /// The shared file name of the photo and its note, without extension.
    let id: String
    let photo: URL
    let name: String?
    let condition: String
    let qty: Int
    let comment: String?
    let by: String
    let at: String
    /// The inbox photo this became, once approved.
    let inbox: String?
    let skipped: Bool
    /// What the Mac's AI made of the photo (lib/mobile/arrivals-ai.ts): what it
    /// is, and the store products it could be, most likely first. A suggestion.
    let aiWhat: String?
    let aiMatches: [String]
    /// Where the photo was taken, if the employee shared it.
    let lat: Double?
    let lon: Double?

    var map: URL? {
        guard let lat, let lon else { return nil }
        return URL(string: "https://maps.apple.com/?ll=\(lat),\(lon)&q=\(lat),\(lon)")
    }

    var aiLine: String? {
        if let first = aiMatches.first {
            let rest = aiMatches.dropFirst()
            return "AI: closest in the store is \(first)" + (rest.isEmpty ? "" : ". Could also be: \(rest.joined(separator: "; "))")
        }
        if let aiWhat { return "AI: looks like \(aiWhat), not found in the store" }
        return nil
    }

    var conditionLabel: String {
        switch condition {
        case "new": return "New"
        case "good": return "Good condition"
        case "used": return "Used"
        case "damaged": return "Damaged"
        default: return condition
        }
    }

    var when: String {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = iso.date(from: at) else { return at }
        return date.formatted(date: .abbreviated, time: .shortened)
    }
}

enum ArrivalsFolder {
    /// The same folder the site writes to: `~/GestaltungArrivals`, unless
    /// ARRIVALS_DIR names another.
    static var url: URL {
        if let custom = ProcessInfo.processInfo.environment["ARRIVALS_DIR"], !custom.isEmpty {
            return URL(fileURLWithPath: custom, isDirectory: true)
        }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("GestaltungArrivals", isDirectory: true)
    }

    /// Everything in the folder, newest first. A folder that is not there (no
    /// photo yet, or it has just gone to the USB drive) is an empty list.
    static func load() -> [Arrival] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: url.path)) ?? []
        return names
            .filter { $0.hasSuffix(".json") }
            .sorted(by: >)
            .compactMap { read(String($0.dropLast(5))) }
    }

    private static func note(_ id: String) -> URL { url.appendingPathComponent("\(id).json") }

    private static func raw(_ id: String) -> [String: Any]? {
        guard let data = try? Data(contentsOf: note(id)) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    private static func read(_ id: String) -> Arrival? {
        guard let r = raw(id),
              let photo = r["photo"] as? String,
              let condition = r["condition"] as? String,
              let qty = r["qty"] as? Int,
              // The photo's name comes from a file a person could edit; it must
              // stay a plain name inside this folder.
              !photo.contains("/"), !photo.contains("..")
        else { return nil }
        let ai = r["ai"] as? [String: Any]
        let matchName: (Any?) -> String? = { ($0 as? [String: Any])?["name"] as? String }
        let matches = ([ai?["match"]] + ((ai?["others"] as? [Any]) ?? [])).compactMap(matchName)
        let place = r["where"] as? [String: Any]
        return Arrival(
            id: id,
            photo: url.appendingPathComponent(photo),
            name: r["name"] as? String,
            condition: condition,
            qty: qty,
            comment: r["comment"] as? String,
            by: r["by"] as? String ?? "",
            at: r["at"] as? String ?? "",
            inbox: r["inbox"] as? String,
            skipped: r["skipped"] as? Bool ?? false,
            aiWhat: ai?["what"] as? String,
            aiMatches: matches,
            lat: (place?["lat"] as? NSNumber)?.doubleValue,
            lon: (place?["lon"] as? NSNumber)?.doubleValue
        )
    }

    /// Add one fact to an arrival's note file, keeping everything else in it.
    static func mark(_ id: String, _ key: String, _ value: Any) throws {
        guard var r = raw(id) else { throw CocoaError(.fileNoSuchFile) }
        r[key] = value
        let data = try JSONSerialization.data(withJSONObject: r, options: [.prettyPrinted, .sortedKeys])
        try data.write(to: note(id), options: .atomic)
    }
}
