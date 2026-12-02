import SwiftUI
import UniformTypeIdentifiers

/// The photo inbox.
///
/// Three columns of the same story: photos waiting to be looked at, what
/// Claude made of them, and the count you type to turn one into stock.
/// Dropping a picture here adds NOTHING to the store — that is the point of
/// the screen. A photo is a photo until you press Add.
struct IntakeView: View {
    @Bindable var company: CompanyStore

    @State private var picking = false
    @State private var dropping = false
    @State private var counts: [String: String] = [:]
    @State private var confirming: IntakeAPI.DraftFile?

    private var view: IntakeAPI.View_? { company.intake }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header
                if let note = company.writeNote { Banner(text: note, kind: .good) }
                if let err = company.writeError { Banner(text: err, kind: .bad) }
                if let err = company.intakeError { Banner(text: err, kind: .bad) }
                arrivals
                ready
                waiting
                howItWorks
            }
            .padding(20)
        }
        .background(Viz.plane)
        .task {
            company.refreshArrivals()
            if company.intake == nil { await company.refreshIntake() }
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.jpeg, .png, .webP, .heic], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            Task { await send(urls) }
        }
        .onDrop(of: [.fileURL], isTargeted: $dropping) { providers in
            Task { await send(await urls(from: providers)) }
            return true
        }
        .confirmationDialog(
            confirming.map { "Add \($0.draft.title) to the shelf?" } ?? "",
            isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
            titleVisibility: .visible
        ) {
            if let file = confirming {
                let qty = Int(counts[file.path] ?? "") ?? 0
                Button(file.draft.existingPartId == nil ? "Create it and count \(qty)" : "Count \(qty)") {
                    Task { await company.applyDraft(file, qty: qty); counts[file.path] = nil; confirming = nil }
                }
                Button("Cancel", role: .cancel) { confirming = nil }
            }
        } message: {
            Text(confirming?.draft.existingPartId == nil
                 ? "A new, unpublished part is created and put on our own shelf, so it sells before Voltaat and the rest."
                 : "This part already exists. Its shelf count is set to what you typed.")
        }
    }

    // MARK: - Header

    private var header: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                StatTile(label: "Photos waiting", value: "\(view?.totals.waiting ?? 0)",
                         hint: "Nobody has described these yet.", accent: Viz.inkPrimary, icon: "photo.stack")
                StatTile(label: "Ready to add", value: "\(view?.totals.ready ?? 0)",
                         hint: "Claude has described these. Check, then add.", accent: Viz.good, icon: "checkmark.seal")
            }
            HStack(spacing: 8) {
                Button { picking = true } label: { Label("Add photos…", systemImage: "plus") }
                Button { company.refreshArrivals(); Task { await company.refreshIntake() } } label: { Label("Refresh", systemImage: "arrow.clockwise") }
                if company.intakeBusy { ProgressView().controlSize(.small) }
                Spacer()
            }
            Text(dropping ? "Drop the pictures here." : "Drop pictures anywhere on this screen, or take them on your phone — the inbox is the same one.")
                .font(.caption)
                .foregroundStyle(dropping ? Viz.good : Viz.inkMuted)
        }
    }

    // MARK: - Arrivals from the staff phones

    @ViewBuilder
    private var arrivals: some View {
        let open = company.arrivals.filter { $0.inbox == nil && !$0.skipped }
        let approved = company.arrivals.filter { $0.inbox != nil }.count
        Card("From the staff phones",
             subtitle: "Photographed by employees as items came in. Kept in \(ArrivalsFolder.url.path) on this Mac. Nothing is in the store until you approve it and then press Add.") {
            if open.isEmpty {
                EmptyHint(text: approved == 0 ? "Nothing has come in from the phones yet." : "All \(approved) in the folder are approved.")
            } else {
                // By person: each employee's pile together, whoever sent
                // something most recently first.
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(byEmployee(open), id: \.who) { group in
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 8) {
                                Image(systemName: "person.crop.circle").foregroundStyle(Viz.series1)
                                Text(group.label).font(.headline).foregroundStyle(Viz.inkPrimary)
                                Pill(text: "\(group.items.count) to go through", color: Viz.warning)
                                Spacer()
                                Text(group.who).font(.caption2).foregroundStyle(Viz.inkMuted).textSelection(.enabled)
                            }
                            ForEach(group.items) { a in
                                arrivalRow(a)
                                if a.id != group.items.last?.id { Divider().overlay(Viz.hairline) }
                            }
                        }
                    }
                }
            }
        }
    }

    /// One employee's arrivals. Newest sender first, so the pile you are
    /// working through is at the top.
    private struct EmployeeGroup { let who: String; let label: String; let items: [Arrival] }

    private func byEmployee(_ items: [Arrival]) -> [EmployeeGroup] {
        var order: [String] = []
        var piles: [String: [Arrival]] = [:]
        for a in items.sorted(by: { $0.at > $1.at }) {
            let who = a.by.isEmpty ? "unknown" : a.by
            if piles[who] == nil { order.append(who) }
            piles[who, default: []].append(a)
        }
        return order.map { EmployeeGroup(who: $0, label: personLabel($0), items: piles[$0] ?? []) }
    }

    /// The name part of an address, as a heading.
    private func personLabel(_ email: String) -> String {
        let head = email.split(separator: "@").first.map(String.init) ?? email
        let words = head.replacingOccurrences(of: "[._-]+", with: " ", options: .regularExpression)
            .replacingOccurrences(of: "[0-9]+", with: "", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        return words.isEmpty ? head : words.capitalized
    }

    private func arrivalRow(_ a: Arrival) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Group {
                if let image = NSImage(contentsOf: a.photo) {
                    Image(nsImage: image).resizable().aspectRatio(contentMode: .fill)
                } else {
                    Image(systemName: "photo").foregroundStyle(Viz.inkMuted)
                }
            }
            .frame(width: 92, height: 92)
            .background(Viz.plane)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Viz.hairline, lineWidth: 1))

            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Text(a.name ?? "Unnamed item").font(.headline).foregroundStyle(Viz.inkPrimary)
                    Pill(text: a.conditionLabel, color: a.condition == "damaged" ? Viz.critical : Viz.inkSecondary)
                }
                HStack(spacing: 12) {
                    KeyValue(key: "Count", value: "\(a.qty)")
                    KeyValue(key: "From", value: a.by)
                    KeyValue(key: "When", value: a.when)
                }
                if let comment = a.comment {
                    Text(comment).font(.caption).foregroundStyle(Viz.inkSecondary)
                }
                if let map = a.map {
                    Link(destination: map) { Label("Where it was taken", systemImage: "mappin.and.ellipse").font(.caption) }
                }
                if let guess = a.aiLine {
                    Text(guess).font(.caption).foregroundStyle(Viz.inkMuted)
                        .help("A suggestion from the AI on this Mac. Check it before you press Add.")
                }
            }

            Spacer(minLength: 8)

            VStack(alignment: .trailing, spacing: 8) {
                Button("Approve") { Task { await company.approveArrival(a) } }
                    .buttonStyle(.borderedProminent)
                    .disabled(company.intakeBusy)
                    .help("Sends the photo to the inbox below to be described. Adds nothing to the store.")
                Button("Skip") { company.skipArrival(a) }
                    .buttonStyle(.link)
                    .foregroundStyle(Viz.inkSecondary)
            }
            .frame(width: 150)
        }
    }

    // MARK: - Drafts

    @ViewBuilder
    private var ready: some View {
        Card("Ready to add", subtitle: "What Claude made of each photo. Nothing is in the store until you press Add.") {
            if (view?.ready ?? []).isEmpty {
                EmptyHint(text: "Nothing yet. Put photos in the inbox, then ask Claude to go through them.")
            } else {
                VStack(spacing: 14) {
                    ForEach(view?.ready ?? []) { file in
                        draftRow(file)
                        if file.id != view?.ready.last?.id { Divider().overlay(Viz.hairline) }
                    }
                }
            }
        }
    }

    private func draftRow(_ file: IntakeAPI.DraftFile) -> some View {
        let d = file.draft
        return HStack(alignment: .top, spacing: 14) {
            thumbnail(for: d.photo, size: 92)

            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Text(d.title).font(.headline).foregroundStyle(Viz.inkPrimary)
                    Pill(text: confidenceLabel(d.confidence), color: confidenceColor(d.confidence))
                    if d.existingPartId != nil {
                        Pill(text: "Already in the catalogue", color: Viz.inkSecondary)
                    }
                }
                if let np = d.newPart {
                    if let c = np.category { Text(c).font(.caption).foregroundStyle(Viz.inkSecondary) }
                    if let desc = np.description { Text(desc).font(.caption).foregroundStyle(Viz.inkSecondary) }
                    HStack(spacing: 12) {
                        if let p = np.unitPrice, p > 0 { KeyValue(key: "Price", value: Fmt.qar(p)) }
                        if let s = np.sku { KeyValue(key: "SKU", value: s) }
                    }
                    if let specs = np.specs, !specs.isEmpty {
                        Text(specs.sorted(by: { $0.key < $1.key }).map { "\($0.key): \($0.value)" }.joined(separator: " · "))
                            .font(.caption2).foregroundStyle(Viz.inkMuted)
                    }
                }
                if let qs = d.questions, !qs.isEmpty {
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(qs, id: \.self) { q in
                            Label(q, systemImage: "questionmark.circle").font(.caption).foregroundStyle(Viz.warning)
                        }
                    }
                }
                if let notes = d.notes {
                    Text(notes).font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }

            Spacer(minLength: 8)

            VStack(alignment: .trailing, spacing: 8) {
                HStack(spacing: 6) {
                    Text("Count").font(.caption).foregroundStyle(Viz.inkSecondary)
                    TextField("0", text: Binding(
                        get: { counts[file.path] ?? d.suggestedQty.map(String.init) ?? "" },
                        set: { counts[file.path] = $0.filter(\.isNumber) }
                    ))
                    .frame(width: 70)
                    .multilineTextAlignment(.trailing)
                    .textFieldStyle(.roundedBorder)
                }
                Button("Add to shelf") { confirming = file }
                    .buttonStyle(.borderedProminent)
                    .disabled(company.writing || (Int(counts[file.path] ?? d.suggestedQty.map(String.init) ?? "") == nil))
                Button("Discard") { Task { await company.discardDraft(file) } }
                    .buttonStyle(.link)
                    .foregroundStyle(Viz.critical)
            }
            .frame(width: 150)
        }
    }

    // MARK: - Photos

    @ViewBuilder
    private var waiting: some View {
        Card("Photos waiting", subtitle: "By whoever sent them. In a private bucket: not products, not on the shelf, not in the shop.") {
            let groups = view?.groups ?? []
            if groups.isEmpty {
                EmptyHint(text: "The inbox is empty.")
            } else {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(groups) { group in
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(spacing: 8) {
                                Image(systemName: group.by == nil ? "questionmark.circle" : "person.crop.circle")
                                    .foregroundStyle(group.by == nil ? Viz.inkMuted : Viz.series1)
                                Text(group.label).font(.headline).foregroundStyle(Viz.inkPrimary)
                                if group.waiting > 0 { Pill(text: "\(group.waiting) for Claude", color: Viz.warning) }
                                Spacer()
                                if let who = group.by {
                                    Text(who).font(.caption2).foregroundStyle(Viz.inkMuted).textSelection(.enabled)
                                }
                            }
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), spacing: 12)], spacing: 12) {
                                ForEach(group.photos) { p in
                                    VStack(alignment: .leading, spacing: 4) {
                                        thumbnail(for: p.path, size: 130)
                                        Text(p.drafted ? "Described" : "Waiting for Claude")
                                            .font(.caption2)
                                            .foregroundStyle(p.drafted ? Viz.good : Viz.inkMuted)
                                        Text(p.sizeText).font(.caption2).foregroundStyle(Viz.inkMuted)
                                        Button("Delete") { Task { await company.discardPhoto(p) } }
                                            .buttonStyle(.link).font(.caption2).foregroundStyle(Viz.critical)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private func thumbnail(for path: String, size: CGFloat) -> some View {
        Group {
            if let s = view?.urls[path], let url = URL(string: s) {
                AsyncImage(url: url) { image in
                    image.resizable().aspectRatio(contentMode: .fill)
                } placeholder: {
                    ProgressView().controlSize(.small)
                }
            } else {
                Image(systemName: "photo").foregroundStyle(Viz.inkMuted)
            }
        }
        .frame(width: size, height: size)
        .background(Viz.plane)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Viz.hairline, lineWidth: 1))
    }

    private var howItWorks: some View {
        Card("How this works") {
            VStack(alignment: .leading, spacing: 6) {
                Label("Photograph the thing — here, or on the phone. It goes in the inbox and nothing else happens.", systemImage: "1.circle")
                Label("Tell Claude \"go through the part inbox\". It looks at each picture, searches the catalogue, asks about anything a photo cannot settle, and writes a draft.", systemImage: "2.circle")
                Label("Come back here, read the draft, type how many you have, press Add. Only then is there a part, and it is unpublished until you finish it on the website.", systemImage: "3.circle")
            }
            .font(.caption)
            .foregroundStyle(Viz.inkSecondary)
        }
    }

    // MARK: - Files in

    private func urls(from providers: [NSItemProvider]) async -> [URL] {
        var out: [URL] = []
        for p in providers {
            if let url = try? await p.loadItem(forTypeIdentifier: UTType.fileURL.identifier) as? Data,
               let s = String(data: url, encoding: .utf8), let u = URL(string: s) {
                out.append(u)
            }
        }
        return out
    }

    private func send(_ urls: [URL]) async {
        var files: [(data: Data, contentType: String)] = []
        for url in urls {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url), let type = contentType(for: url) else { continue }
            files.append((data, type))
        }
        guard !files.isEmpty else { return }
        await company.addPhotos(files)
    }

    private func contentType(for url: URL) -> String? {
        switch url.pathExtension.lowercased() {
        case "jpg", "jpeg": return "image/jpeg"
        case "png": return "image/png"
        case "webp": return "image/webp"
        case "heic": return "image/heic"
        default: return nil
        }
    }

    private func confidenceLabel(_ c: String) -> String {
        switch c {
        case "high": return "Sure"
        case "medium": return "Fairly sure"
        default: return "Not sure — look"
        }
    }

    private func confidenceColor(_ c: String) -> Color {
        switch c {
        case "high": return Viz.good
        case "medium": return Viz.warning
        default: return Viz.critical
        }
    }
}

/// A one-line result or error above the cards.
private struct Banner: View {
    enum Kind { case good, bad }
    let text: String
    let kind: Kind

    var body: some View {
        Label(text, systemImage: kind == .good ? "checkmark.circle" : "exclamationmark.triangle")
            .font(.callout)
            .foregroundStyle(kind == .good ? Viz.good : Viz.critical)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background((kind == .good ? Viz.good : Viz.critical).opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
    }
}
