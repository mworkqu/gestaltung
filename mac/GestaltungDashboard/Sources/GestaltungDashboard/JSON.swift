import Foundation

/// A loose JSON value, for the `jsonb` columns (`projects.studio`,
/// `project_events.detail`, `analysis_runs.parsed_response`, …). Those columns
/// hold shapes that change as the site evolves, so the dashboard reads them by
/// key instead of pinning a struct to today's schema: a new field in the site
/// never crashes the dashboard, it just shows up.
enum JSONValue: Codable, Sendable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null; return }
        if let b = try? c.decode(Bool.self) { self = .bool(b); return }
        if let d = try? c.decode(Double.self) { self = .number(d); return }
        if let s = try? c.decode(String.self) { self = .string(s); return }
        if let a = try? c.decode([JSONValue].self) { self = .array(a); return }
        if let o = try? c.decode([String: JSONValue].self) { self = .object(o); return }
        throw DecodingError.dataCorruptedError(in: c, debugDescription: "unsupported JSON value")
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let d): try c.encode(d)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    // MARK: - Reading

    subscript(key: String) -> JSONValue? {
        guard case .object(let o) = self else { return nil }
        return o[key]
    }

    subscript(index: Int) -> JSONValue? {
        guard case .array(let a) = self, a.indices.contains(index) else { return nil }
        return a[index]
    }

    /// Follows a dotted path, e.g. `v.path("spec.understanding.goal")`.
    func path(_ dotted: String) -> JSONValue? {
        var cur: JSONValue? = self
        for part in dotted.split(separator: ".") {
            cur = cur?[String(part)]
            if cur == nil { return nil }
        }
        return cur
    }

    var isNull: Bool { if case .null = self { return true }; return false }

    var stringValue: String? {
        if case .string(let s) = self { return s }
        return nil
    }

    var doubleValue: Double? {
        switch self {
        case .number(let d): return d
        case .string(let s): return Double(s)
        case .bool(let b): return b ? 1 : 0
        default: return nil
        }
    }

    var intValue: Int? { doubleValue.map { Int($0) } }

    var boolValue: Bool? {
        switch self {
        case .bool(let b): return b
        case .number(let d): return d != 0
        case .string(let s):
            switch s.lowercased() {
            case "true", "t", "1", "yes": return true
            case "false", "f", "0", "no": return false
            default: return nil
            }
        default: return nil
        }
    }

    var arrayValue: [JSONValue] {
        if case .array(let a) = self { return a }
        return []
    }

    var objectValue: [String: JSONValue] {
        if case .object(let o) = self { return o }
        return [:]
    }

    var keys: [String] {
        if case .object(let o) = self { return o.keys.sorted() }
        return []
    }

    /// A short single-line rendering, for table cells and summaries.
    var inlineText: String {
        switch self {
        case .null: return "—"
        case .bool(let b): return b ? "yes" : "no"
        case .number(let d): return d == d.rounded() && abs(d) < 1e15
            ? String(Int(d))
            : String(format: "%g", d)
        case .string(let s): return s
        case .array(let a): return a.map(\.inlineText).joined(separator: ", ")
        case .object(let o):
            // Prefer a human field when the object has one.
            for k in ["en", "plain", "text", "label", "name", "title", "oneLine", "goal"] {
                if let v = o[k]?.stringValue, !v.isEmpty { return v }
            }
            return o.keys.sorted().joined(separator: ", ")
        }
    }

    /// Indented multi-line rendering, for the raw inspector.
    func prettyText(indent: Int = 0) -> String {
        let pad = String(repeating: "  ", count: indent)
        switch self {
        case .null, .bool, .number, .string:
            return pad + inlineText
        case .array(let a):
            if a.isEmpty { return pad + "(empty)" }
            return a.enumerated().map { i, v in
                switch v {
                case .object, .array:
                    return "\(pad)\(i + 1).\n" + v.prettyText(indent: indent + 1)
                default:
                    return "\(pad)\(i + 1). \(v.inlineText)"
                }
            }.joined(separator: "\n")
        case .object(let o):
            if o.isEmpty { return pad + "(empty)" }
            return o.keys.sorted().map { k in
                let v = o[k]!
                switch v {
                case .object, .array:
                    return "\(pad)\(k):\n" + v.prettyText(indent: indent + 1)
                default:
                    return "\(pad)\(k): \(v.inlineText)"
                }
            }.joined(separator: "\n")
        }
    }

    /// Bilingual field: the site stores many strings as `{ en, ar }`.
    func localized(preferArabic: Bool) -> String? {
        if let s = stringValue { return s }
        guard case .object(let o) = self else { return nil }
        let order = preferArabic ? ["ar", "en"] : ["en", "ar"]
        for k in order {
            if let v = o[k]?.stringValue, !v.isEmpty { return v }
        }
        return nil
    }
}
