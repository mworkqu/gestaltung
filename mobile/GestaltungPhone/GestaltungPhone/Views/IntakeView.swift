import SwiftUI
import PhotosUI

/// The photo inbox on the phone and the iPad.
///
/// This is the screen the camera belongs on: the product is in your hand, you
/// photograph it, and that is the end of your job for now. The picture goes to
/// a private bucket and changes nothing — no part, no product, nothing in the
/// shop. Later Claude describes each one, and this screen shows the drafts
/// with a count box and an Add button.
struct IntakeScreen: View {
    let store: Store

    @State private var camera = false
    @State private var library: PhotosPickerItem?
    @State private var counts: [String: String] = [:]
    @State private var banner: String?
    @State private var bannerBad = false

    private var view: IntakeView? { store.intake }

    var body: some View {
        List {
            if let banner {
                Section {
                    Text(banner)
                        .font(.system(size: 14))
                        .foregroundStyle(bannerBad ? Viz.critical : Viz.good)
                }
            }
            if let err = store.intakeError {
                Section { Text(err).font(.caption).foregroundStyle(Viz.critical) }
            }

            captureSection
            readySection
            waitingSection
            explainSection
        }
        .navigationTitle("Intake")
        .refreshable { await store.refreshIntake() }
        .task { if store.intake == nil { await store.refreshIntake() } }
        .fullScreenCover(isPresented: $camera) {
            CameraSheet { data in
                Task {
                    let ok = await store.addPhoto(data, contentType: "image/jpeg")
                    show(ok ? "Photo saved to the inbox. Nothing was added to the store."
                            : (store.intakeError ?? "The photo did not save."), bad: !ok)
                }
            }
            .ignoresSafeArea()
        }
        .onChange(of: library) { _, item in
            guard let item else { return }
            Task {
                defer { library = nil }
                guard let data = try? await item.loadTransferable(type: Data.self) else { return }
                let ok = await store.addPhoto(data, contentType: "image/jpeg")
                show(ok ? "Photo saved to the inbox." : (store.intakeError ?? "The photo did not save."), bad: !ok)
            }
        }
    }

    // MARK: - Taking pictures

    private var captureSection: some View {
        Section {
            Button { camera = true } label: {
                Label("Take a photo", systemImage: "camera.fill")
            }
            PhotosPicker(selection: $library, matching: .images) {
                Label("Choose from photos", systemImage: "photo.on.rectangle")
            }
            if store.intakeBusy {
                HStack { ProgressView().controlSize(.small); Text("Working…").font(.caption).foregroundStyle(Viz.inkSecondary) }
            }
        } header: {
            Text("New product")
        } footer: {
            Text("The picture goes to the inbox only. It is not a part, it is not on the shelf, and it is not in the shop until you add it below.")
        }
    }

    // MARK: - Drafts

    @ViewBuilder
    private var readySection: some View {
        let ready = view?.ready ?? []
        Section {
            if ready.isEmpty {
                Text("Nothing described yet.").font(.caption).foregroundStyle(Viz.inkMuted)
            } else {
                ForEach(ready) { file in
                    draftRow(file)
                }
            }
        } header: {
            Text("Ready to add (\(ready.count))")
        }
    }

    private func draftRow(_ file: IntakeDraftFile) -> some View {
        let d = file.draft
        let typed = counts[file.path] ?? d.suggestedQty.map(String.init) ?? ""
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 10) {
                thumbnail(d.photo, size: 56)
                VStack(alignment: .leading, spacing: 3) {
                    BiText(text: d.title, font: .system(size: 15, weight: .semibold))
                    Text(d.subtitle).font(.caption).foregroundStyle(Viz.inkSecondary)
                    HStack(spacing: 6) {
                        Pill(text: d.confidenceText, color: confidenceColor(d.confidence))
                        if !d.isNew { Pill(text: "Top-up", color: Viz.inkSecondary) }
                        if let p = d.newPart?.unitPrice, p > 0 {
                            Pill(text: Fmt.qar(p), color: Viz.inkSecondary)
                        }
                    }
                }
            }

            if let qs = d.questions, !qs.isEmpty {
                ForEach(qs, id: \.self) { q in
                    Label(q, systemImage: "questionmark.circle")
                        .font(.caption)
                        .foregroundStyle(Viz.warning)
                }
            }
            if let notes = d.notes {
                Text(notes).font(.caption2).foregroundStyle(Viz.inkMuted)
            }

