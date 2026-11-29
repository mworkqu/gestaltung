import SwiftUI

// Signing in to the site, and adding something to the shelf that the catalogue
// does not have yet.
//
// Both live here because they exist for the same reason: shelf changes now go
// through the site's own endpoint (see SiteSession), which authenticates a
// person rather than a key.

/// Asks for the owner's site login. The password is sent straight to Supabase
/// and never stored — only the refresh token is kept, in the login keychain.
struct SiteSignInSheet: View {
    @Bindable var company: CompanyStore
    @Environment(\.dismiss) private var dismiss

    @State private var email = ""
    @State private var password = ""
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Sign in to the site")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Viz.inkPrimary)

            Text("""
                 Changing stock runs the site's own rules — the own-stock offer at one \
                 day, parking it at zero — so it is done as you, not with the service \
                 key. Your password is sent to Supabase and not stored here.
                 """)
                .font(.system(size: 12))
                .foregroundStyle(Viz.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)

            TextField("Email", text: $email)
                .textContentType(.username)
            SecureField("Password", text: $password)
                .textContentType(.password)
                .onSubmit { Task { await go() } }

            if let message = company.siteSignInError {
                Text(message)
                    .font(.system(size: 12))
                    .foregroundStyle(Viz.critical)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button(busy ? "Signing in…" : "Sign in") { Task { await go() } }
                    .keyboardShortcut(.defaultAction)
                    .disabled(busy || email.isEmpty || password.isEmpty)
            }
        }
        .padding(18)
        .frame(width: 420)
    }

    private func go() async {
        busy = true
        defer { busy = false }
        if await company.signInToSite(email: email, password: password) {
            password = ""
            dismiss()
        }
    }
}

/// Add something to the shelf: search the catalogue first, create the part only
/// when nothing matches.
struct AddItemSheet: View {
    @Bindable var company: CompanyStore
    @Environment(\.dismiss) private var dismiss

    @State private var query = ""
    @State private var hits: [StockAPI.PartHit] = []
    @State private var searching = false
    @State private var searched = false
    @State private var picked: StockAPI.PartHit?
    @State private var creating = false
    @State private var newName = ""
    @State private var newPrice = ""
    @State private var qty = "1"
    @State private var busy = false

    private var parsedQty: Int? {
        let t = qty.trimmingCharacters(in: .whitespaces)
        guard let n = Int(t), n >= 0 else { return nil }
        return n
    }

    private var canSave: Bool {
        guard parsedQty != nil, !busy else { return false }
        if picked != nil { return true }
        return creating && newName.trimmingCharacters(in: .whitespaces).count >= 2
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Add to the shelf")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Viz.inkPrimary)

            HStack {
                TextField("Search the catalogue by name or SKU", text: $query)
                    .onSubmit { Task { await search() } }
                Button("Search") { Task { await search() } }
                    .disabled(query.trimmingCharacters(in: .whitespaces).count < 2)
                if searching { ProgressView().controlSize(.small) }
            }

            if let p = picked {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(p.label).font(.system(size: 13, weight: .semibold)).foregroundStyle(Viz.inkPrimary)
                        Text(p.onShelf > 0 ? "\(p.onShelf) on the shelf now" : "nothing on the shelf yet")
                            .font(.system(size: 11)).foregroundStyle(Viz.inkSecondary)
                    }
                    Spacer()
                    Button("Change") { picked = nil }
                }
            } else if !hits.isEmpty {
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(hits) { hit in
                            Button {
                                picked = hit
                                creating = false
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(hit.label).font(.system(size: 12, weight: .medium))
                                        Text((hit.sku ?? "—") + (hit.onShelf > 0 ? " · \(hit.onShelf) on the shelf" : ""))
                                            .font(.system(size: 10)).foregroundStyle(Viz.inkMuted)
                                    }
                                    Spacer()
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .padding(.vertical, 4)
                        }
                    }
                }
                .frame(maxHeight: 160)
            } else if searched {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Nothing in the catalogue matches “\(query)”.")
                        .font(.system(size: 12)).foregroundStyle(Viz.inkSecondary)
                    Button("Add “\(query)” as a new part") {
                        newName = query
                        creating = true
                        picked = nil
                    }
                }
            }

            if creating {
                TextField("Name", text: $newName)
                TextField("Price each in QAR (optional)", text: $newPrice)
                Text("Created unpublished — customers will not see it until you finish it on the website.")
                    .font(.system(size: 11)).foregroundStyle(Viz.inkMuted)
            }

            if picked != nil || creating {
                HStack {
                    Text("Units on the shelf").font(.system(size: 12))
                    TextField("0", text: $qty).frame(width: 80)
                }
                Text("This sets the count to what is on the shelf now; it does not add to it.")
                    .font(.system(size: 11)).foregroundStyle(Viz.inkMuted)
            }

            if let note = company.writeNote {
                Text(note).font(.system(size: 11)).foregroundStyle(Viz.good)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let err = company.writeError {
                Text(err).font(.system(size: 11)).foregroundStyle(Viz.critical)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack {
                Spacer()
                Button("Close") { dismiss() }.keyboardShortcut(.cancelAction)
                Button(busy ? "Saving…" : "Save") { Task { await save() } }
                    .keyboardShortcut(.defaultAction)
                    .disabled(!canSave)
            }
        }
        .padding(18)
        .frame(width: 460)
    }

    private func search() async {
        searching = true
        defer { searching = false }
        hits = await company.searchCatalogue(query)
        searched = true
    }

    private func save() async {
        guard let n = parsedQty else { return }
        busy = true
        defer { busy = false }

        if let p = picked {
            if let part = company.partByID[p.id] {
                await company.setStock(part: part, qty: n)
            } else {
                // The catalogue hit is not in the loaded page of parts; create
                // nothing, just count it through the same endpoint.
                await company.setStockByID(partID: p.id, label: p.label, qty: n)
            }
        } else {
            let price = Double(newPrice.trimmingCharacters(in: .whitespaces))
            _ = await company.addNewPart(name: newName.trimmingCharacters(in: .whitespaces),
                                         unitPrice: price, qty: n)
        }
        if company.writeError == nil { dismiss() }
    }
}
