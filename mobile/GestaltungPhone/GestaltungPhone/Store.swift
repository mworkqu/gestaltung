import Foundation
import Observation

@Observable
@MainActor
final class Store {
    var summary: Summary?
    /// The whole-website report. Nil until the first refresh answers.
    var report: Report?
    var reportError: String?
    /// Supply, inventory and demand. Nil until the first refresh answers.
    var business: BusinessSummary?
    var businessError: String?
    var loading = false
    var errorMessage: String?
    var lastRefresh: Date?
    var signedIn = false
    var includeTest = false

    /// Details already fetched, so reopening an idea is instant.
    private(set) var details: [String: IdeaDetail] = [:]
    var detailError: String?

    // Not observable state — just the two collaborators the store talks to.
    @ObservationIgnored private let auth: Auth
    @ObservationIgnored private let api: API

    init() {
        let auth = Auth()
        self.auth = auth
        self.api = API(auth: auth)
    }

    func start() async {
        signedIn = await auth.isSignedIn
        if signedIn { await refresh() }
    }

    func signIn(email: String, password: String) async -> Bool {
        loading = true
        errorMessage = nil
        defer { loading = false }
        do {
            try await auth.signIn(email: email, password: password)
            signedIn = true
            await refresh()
            // A non-admin signs in to Supabase fine but gets 403 from the site;
            // treat that as a failed sign-in rather than an empty dashboard.
            if summary == nil, errorMessage != nil {
                await auth.signOut()
                signedIn = false
                return false
            }
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    func signOut() async {
        await auth.signOut()
        signedIn = false
        summary = nil
        report = nil
        reportError = nil
        business = nil
        businessError = nil
        details = [:]
        lastRefresh = nil
        errorMessage = nil
    }

    func refresh() async {
        loading = true
        defer { loading = false }

        // Both feeds at once: the report is the heavier call, and the ideas
        // list should not wait behind it. A failing report costs its own
        // sections only — it never blanks the ideas.
        async let summaryResult = api.summary(includeTest: includeTest)
        async let reportResult = api.report()
        async let businessResult = api.business(includeTest: includeTest)

        do {
            summary = try await summaryResult
            details = [:]
            errorMessage = nil
            lastRefresh = Date()
        } catch {
            errorMessage = error.localizedDescription
            if case API.APIError.signInNeeded = error {
                await auth.signOut()
                signedIn = false
            }
        }

        do {
            report = try await reportResult
            reportError = nil
        } catch {
            reportError = error.localizedDescription
        }

        do {
            business = try await businessResult
            businessError = nil
        } catch {
            businessError = error.localizedDescription
        }
    }

    // MARK: - Own stock

    /// Search the catalogue. Returns [] for a search too short to be useful.
    func searchParts(_ query: String) async -> [PartHit] {
        guard query.trimmingCharacters(in: .whitespacesAndNewlines).count >= 2 else { return [] }
        do { return try await api.searchParts(query) } catch { return [] }
    }

    /// Put units on our own shelf, then refresh so the numbers move.
    ///
    /// Returns the site's own account of what happened, or an error message.
    func addStock(partId: String?, newName: String?, unitPrice: Double?, qty: Int) async -> AddStockResult {
        do {
            let out = try await api.addStock(partId: partId, newName: newName, unitPrice: unitPrice, qty: qty)
            await refreshBusiness()
            return .done(out)
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    // MARK: - Employees

    /// The roster and the upload log. Nil until the Employees screen is opened.
    var employees: EmployeesSummary?
    var employeesError: String?
    var employeesBusy = false

    func refreshEmployees() async {
        employeesBusy = true
        employeesError = nil
        defer { employeesBusy = false }
        do {
            employees = try await api.employees()
        } catch {
            employeesError = error.localizedDescription
        }
    }

    // MARK: - The photo inbox

    /// Photos waiting and drafts ready. Nil until the Intake screen is opened.
    var intake: IntakeView?
    var intakeError: String?
    var intakeBusy = false

    func refreshIntake() async {
        intakeBusy = true
        intakeError = nil
        defer { intakeBusy = false }
        do {
            intake = try await api.intake()
        } catch {
            intakeError = error.localizedDescription
        }
    }

    /// Photograph something and put it in the inbox. This adds NOTHING to the
    /// store: the picture waits for Claude, and for you to press Add after.
    @discardableResult
    func addPhoto(_ data: Data, contentType: String) async -> Bool {
        intakeBusy = true
        intakeError = nil
        defer { intakeBusy = false }
        do {
            _ = try await api.uploadPhoto(data, contentType: contentType)
            await refreshIntake()
            return true
        } catch {
            intakeError = error.localizedDescription
            return false
        }
    }

    /// Turn one draft into a part on our shelf, with the count you typed.
    func applyDraft(_ path: String, qty: Int) async -> IntakeApplyResult {
        do {
            let out = try await api.applyDraft(path, qty: qty)
            await refreshIntake()
            await refreshBusiness()
            return .done(out)
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    func discardDraft(_ path: String) async {
        do {
            try await api.discardDraft(path)
            await refreshIntake()
        } catch {
            intakeError = error.localizedDescription
        }
    }

    // MARK: - The catalogue

    /// One category of the catalogue, or everything when `category` is nil.
    func products(category: String?) async -> ProductsResult {
        do { return .loaded(try await api.products(category: category)) } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Fix a product's name or price. The site answers with the product as it
    /// now stands, so the screen shows what was stored, not what was typed.
    func editProduct(id: String, name: String?, unitPrice: Double?) async -> EditProductResult {
        do {
            let item = try await api.editProduct(id: id, name: name, unitPrice: unitPrice)
            // The price feeds the store section's figures, so the next pull of
            // the report should see it. Refreshing the business feed is enough
            // and far cheaper than the whole report.
            await refreshBusiness()
            return .saved(item)
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Reload just the business feed — used after a write, so the whole
    /// dashboard does not have to be fetched again.
    func refreshBusiness() async {
        do {
            business = try await api.business(includeTest: includeTest)
            businessError = nil
        } catch {
            businessError = error.localizedDescription
        }
    }

    func detail(for id: String) -> IdeaDetail? { details[id] }

    func loadDetail(id: String) async {
        if details[id] != nil { return }
        detailError = nil
        do {
            details[id] = try await api.detail(id: id)
        } catch {
            detailError = error.localizedDescription
        }
    }

    // MARK: - Convenience

    var sections: [ReportSection] { report?.sections ?? [] }

    func section(_ key: String) -> ReportSection? { sections.first { $0.key == key } }

    var ideas: [IdeaSummary] { summary?.ideas ?? [] }
    var problems: [Problem] { summary?.problems ?? [] }
    var totals: Totals { summary?.totals ?? Totals() }

    func ideas(_ signal: Signal?) -> [IdeaSummary] {
        guard let signal else { return ideas }
        return ideas.filter { $0.signal == signal }
    }

    var signalCounts: [(Signal, Int)] {
        Signal.allCases.map { s in (s, ideas.filter { $0.signal == s }.count) }
    }
}