            HStack(spacing: 10) {
                Text("How many").font(.caption).foregroundStyle(Viz.inkSecondary)
                TextField("0", text: Binding(
                    get: { counts[file.path] ?? d.suggestedQty.map(String.init) ?? "" },
                    set: { counts[file.path] = $0.filter(\.isNumber) }
                ))
                .keyboardType(.numberPad)
                .frame(width: 70)
                .multilineTextAlignment(.trailing)
                .textFieldStyle(.roundedBorder)

                Spacer()

                Button(d.isNew ? "Create & add" : "Add") {
                    Task { await apply(file, qty: Int(typed) ?? 0) }
                }
                .buttonStyle(.borderedProminent)
                .disabled(Int(typed) == nil || store.intakeBusy)
            }

            Button("Discard", role: .destructive) {
                Task { await store.discardDraft(file.path) }
            }
            .font(.caption)
        }
        .padding(.vertical, 4)
    }

    // MARK: - Photos

    /// By person: each sender's pile together, most recent sender first. One
    /// row of thumbnails per person reads far better on a phone than one long
    /// strip of everybody's.
    @ViewBuilder
    private var waitingSection: some View {
        let groups = view?.groups ?? []
        if groups.isEmpty {
            Section {
                Text("The inbox is empty.").font(.caption).foregroundStyle(Viz.inkMuted)
            } header: {
                Text("Photos waiting")
            }
        } else {
            ForEach(groups) { group in
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 10) {
                            ForEach(group.photos) { p in
                                VStack(spacing: 4) {
                                    thumbnail(p.path, size: 96)
                                    Text(p.drafted ? "Described" : "Waiting")
                                        .font(.caption2)
                                        .foregroundStyle(p.drafted ? Viz.good : Viz.inkMuted)
                                }
                            }
                        }
                        .padding(.vertical, 4)
                    }
                } header: {
                    HStack(spacing: 6) {
                        Image(systemName: group.by == nil ? "questionmark.circle" : "person.crop.circle")
                        Text(group.label)
                        if group.waiting > 0 {
                            Text("· \(group.waiting) for Claude").foregroundStyle(Viz.warning)
                        }
                    }
                }
            }
        }
    }

    private func thumbnail(_ path: String, size: CGFloat) -> some View {
        Group {
            if let url = view?.url(for: path) {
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
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    private var explainSection: some View {
        Section {
            Label("Photograph it here. Nothing else happens.", systemImage: "1.circle")
            Label("Ask Claude to go through the part inbox. It identifies each one and writes a draft.", systemImage: "2.circle")
            Label("Come back, check the draft, type how many you have, press Add.", systemImage: "3.circle")
        } header: {
            Text("How this works")
        }
        .font(.caption)
        .foregroundStyle(Viz.inkSecondary)
    }

    // MARK: - Doing

    private func apply(_ file: IntakeDraftFile, qty: Int) async {
        switch await store.applyDraft(file.path, qty: qty) {
        case .done(let out):
            counts[file.path] = nil
            show(out.plain, bad: false)
        case .failed(let message):
            show(message, bad: true)
        }
    }

    private func show(_ text: String, bad: Bool) {
        banner = text
        bannerBad = bad
    }

    private func confidenceColor(_ c: String) -> Color {
        switch c {
        case "high": return Viz.good
        case "medium": return Viz.warning
        default: return Viz.critical
        }
    }
}

/// The system camera, as a sheet that hands back one JPEG.
///
/// UIImagePickerController rather than a bespoke AVFoundation screen: this is
/// a utility shot of a box on a desk, not a photography app, and the system
/// camera already handles the flash, focus, orientation and permission prompt.
private struct CameraSheet: UIViewControllerRepresentable {
    let onPhoto: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photoLibrary
        c.delegate = context.coordinator
        return c
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let parent: CameraSheet
        init(_ parent: CameraSheet) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            // Downscaled before it leaves the phone: a 12-megapixel original is
            // several megabytes and tells Claude nothing a 2000-pixel edge does not.
            if let image = info[.originalImage] as? UIImage,
               let data = shrink(image).jpegData(compressionQuality: 0.8) {
                parent.onPhoto(data)
            }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }

        private func shrink(_ image: UIImage, longEdge: CGFloat = 2000) -> UIImage {
            let w = image.size.width, h = image.size.height
            let longest = max(w, h)
            guard longest > longEdge else { return image }
            let scale = longEdge / longest
            let size = CGSize(width: w * scale, height: h * scale)
            return UIGraphicsImageRenderer(size: size).image { _ in
                image.draw(in: CGRect(origin: .zero, size: size))
            }
        }
    }
}
