import Foundation

/// The company side of the business: catalogue, supply, stock, orders, money.
///
/// Loaded separately from `Store` and only when the Company section is first
/// opened, because it pulls a few thousand rows that the website dashboard
/// never needs. Like `Store`, each table is fetched on its own so one failure
/// shows as one error instead of an empty screen.
@Observable
@MainActor
final class CompanyStore {
    // Raw rows
    var parts: [PartRow] = []
    var suppliers: [SupplierRow] = []
    var offers: [SupplierOfferRow] = []
    var stock: [OwnStockRow] = []
    var receipts: [RestockReceiptRow] = []
    var orderItems: [PartOrderItemRow] = []
    var payments: [PaymentRow] = []
    var credits: [CreditRow] = []
    var demand: [DemandSignalRow] = []
    var gaps: [SourcingGapRow] = []

    // State
    var loading = false
    var loaded = false
    var lastRefresh: Date?
    var loadErrors: [String] = []

    // Writing
    var writeError: String?
    var writeNote: String?
    var writing = false

    private let supabase: Supabase?
    private let writer: SupabaseWrite?
    let journal = WriteJournal()

    /// Signing in to the site, so shelf changes run the site's own rules
    /// rather than writing `own_stock` behind their back.
    private let session: SiteSession?
    private let stockAPI: StockAPI?
    private let intakeAPI: IntakeAPI?
    private let employeesAPI: EmployeesAPI?
    /// True once a refresh token for the site is on this Mac.
    var siteSignedIn = false
    var siteSignInError: String?

    /// The photo inbox: pictures of things not in the catalogue yet, and the
    /// drafts Claude has written for them. Empty until `refreshIntake()`.
    var intake: IntakeAPI.View_?
    var intakeError: String?
    var intakeBusy = false

    /// What the employees photographed on the staff phones, read from the
    /// folder on this Mac. Not products: see Arrivals.swift.
    var arrivals: [Arrival] = []

    init(config: Config?) {
        if let config {
            self.supabase = Supabase(config: config)
            self.writer = SupabaseWrite(config: config, journal: journal)
            let session = SiteSession(config: config)
            self.session = session
            self.stockAPI = StockAPI(config: config, session: session)
            self.intakeAPI = IntakeAPI(config: config, session: session)
            self.employeesAPI = EmployeesAPI(config: config, session: session)
        } else {
            self.supabase = nil
            self.writer = nil
            self.session = nil
            self.stockAPI = nil
            self.intakeAPI = nil
            self.employeesAPI = nil
        }
    }

    /// Whether this Mac can sign in to the site at all.
    var canSignInToSite: Bool { stockAPI != nil }

    func refreshSiteSignIn() async {
        guard let session else { siteSignedIn = false; return }
        siteSignedIn = await session.hasSavedSession
    }

    func signInToSite(email: String, password: String) async -> Bool {
        guard let session else { return false }
        siteSignInError = nil
        do {
            try await session.signIn(email: email, password: password)
            siteSignedIn = true
            return true
        } catch {
            siteSignInError = error.localizedDescription
            siteSignedIn = false
            return false
        }
    }

    func signOutOfSite() async {
        await session?.signOut()
        siteSignedIn = false
    }

    var canWrite: Bool { writer != nil }

    // MARK: - Lookups

    private(set) var partByID: [String: PartRow] = [:]
    private(set) var supplierByID: [String: SupplierRow] = [:]
    private(set) var stockByPart: [String: Int] = [:]
    private(set) var offersByPart: [String: [SupplierOfferRow]] = [:]

