import SwiftUI

/// Who is using the site: the people behind the ideas, their enquiries and
/// their store orders.
struct PeopleView: View {
    let store: Store
    @State private var search = ""

    private struct Person: Identifiable {
        let profile: ProfileRow
        let ideas: [IdeaBundle]
        var id: String { profile.id }
        var lastSeen: Date? { ideas.compactMap(\.project.updated).max() ?? profile.at }
    }

    private var people: [Person] {
        let byUser = Dictionary(grouping: store.bundles.filter { $0.project.user_id != nil },
                                by: { $0.project.user_id! })
        let rows = store.profiles.map { Person(profile: $0, ideas: byUser[$0.id] ?? []) }
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        let filtered = q.isEmpty ? rows : rows.filter {
            $0.profile.display.lowercased().contains(q)
            || ($0.profile.email ?? "").lowercased().contains(q)
            || ($0.profile.role ?? "").lowercased().contains(q)
        }
        return filtered.sorted { ($0.lastSeen ?? .distantPast) > ($1.lastSeen ?? .distantPast) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 12) {
                    StatTile(label: "People", value: "\(store.profiles.count)",
                             hint: "profiles in the database", icon: "person.2")
                    StatTile(label: "With at least one idea",
                             value: "\(people.filter { !$0.ideas.isEmpty }.count)",
                             hint: "the rest signed up only", icon: "lightbulb")
                    StatTile(label: "Enquiries",
                             value: "\(store.inquiries.filter { store.includeTestData || $0.is_test != true }.count)",
                             hint: "\(store.inquiries.filter { $0.final_quote_qar != nil }.count) quoted", icon: "envelope")
                    StatTile(label: "Store orders",
                             value: "\(store.orders.filter { store.includeTestData || $0.is_test != true }.count)",
                             hint: Fmt.qar(store.orders.compactMap(\.total_qar).reduce(0,+)), icon: "shippingbox")
                }

                Card("People", subtitle: "Newest activity first.") {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 6) {
                            Image(systemName: "magnifyingglass").font(.caption).foregroundStyle(Viz.inkMuted)
                            TextField("Search name, email or role", text: $search)
                                .textFieldStyle(.plain).font(.callout)
                        }
                        .padding(.horizontal, 8).padding(.vertical, 5)
                        .background(Viz.plane, in: RoundedRectangle(cornerRadius: 8))

                        ForEach(people.prefix(80)) { person in
                            HStack(alignment: .top, spacing: 10) {
                                Image(systemName: "person.circle")
                                    .foregroundStyle(Viz.inkMuted)
                                VStack(alignment: .leading, spacing: 2) {
                                    HStack(spacing: 6) {
                                        Text(person.profile.display).font(.callout.weight(.medium))
                                        if let r = person.profile.role, r != "client" {
                                            Pill(text: r, color: Viz.series1)
                                        }
                                        if let l = person.profile.locale { Pill(text: l) }
                                    }
                                    Text([person.profile.email, person.profile.phone]
                                            .compactMap { $0 }.joined(separator: " · "))
                                        .font(.caption).foregroundStyle(Viz.inkSecondary)
                                    if !person.ideas.isEmpty {
                                        HStack(spacing: 5) {
                                            ForEach(person.ideas.prefix(4)) { b in
                                                Pill(text: b.project.title.prefix(22) + (b.project.title.count > 22 ? "…" : ""),
                                                     icon: b.verdict.signal.symbol,
                                                     color: Viz.color(for: b.verdict.signal))
                                            }
                                            if person.ideas.count > 4 {
                                                Text("+\(person.ideas.count - 4)")
                                                    .font(.caption2).foregroundStyle(Viz.inkMuted)
                                            }
                                        }
                                    }
                                }
                                Spacer()
                                VStack(alignment: .trailing, spacing: 2) {
                                    Text("\(person.ideas.count) idea\(person.ideas.count == 1 ? "" : "s")")
                                        .font(.caption.monospacedDigit()).foregroundStyle(Viz.inkPrimary)
                                    Text(Fmt.relative(person.lastSeen))
                                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                                }
                            }
                            .padding(.vertical, 4)
                            Divider().overlay(Viz.hairline.opacity(0.6))
                        }
                        if people.isEmpty { EmptyHint(text: "Nobody matches.") }
                    }
                }

                Card("Enquiries", subtitle: "What people sent through the contact and quote forms.") {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(store.inquiries.filter { store.includeTestData || $0.is_test != true }.prefix(40)) { inq in
                            VStack(alignment: .leading, spacing: 3) {
                                HStack(spacing: 8) {
                                    Text(inq.name ?? "—").font(.callout.weight(.medium))
                                    Pill(text: inq.status ?? "new",
                                         color: inq.status == "quoted" ? Viz.good : Viz.warning)
                                    if let q = inq.final_quote_qar {
                                        Pill(text: Fmt.qar(q), icon: "tag", color: Viz.good)
                                    }
                                    Spacer()
                                    Text(Fmt.relative(inq.at)).font(.caption2).foregroundStyle(Viz.inkMuted)
                                }
                                Text([inq.email, inq.phone].compactMap { $0 }.joined(separator: " · "))
                                    .font(.caption2).foregroundStyle(Viz.inkSecondary)
                                if let m = inq.message, !m.isEmpty {
                                    BiText(text: m, font: .caption, color: Viz.inkSecondary)
                                }
                            }
                            .padding(.vertical, 3)
                            Divider().overlay(Viz.hairline.opacity(0.6))
                        }
                        if store.inquiries.isEmpty { EmptyHint(text: "No enquiries yet.") }
                    }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
    }
}
