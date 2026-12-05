import Foundation

// The only code in this app that changes the live database.
//
// It is kept apart from `Supabase` on purpose. `Supabase` is GET-only and
// always will be; everything that can alter a customer's data lives here, in
// one file you can read in a minute, so there is never a question about what
// this dashboard is capable of.
//
// Three rules hold for every method below:
//
//   1. It touches exactly one named table and one named row. There is no
//      "update where" that could sweep the table.
//   2. It returns the row the database actually stored, so the UI shows the
//      saved truth rather than what it hoped it sent.
//   3. It writes a line to the local journal (see `WriteJournal`) before and
//      after, so there is a record on this Mac of every change made from here.
//
// The caller is responsible for confirming with the user first. Nothing here
// asks; it only does.

actor SupabaseWrite {
    private let base: URL
    private let session: URLSession
    private let journal: WriteJournal

    init(config: Config, journal: WriteJournal) {
        self.base = config.supabaseURL.appendingPathComponent("rest/v1")
        self.journal = journal
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 30
        cfg.httpAdditionalHeaders = [
            "apikey": config.serviceKey,
            "Authorization": "Bearer \(config.serviceKey)",
            "Accept": "application/json",
            "Content-Type": "application/json",
        ]
        self.session = URLSession(configuration: cfg)
    }

    enum WriteError: LocalizedError {
        case http(Int, String, what: String)
        case empty(what: String)
        case orderNotFound(String)
        case badStatus(String)
        case badTransition(from: String, to: String)

        var errorDescription: String? {
            switch self {
            case .http(let code, let body, let what):
                return "\(what) failed — HTTP \(code)\(body.isEmpty ? "" : ": \(body.prefix(300))")"
            case .empty(let what):
                return "\(what): the database accepted the change but returned nothing back."
            case .orderNotFound(let id):
                return "No order with id \(id)."
            case .badStatus(let s):
                return "\"\(s)\" is not an order status. The site uses: "
                    + SupabaseWrite.orderStatuses.joined(separator: ", ") + "."
            case .badTransition(let from, let to):
                return "The site does not allow \(from) → \(to). "
                    + "An order that is already delivered or cancelled is final, and the "
                    + "stages otherwise only move forward."
            }
        }
    }

    // MARK: - Plumbing

    private func send<T: Decodable>(
        method: String,
        table: String,
        query: [String: String],
        body: [String: JSONEncodableValue],
        prefer: String,
        what: String,
        as type: T.Type = T.self
    ) async throws -> [T] {
        await journal.record(what: what, table: table, detail: describe(body), outcome: "sending")

        var comps = URLComponents(url: base.appendingPathComponent(table), resolvingAgainstBaseURL: false)!
        if !query.isEmpty {
            comps.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
        }
        var req = URLRequest(url: comps.url!)
        req.httpMethod = method
        req.setValue(prefer, forHTTPHeaderField: "Prefer")
        req.httpBody = try JSONSerialization.data(withJSONObject: body.mapValues(\.raw))

        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(code) else {
            let text = String(data: data, encoding: .utf8) ?? ""
            await journal.record(what: what, table: table, detail: describe(body),
                                 outcome: "FAILED HTTP \(code) \(text.prefix(200))")
            throw WriteError.http(code, text, what: what)
        }
        let rows = (try? JSONDecoder().decode([T].self, from: data)) ?? []
        await journal.record(what: what, table: table, detail: describe(body),
                             outcome: "ok (\(rows.count) row\(rows.count == 1 ? "" : "s"))")
        return rows
    }

    private func describe(_ body: [String: JSONEncodableValue]) -> String {
        body.keys.sorted().map { "\($0)=\(body[$0]!.display)" }.joined(separator: " ")
    }

    /// A plain read, used only to look at a row before changing it. Nothing
    /// here is shown in the UI — `Supabase` does all the reading for that.
    private func read<T: Decodable>(
        table: String, query: [String: String], what: String, as type: T.Type = T.self
    ) async throws -> [T] {
        var comps = URLComponents(url: base.appendingPathComponent(table), resolvingAgainstBaseURL: false)!
        comps.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
        var req = URLRequest(url: comps.url!)
        req.httpMethod = "GET"
        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(code) else {
            throw WriteError.http(code, String(data: data, encoding: .utf8) ?? "", what: what)
        }
        return (try? JSONDecoder().decode([T].self, from: data)) ?? []
    }

    /// Calls a database function. Used for `order_status_transition_ok`, so the
    /// rule about which status may follow which lives in exactly one place —
    /// the database — instead of being copied into Swift where it could drift.
    private func rpc(_ name: String, _ body: [String: JSONEncodableValue], what: String) async throws -> Data {
        var req = URLRequest(url: base.appendingPathComponent("rpc").appendingPathComponent(name))
        req.httpMethod = "POST"
        req.httpBody = try JSONSerialization.data(withJSONObject: body.mapValues(\.raw))
        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(code) else {
            throw WriteError.http(code, String(data: data, encoding: .utf8) ?? "", what: what)
        }
        return data
    }

    // MARK: - Stock on hand

    // setStock lived here and wrote `own_stock` directly. It was removed on
    // purpose: a count on its own does not make the product sell from our
    // shelf — the site also has to give it the own-stock offer at one day, and
    // park that offer at zero. CompanyStore.setStock now calls the site's
    // POST /api/mobile/stock (see StockAPI), which runs those rules. Do not
    // reintroduce a direct write here.

    /// Record a delivery arriving from a supplier.
    ///
    /// This only writes the receipt. It deliberately does **not** also bump
    /// `own_stock`: the two are separate facts, and silently moving stock
    /// behind a receipt is how counts drift away from the shelf. The UI offers
    /// the stock change as its own confirmed step.
    func recordReceipt(partID: String, supplierID: String?, quantity: Int) async throws -> RestockReceiptRow {
        var body: [String: JSONEncodableValue] = [
            "part_id": .string(partID),
            "quantity": .int(quantity),
            "received_at": .string(ISO8601DateFormatter().string(from: Date())),
        ]
        if let supplierID { body["supplier_id"] = .string(supplierID) }

        let rows: [RestockReceiptRow] = try await send(
            method: "POST",
            table: "restock_receipts",
            query: [:],
            body: body,
            prefer: "return=representation",
            what: "Record receipt of \(quantity)"
        )
        guard let row = rows.first else { throw WriteError.empty(what: "Record receipt") }
        return row
    }

    // MARK: - Orders

    /// Move one order to a new status.
    ///
    /// This is the most consequential write in the app, because the database
    /// does three things of its own the moment the status column changes:
    ///
    ///   • `part_orders_status_history` appends to `order_status_history` —
    ///     so this method must NOT insert a history row itself, or the
    ///     customer's timeline shows the same step twice.
    ///   • `part_orders_notify_status` queues an email to the customer.
    ///   • `part_orders_grant_credits` hands out 3 wiring + 1 CAD credit the
    ///     first time an order reaches `delivered`.
    ///
    /// None of that is undone by changing the status back. So the transition is
    /// checked against the database's own rule (`order_status_transition_ok`)
    /// before anything is written: delivered and cancelled are final, and the
    /// stages otherwise only move forward. The site's admin RPC
    /// (`set_order_status`) enforces the same rule but refuses a service-role
    /// caller, so the check is made here and the update sent directly.
    ///
    /// The note is attached to the history row the trigger created, rather than
    /// written as a second row.
    // MARK: - "Looked at" on an idea

    /// Records that the owner has looked at an idea: one new row in
    /// `project_events`, type `staff_looked_at`. Nothing on the idea itself is
    /// changed, so its "last updated" does not move. The dashboard and the site
    /// both read this row to clear the "Needs a look" label until something
    /// new fails.
    func markLookedAt(projectID: String) async throws -> EventRow {
        let rows: [EventRow] = try await send(
            method: "POST",
            table: "project_events",
            query: [:],
            body: ["project_id": .string(projectID), "type": .string(Open.lookedAtEvent)],
            prefer: "return=representation",
            what: "Mark idea as looked at"
        )
        guard let row = rows.first else { throw WriteError.empty(what: "Mark idea as looked at") }
        return row
    }

    /// The six the database's own check constraint allows, in order.
    static let orderStatuses = ["confirmed", "paid", "sourcing", "shipped", "delivered", "cancelled"]

    func setOrderStatus(orderID: String, status: String, note: String?) async throws -> PartOrderRow {
        guard Self.orderStatuses.contains(status) else { throw WriteError.badStatus(status) }

        // 1. What is it now?
        let current: [PartOrderRow] = try await read(
            table: "part_orders",
            query: ["select": "*", "id": "eq.\(orderID)"],
            what: "Read order before changing it"
        )
        guard let before = current.first else { throw WriteError.orderNotFound(orderID) }
        let from = before.status ?? ""

        // 2. Would the site itself allow this step? Ask the database, so there
        //    is one copy of the rule rather than two that can disagree.
        let verdict = try await rpc(
            "order_status_transition_ok",
            ["p_from": .string(from), "p_to": .string(status)],
            what: "Check \(from) → \(status)"
        )
        let allowed = (String(data: verdict, encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) == "true"
        guard allowed else {
            await journal.record(what: "Set order status to \(status)", table: "part_orders",
                                 detail: "order=\(orderID) from=\(from)",
                                 outcome: "REFUSED — not an allowed transition")
            throw WriteError.badTransition(from: from, to: status)
        }

        // 3. The one write. The three triggers above fire from here.
        let rows: [PartOrderRow] = try await send(
            method: "PATCH",
            table: "part_orders",
            query: ["id": "eq.\(orderID)"],
            body: [
                "status": .string(status),
                "updated_at": .string(ISO8601DateFormatter().string(from: Date())),
            ],
            prefer: "return=representation",
            what: "Set order status \(from) → \(status)"
        )
        guard let row = rows.first else { throw WriteError.empty(what: "Set order status") }

        // 4. Put the note on the row the trigger just wrote. A failure here
        //    loses a comment, not the status change, so it is not fatal — but
        //    it is journalled.
        let trimmed = (note ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            do {
                let latest: [OrderStatusRow] = try await read(
                    table: "order_status_history",
                    query: ["select": "id", "order_id": "eq.\(orderID)",
                            "status": "eq.\(status)", "order": "changed_at.desc", "limit": "1"],
                    what: "Find the history row to annotate"
                )
                if let historyID = latest.first?.id {
                    let _: [OrderStatusRow] = try await send(
                        method: "PATCH",
                        table: "order_status_history",
                        query: ["id": "eq.\(historyID)"],
                        body: ["note": .string(trimmed)],
                        prefer: "return=representation",
                        what: "Note on the status change"
                    )
                } else {
                    await journal.record(what: "Note on the status change", table: "order_status_history",
                                         detail: "order=\(orderID)",
                                         outcome: "no trigger row found — note not saved")
                }
            } catch {
                await journal.record(what: "Note on the status change", table: "order_status_history",
                                     detail: "order=\(orderID)",
                                     outcome: "FAILED \(error.localizedDescription)")
            }
        }
        return row
    }
}

// MARK: - A local record of everything this app changed

/// Appends one line per write to `~/Library/Logs/Gestaltung Dashboard/writes.log`.
///
/// The database has its own history for some tables and none for others. This
/// journal is on this Mac, written by this app, and answers a question the
/// database cannot: *what did I change from here, and when*.
actor WriteJournal {
    private let url: URL
    private(set) var recent: [String] = []

    init() {
        let dir = FileManager.default
            .urls(for: .libraryDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Logs/Gestaltung Dashboard", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        self.url = dir.appendingPathComponent("writes.log")
    }

    var path: String { url.path }

    func record(what: String, table: String, detail: String, outcome: String) {
        let stamp = ISO8601DateFormatter().string(from: Date())
        let line = "\(stamp)\t\(table)\t\(what)\t\(detail)\t\(outcome)\n"
        recent.append(line.trimmingCharacters(in: .newlines))
        if recent.count > 200 { recent.removeFirst(recent.count - 200) }

        if let data = line.data(using: .utf8) {
            if let handle = try? FileHandle(forWritingTo: url) {
                defer { try? handle.close() }
                _ = try? handle.seekToEnd()
                try? handle.write(contentsOf: data)
            } else {
                try? data.write(to: url)
            }
        }
    }
}

// MARK: - A tiny JSON value, so bodies stay typed

/// Keeps write bodies honest: every field is a declared type, and the log line
/// can print it without a second encoding path.
enum JSONEncodableValue: Sendable {
    case string(String)
    case int(Int)
    case double(Double)
    case bool(Bool)

    var raw: Any {
        switch self {
        case .string(let s): return s
        case .int(let i): return i
        case .double(let d): return d
        case .bool(let b): return b
        }
    }

    var display: String {
        switch self {
        case .string(let s): return s
        case .int(let i): return String(i)
        case .double(let d): return String(d)
        case .bool(let b): return String(b)
        }
    }
}