    private func reindex() {
        partByID = Dictionary(parts.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        supplierByID = Dictionary(suppliers.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        stockByPart = Dictionary(stock.compactMap { row in row.qty.map { (row.part_id, $0) } },
                                 uniquingKeysWith: { a, _ in a })
        offersByPart = Dictionary(grouping: offers.compactMap { o in o.part_id.map { (_: String) in o } ?? nil },
                                  by: { $0.part_id ?? "" })
    }

    // MARK: - Money

    /// Everything the site has actually banked, by its own records.
    /// `payments` is the table the site writes when money changes hands.
    var paymentsTotalQAR: Double {
        payments.filter { $0.is_test != true && ($0.status ?? "") != "rejected" }
            .compactMap(\.amount_qar).reduce(0, +)
    }

    /// Orders placed through the store, excluding test rows.
    func orderRevenue(_ orders: [PartOrderRow], includeTest: Bool) -> Double {
        orders.filter { includeTest || $0.is_test != true }
            .compactMap(\.total_qar).reduce(0, +)
    }

    func quotedTotal(_ inquiries: [InquiryRow], includeTest: Bool) -> Double {
        inquiries.filter { includeTest || $0.is_test != true }
            .compactMap(\.final_quote_qar).reduce(0, +)
    }

    /// Credits are a liability: issued credit is money the business owes in
    /// goods. Positive deltas are grants, negative are redemptions.
    var creditsOutstanding: Double {
        credits.compactMap(\.delta).reduce(0, +)
    }

    var creditsGranted: Double {
        credits.compactMap(\.delta).filter { $0 > 0 }.reduce(0, +)
    }

    var creditsRedeemed: Double {
        abs(credits.compactMap(\.delta).filter { $0 < 0 }.reduce(0, +))
    }

    /// What the catalogue would earn if one of everything sold. Not a forecast
    /// — a measure of how the catalogue is priced.
    var catalogueMarginQAR: Double {
        livePartsOnly.compactMap(\.marginQAR).reduce(0, +)
    }

    var partsWithKnownMargin: Int { livePartsOnly.filter { $0.marginQAR != nil }.count }
    var partsWithUnknownMargin: Int { livePartsOnly.filter { $0.marginQAR == nil }.count }
    var partsBelowFloor: [PartRow] { livePartsOnly.filter { $0.below_floor == true } }

    var livePartsOnly: [PartRow] { parts.filter { $0.is_test != true } }

    var publishedParts: [PartRow] { livePartsOnly.filter { $0.is_published == true } }

    /// Median margin percentage across the parts where both numbers are known.
    var medianMarginPct: Double? {
        let values = livePartsOnly.compactMap(\.marginPct).sorted()
        guard !values.isEmpty else { return nil }
        return values[values.count / 2]
    }

    // MARK: - Stock

    var partsFlaggedInOwnStock: [PartRow] { livePartsOnly.filter { $0.in_own_stock == true } }

    /// Parts the catalogue claims are stocked but which have no counted row.
    /// This is the gap between "we say we stock it" and "we know how many".
    var stockedButUncounted: [PartRow] {
        partsFlaggedInOwnStock.filter { stockByPart[$0.id] == nil }
    }

    var countedParts: Int { stockByPart.count }

    var totalUnitsOnHand: Int { stockByPart.values.reduce(0, +) }

    /// Value of the shelf at what it cost us, not at the sell price — the only
    /// honest way to put a number on stock you have not sold yet.
    var stockValueAtCostQAR: Double {
        stockByPart.reduce(into: 0.0) { sum, pair in
            guard let part = partByID[pair.key], let cost = part.landed_cost_qar else { return }
            sum += cost * Double(pair.value)
        }
    }

    /// Parts whose stock value cannot be worked out, so the figure above is a
    /// floor and not the whole shelf.
    var stockValueUnknownParts: Int {
        stockByPart.keys.filter { partByID[$0]?.landed_cost_qar == nil }.count
    }

    // MARK: - Supply

    var standings: [SupplierStanding] {
        let bySupplier = Dictionary(grouping: offers, by: { $0.supplier_id ?? "" })
        return suppliers.map { s in
            let mine = bySupplier[s.id] ?? []
            let leads = mine.compactMap(\.lead_time_days).sorted()
            let cutoff = Date().addingTimeInterval(-30 * 86_400)
            return SupplierStanding(
                supplier: s,
                offerCount: mine.count,
                activeOffers: mine.filter { $0.active == true }.count,
                partsCovered: Set(mine.compactMap(\.part_id)).count,
                medianLeadDays: leads.isEmpty ? nil : leads[leads.count / 2],
                staleOffers: mine.filter { ($0.checked ?? .distantPast) < cutoff }.count
            )
        }
        .sorted { $0.partsCovered > $1.partsCovered }
    }

    /// Published parts with nothing active behind them — the catalogue is
    /// advertising something no supplier currently offers.
    var partsWithoutActiveOffer: [PartRow] {
        publishedParts.filter { part in
            (offersByPart[part.id] ?? []).first(where: { $0.active == true }) == nil
        }
    }

    // MARK: - Demand

    /// Requests we could not serve: a search that found nothing, or a line of
    /// a project's parts list with no part to fill it. A signal that names a
    /// part (`view`, `add_to_cart`) is interest in something we DO sell, so it
    /// is counted under `interestByPart`, not here.
    var unservedDemand: [DemandSignalRow] {
        demand.filter { !$0.served && $0.part_id == nil }
            .sorted { ($0.at ?? .distantPast) > ($1.at ?? .distantPast) }
    }

    /// The same thing asked for repeatedly is the strongest buy signal there is.
    /// A parts-list line reads "M3 screws — what they are for"; the purpose
    /// differs per project, so lines are grouped by the item before the dash.
    var demandByTerm: [(term: String, count: Int, lastSeen: Date?)] {
        func item(_ r: DemandSignalRow) -> String {
            let w = r.wanted.trimmingCharacters(in: .whitespacesAndNewlines)
            guard r.kind == "bom_unmatched", let dash = w.range(of: " — ") else { return w }
            return String(w[..<dash.lowerBound])
        }
        return Dictionary(grouping: unservedDemand, by: { item($0).lowercased() })
            .map { key, rows in
                (term: rows.first.map(item) ?? key,
                 count: rows.count,
                 lastSeen: rows.compactMap(\.at).max())
            }
            .sorted { a, b in a.count != b.count ? a.count > b.count : (a.lastSeen ?? .distantPast) > (b.lastSeen ?? .distantPast) }
    }

    /// Parts we sell that visitors looked at or put in the cart, most carted first.
    var interestByPart: [(id: String, name: String, views: Int, carts: Int, lastSeen: Date?)] {
        let nameByID = Dictionary(parts.map { ($0.id, $0.name ?? $0.sku ?? "Unnamed part") }, uniquingKeysWith: { a, _ in a })
        let rows = demand.filter { $0.part_id != nil && ($0.kind == "view" || $0.kind == "add_to_cart") }
        typealias Row = (id: String, name: String, views: Int, carts: Int, lastSeen: Date?)
        var out: [Row] = []
        for (id, list) in Dictionary(grouping: rows, by: { $0.part_id ?? "" }) {
            let views = list.filter { $0.kind == "view" }.count
            let carts = list.count - views
            let name = nameByID[id] ?? "A part that is no longer in the catalogue"
            out.append((id: id, name: name, views: views, carts: carts, lastSeen: list.compactMap(\.at).max()))
        }
        return out.sorted { a, b in a.carts != b.carts ? a.carts > b.carts : a.views > b.views }
    }

    var openGaps: [SourcingGapRow] {
        gaps.sorted { ($0.last ?? .distantPast) > ($1.last ?? .distantPast) }
    }

    // MARK: - Things worth acting on

    /// The company's to-do list, derived rather than stored. Every entry says
    /// which number produced it.
    var flags: [StockFlag] {
        var out: [StockFlag] = []

        for part in stockedButUncounted.prefix(200) {
            out.append(StockFlag(part: part, reason: .noStockRecord,
                                 detail: "Marked as stocked in the catalogue, but own_stock has no count."))
        }
        for part in partsBelowFloor.prefix(200) {
            let m = part.marginQAR.map { String(format: "%.0f QAR", $0) } ?? "unknown"
            out.append(StockFlag(part: part, reason: .belowFloor,
                                 detail: "The site flagged below_floor. Margin per unit: \(m)."))
        }
        for part in publishedParts.filter({ $0.landed_cost_qar == nil }).prefix(200) {
            out.append(StockFlag(part: part, reason: .noCost,
                                 detail: "Published for sale with no landed cost, so profit on it is unknown."))
        }
        for part in partsWithoutActiveOffer.prefix(200) {
            out.append(StockFlag(part: part, reason: .noOffer,
                                 detail: "Published, but no supplier offer is active."))
        }
        return out
    }

    func flagCount(_ reason: StockFlag.Reason) -> Int {
        flags.filter { $0.reason == reason }.count
    }

    // MARK: - Loading

    func refresh() async {
        guard let supabase else { return }
        loading = true
        loadErrors = []
        // A load that was cut short has loaded nothing: leave `loaded` false
        // so opening the Company side tries again.
        defer { loading = false; loaded = !Task.isCancelled; lastRefresh = Date() }

        async let partsTask = fetch("parts") {
            // The site answers with at most 1,000 rows per request, whatever
            // limit is asked for, so the catalogue is read page by page.
            // (`id` breaks ties so a page boundary cannot skip or repeat a part.)
            var all: [PartRow] = []
            while all.count < 10_000 {
                let page = try await supabase.rows("parts",
                    select: "id,sku,name,name_ar,category,unit_price,landed_cost_qar,expected_income_qar,income_pct,below_floor,stock_status,in_own_stock,is_published,min_order_qty,lead_time_class,is_test,updated_at",
                    order: "updated_at.desc,id.asc", limit: 1000,
                    filters: ["offset": String(all.count)], as: PartRow.self)
                all += page
                if page.count < 1000 { break }
            }
            return all
        }
        async let suppliersTask = fetch("suppliers") {
            try await supabase.rows("suppliers", order: "rank.asc", limit: 200, as: SupplierRow.self)
        }
        async let offersTask = fetch("supplier_offers") {
            try await supabase.rows("supplier_offers",
                select: "id,part_id,supplier_id,supplier_sku,cost,retail_price,currency,moq,lead_time_days,availability,active,last_checked_at",
                order: "updated_at.desc", limit: 3000, as: SupplierOfferRow.self)
        }
        async let stockTask = fetch("own_stock") {
            try await supabase.rows("own_stock", order: "updated_at.desc", limit: 3000, as: OwnStockRow.self)
        }
        async let receiptsTask = fetch("restock_receipts") {
            try await supabase.rows("restock_receipts", order: "received_at.desc", limit: 500, as: RestockReceiptRow.self)
        }
        async let itemsTask = fetch("part_order_items") {
            try await supabase.rows("part_order_items",
                select: "id,order_id,part_id,part_sku,part_name,quantity,unit_price_qar,line_total_qar",
                limit: 2000, as: PartOrderItemRow.self)
        }
        async let paymentsTask = fetch("payments") {
            try await supabase.rows("payments",
                select: "id,user_id,kind,product,amount_qar,method,status,created_at,is_test",
                order: "created_at.desc", limit: 1000, as: PaymentRow.self)
        }
        async let creditsTask = fetch("credits_ledger") {
            try await supabase.rows("credits_ledger",
                select: "id,user_id,kind,delta,reason,note,created_at",
                order: "created_at.desc", limit: 1000, as: CreditRow.self)
        }
        async let demandTask = fetch("demand_signals") {
            try await supabase.rows("demand_signals",
                select: "id,kind,part_id,quantity,search_term,bom_label,note,source_page,served_at,created_at",
                order: "created_at.desc", limit: 1000, as: DemandSignalRow.self)
        }
        async let gapsTask = fetch("sourcing_gaps") {
            try await supabase.rows("sourcing_gaps", order: "last_seen.desc", limit: 500, as: SourcingGapRow.self)
        }

        parts = await partsTask ?? parts
        suppliers = await suppliersTask ?? suppliers
        offers = await offersTask ?? offers
        stock = await stockTask ?? stock
        receipts = await receiptsTask ?? receipts
        orderItems = await itemsTask ?? orderItems
        payments = await paymentsTask ?? payments
        credits = await creditsTask ?? credits
        demand = await demandTask ?? demand
        gaps = await gapsTask ?? gaps
        reindex()
    }

    private func fetch<T>(_ label: String, _ work: () async throws -> [T]) async -> [T]? {
        do { return try await work() } catch {
            loadErrors.append("\(label): \(error.localizedDescription)")
            return nil
        }
    }

    // MARK: - Writing (each one is called only after the user confirms)

    /// Set the shelf count for a part, through the site's own endpoint.
    ///
    /// This used to upsert `own_stock` straight from here, which saved the
    /// number but never created the own-stock offer — so the product was not
    /// actually sold from our shelf first. The site does the whole job.
    func setStock(part: PartRow, qty: Int) async {
        guard let stockAPI else { return }
        writing = true; writeError = nil; writeNote = nil
        defer { writing = false }
        do {
            let out = try await stockAPI.setCount(partID: part.id, qty: qty)
            await journal.record(what: "Set stock to \(qty)", table: "own_stock (via the site)",
                           detail: part.label, outcome: out.plain)
            writeNote = out.plain
            if out.shelf.error != nil { writeError = out.shelf.error }
            await refresh()
        } catch {
            writeError = error.localizedDescription
        }
    }

    /// Count a part we only know by id — a catalogue hit that is not in the
    /// page of parts this dashboard has loaded.
    func setStockByID(partID: String, label: String, qty: Int) async {
        guard let stockAPI else { return }
        writing = true; writeError = nil; writeNote = nil
        defer { writing = false }
        do {
            let out = try await stockAPI.setCount(partID: partID, qty: qty)
            await journal.record(what: "Set stock to \(qty)", table: "own_stock (via the site)",
                                 detail: label, outcome: out.plain)
            writeNote = out.plain
            if out.shelf.error != nil { writeError = out.shelf.error }
            await refresh()
        } catch {
            writeError = error.localizedDescription
        }
    }

    /// Add something that is not in the catalogue yet, then count it.
    func addNewPart(name: String, unitPrice: Double?, qty: Int) async -> Bool {
        guard let stockAPI else { return false }
        writing = true; writeError = nil; writeNote = nil
        defer { writing = false }
        do {
            let out = try await stockAPI.addNewPart(name: name, unitPrice: unitPrice, qty: qty)
            await journal.record(what: "Created part and counted \(qty)", table: "parts, own_stock (via the site)",
                           detail: name, outcome: out.plain)
            writeNote = out.plain
            if out.shelf.error != nil { writeError = out.shelf.error }
            await refresh()
            return out.shelf.error == nil
        } catch {
            writeError = error.localizedDescription
            return false
        }
    }

    // MARK: - Employees

    /// Who works here and what each of them has photographed. Nil until the
    /// Employees screen is opened.
    var employees: EmployeesAPI.View_?
    var employeesError: String?
    var employeesBusy = false

    func refreshEmployees() async {
        guard let employeesAPI else { return }
        employeesBusy = true; employeesError = nil
        defer { employeesBusy = false }
        do {
            employees = try await employeesAPI.load()
        } catch {
            employeesError = error.localizedDescription
        }
    }

    // MARK: - The photo inbox

    /// What is waiting to be looked at, and what Claude has already described.
    func refreshIntake() async {
        guard let intakeAPI else { return }
        intakeBusy = true; intakeError = nil
        defer { intakeBusy = false }
        do {
            intake = try await intakeAPI.load()
        } catch {
            intakeError = error.localizedDescription
        }
    }

    // MARK: - Arrivals from the staff phones

    func refreshArrivals() {
        arrivals = ArrivalsFolder.load()
    }

    /// Approve one arrival: its photo goes into the photo inbox, where it is
    /// described and where Add is pressed. Nothing reaches the store here.
    /// The note file remembers which inbox photo it became.
    func approveArrival(_ arrival: Arrival) async {
        guard let intakeAPI else { return }
        intakeBusy = true; intakeError = nil
        defer { intakeBusy = false }
        do {
            let data = try Data(contentsOf: arrival.photo)
            let path = try await intakeAPI.upload(data, contentType: "image/jpeg")
            try ArrivalsFolder.mark(arrival.id, "inbox", path)
            await journal.record(what: "Approved a staff photo into the inbox", table: "part-intake (storage)",
                                 detail: "\(arrival.id) → \(path)", outcome: "ok")
        } catch {
            intakeError = error.localizedDescription
        }
        refreshArrivals()
        await refreshIntake()
    }

    /// Set one aside without sending it anywhere. The photo stays in the folder.
    func skipArrival(_ arrival: Arrival) {
        do { try ArrivalsFolder.mark(arrival.id, "skipped", true) } catch { intakeError = error.localizedDescription }
        refreshArrivals()
    }

    /// Put pictures in the inbox. This adds NOTHING to the store: they sit in
    /// a private bucket until Claude has described them and you press Add.
    @discardableResult
    func addPhotos(_ files: [(data: Data, contentType: String)]) async -> Int {
        guard let intakeAPI else { return 0 }
        intakeBusy = true; intakeError = nil
        defer { intakeBusy = false }
        var saved = 0
        for file in files {
            do {
                _ = try await intakeAPI.upload(file.data, contentType: file.contentType)
                saved += 1
            } catch {
                // Keep going: one bad photo should not stop the rest of a drop.
                intakeError = error.localizedDescription
            }
        }
        if saved > 0 { await refreshIntake() }
        return saved
    }

    /// Turn one draft into a part on the shelf, with the count you typed.
    func applyDraft(_ file: IntakeAPI.DraftFile, qty: Int) async -> Bool {
        guard let intakeAPI else { return false }
        writing = true; writeError = nil; writeNote = nil
        defer { writing = false }
        do {
            let out = try await intakeAPI.apply(draft: file.path, qty: qty)
            await journal.record(what: out.created ? "Created part from a photo and counted \(qty)" : "Counted \(qty) from a photo",
                                 table: "parts, own_stock (via the site)",
                                 detail: file.draft.title, outcome: out.plain)
            writeNote = out.plain
            await refreshIntake()
            await refresh()
            return true
        } catch {
            writeError = error.localizedDescription
            return false
        }
    }

    /// Throw a draft away without creating anything.
    func discardDraft(_ file: IntakeAPI.DraftFile) async {
        guard let intakeAPI else { return }
        do {
            try await intakeAPI.discard(draft: file.path)
            await journal.record(what: "Discarded a photo draft", table: "part-intake (storage)",
                                 detail: file.draft.title, outcome: "Nothing was created.")
            await refreshIntake()
        } catch {
            intakeError = error.localizedDescription
        }
    }

    /// Drop a photo nobody has drafted yet.
    func discardPhoto(_ photo: IntakeAPI.Photo) async {
        guard let intakeAPI else { return }
        do {
            try await intakeAPI.discard(photo: photo.path)
            await refreshIntake()
        } catch {
            intakeError = error.localizedDescription
        }
    }

    /// Catalogue search for the add-an-item sheet.
    func searchCatalogue(_ query: String) async -> [StockAPI.PartHit] {
        guard let stockAPI else { return [] }
        do { return try await stockAPI.search(query) } catch { return [] }
    }

    func recordReceipt(part: PartRow, supplier: SupplierRow?, quantity: Int) async {
        guard let writer else { return }
        writing = true; writeError = nil; writeNote = nil
        defer { writing = false }
        do {
            let row = try await writer.recordReceipt(partID: part.id,
                                                     supplierID: supplier?.id,
                                                     quantity: quantity)
            receipts.insert(row, at: 0)
            writeNote = "Receipt recorded: \(quantity) × \(part.label)."
        } catch {
            writeError = error.localizedDescription
        }
    }

    func setOrderStatus(order: PartOrderRow, status: String, note: String?) async -> PartOrderRow? {
        guard let writer else { return nil }
        writing = true; writeError = nil; writeNote = nil
        defer { writing = false }
        do {
            let row = try await writer.setOrderStatus(orderID: order.id, status: status, note: note)
            writeNote = "Order moved to \(status)."
            return row
        } catch {
            writeError = error.localizedDescription
            return nil
        }
    }
}
