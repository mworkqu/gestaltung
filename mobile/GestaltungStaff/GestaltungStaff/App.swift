import CoreImage
import CoreLocation
import SwiftUI
import Vision

// The whole app: sign in, then New item (photograph what has just arrived and
// send it to the Mac) and three lists — Meetings, Jobs, Shelf.
//
// It is built to be as small as an iPhone app can be: system controls and
// system symbols only, no images, no packages, nothing stored on the phone
// except the sign-in tokens.

@main
struct StaffApp: App {
    @State private var model = Model()

    init() {
        // Nothing is ever read back from the URL cache, so give it no room.
        URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0)
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if model.signedIn { Home(model: model) } else { SignIn(model: model) }
            }
            .tint(Color(red: 0.12, green: 0.31, blue: 0.85))
            .task { await model.start() }
        }
    }
}

// MARK: - State

@MainActor @Observable
final class Model {
    var signedIn = false
    var feed = Feed(meetings: [], jobs: [], stock: [])
    var arrivals: [Arrival] = []
    var loaded = false
    var problem: String?

    private let session = Session()

    func start() async {
        if demo { enterDemo(); return }
        signedIn = await session.signedIn
        if signedIn { await load() }
    }

    func signIn(email: String, password: String) async {
        await attempt { try await self.session.signIn(email: email, password: password) }
        signedIn = await session.signedIn
        if signedIn { await load() }
    }

    /// The demo: made-up rows, and nothing is sent anywhere. It is what
    /// Apple's reviewer sees, so no company data leaves the site for a review.
    func enterDemo() {
        demo = true
        feed = .sample
        arrivals = []
        loaded = true
        signedIn = true
    }

    func signOut() async {
        if demo { demo = false; demoPhotos = [:] } else { await session.signOut() }
        signedIn = false
        loaded = false
        arrivals = []
        feed = Feed(meetings: [], jobs: [], stock: [])
    }

    func load() async {
        if demo { return }
        await attempt { self.feed = try await self.session.get("staff", as: Feed.self) }
        loaded = true
        await attempt { self.arrivals = try await self.session.arrivals() }
    }

    /// Returns true when the Mac has the photo.
    func send(jpeg: Data, name: String, condition: String, qty: Int, comment: String, place: CLLocation?) async -> Bool {
        let sent = await attempt {
            if self.demo {
                let id = UUID().uuidString
                self.demoPhotos[id] = jpeg
                self.arrivals.insert(Arrival(photo: id, name: name.isEmpty ? nil : name, condition: condition,
                                             qty: qty, comment: comment.isEmpty ? nil : comment, by: "you@example.com", at: Date(),
                                             place: place.map { Arrival.Spot(lat: $0.coordinate.latitude, lon: $0.coordinate.longitude) }), at: 0)
                return
            }
            try await self.session.sendArrival(jpeg: jpeg, name: name, condition: condition, qty: qty, comment: comment, place: place)
        }
        if demo { return sent }
        if sent { await attempt { self.arrivals = try await self.session.arrivals() } }
        return sent
    }

    /// One arrival's photo, fetched from the Mac; nil when it is no longer
    /// there. The demo has no Mac behind it and keeps its own in memory.
    func photo(of arrival: Arrival) async -> Data? {
        if demo { return demoPhotos[arrival.photo] }
        return try? await session.arrivalPhoto(arrival.photo)
    }

    func start(job: Job) async {
        await attempt {
            if !self.demo { try await self.session.startJob(job.id) }
            if let i = self.feed.jobs.firstIndex(where: { $0.id == job.id }) { self.feed.jobs[i].status = "in_progress" }
        }
    }

    /// Returns true when the count was saved.
    func setShelf(_ part: Part, qty: Int) async -> Bool {
        await attempt {
            if !self.demo { try await self.session.setShelf(part.id, qty: qty) }
            self.feed.stock.removeAll { $0.id == part.id }
            if qty > 0 {
                self.feed.stock.append(Part(id: part.id, name: part.name, sku: part.sku, qty: qty))
                self.feed.stock.sort { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
            }
        }
    }

    func search(_ text: String) async -> [Part] {
        if demo { return Feed.sample.stock.filter { $0.name.localizedCaseInsensitiveContains(text) } }
        var hits: [Part] = []
        await attempt { hits = try await self.session.search(text) }
        return hits
    }

    @discardableResult
    private func attempt(_ work: @escaping () async throws -> Void) async -> Bool {
        do {
            try await work()
            return true
        } catch {
            if (error as? Failure)?.signedOut == true { signedIn = false }
            problem = error.localizedDescription
            return false
        }
    }

    /// True while the app shows made-up rows and sends nothing. Started by
    /// "Try the demo" on the sign-in screen, or by `-demo YES` on the command
    /// line.
    private var demo = UserDefaults.standard.bool(forKey: "demo")
    private var demoPhotos: [String: Data] = [:]
}

// MARK: - Sign in

struct SignIn: View {
    let model: Model
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            Form {
                Section {
                    TextField("Email", text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("Password", text: $password)
                        .textContentType(.password)
                } footer: {
                    Text("Use your Gestaltung admin account.")
                }
                Button {
                    busy = true
                    Task {
                        await model.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password)
                        password = ""
                        busy = false
                    }
                } label: {
                    if busy { ProgressView() } else { Text("Sign in") }
                }
                .disabled(busy || email.isEmpty || password.isEmpty)
                Section {
                    Button("Try the demo") { model.enterDemo() }
                } footer: {
                    Text("Made-up examples. Nothing is sent.")
                }
            }
            .navigationTitle("Gestaltung Staff")
            .alert("Could not sign in", isPresented: .constant(model.problem != nil)) {
                Button("OK") { model.problem = nil }
            } message: {
                Text(model.problem ?? "")
            }
        }
    }
}

// MARK: - Home

struct Home: View {
    let model: Model
    @Environment(\.scenePhase) private var phase

    var body: some View {
        @Bindable var model = model
        TabView {
            NewItem(model: model)
                .tabItem { Label("New item", systemImage: "camera") }
            Meetings(model: model)
                .tabItem { Label("Meetings", systemImage: "calendar") }
                .badge(model.feed.meetings.filter(\.today).count)
            Jobs(model: model)
                .tabItem { Label("Jobs", systemImage: "wrench.and.screwdriver") }
                .badge(model.feed.jobs.count)
            Shelf(model: model)
                .tabItem { Label("Shelf", systemImage: "shippingbox") }
        }
        .alert("Something went wrong", isPresented: .constant(model.problem != nil)) {
            Button("OK") { model.problem = nil }
        } message: {
            Text(model.problem ?? "")
        }
        // Coming back to the app after a while shows what is true now.
        .onChange(of: phase) { _, now in
            if now == .active, model.loaded { Task { await model.load() } }
        }
    }
}

/// The frame every tab shares: a title, pull to refresh, sign out, and one
/// plain sentence when the list is empty.
struct Screen<Content: View>: View {
    let model: Model
    let title: String
    let empty: String?
    @ViewBuilder var content: Content

    var body: some View {
        List {
            if !model.loaded {
                ProgressView().frame(maxWidth: .infinity)
            } else if let empty {
                Text(empty).foregroundStyle(.secondary)
            } else {
                content
            }
        }
        .navigationTitle(title)
        .refreshable { await model.load() }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Menu {
                    Button("Sign out", role: .destructive) { Task { await model.signOut() } }
                } label: {
                    Image(systemName: "person.crop.circle")
                }
                .accessibilityLabel("Account")
            }
        }
    }
}

// MARK: - New item

private let conditions = [("new", "New"), ("good", "Good"), ("used", "Used"), ("damaged", "Damaged")]

/// Photograph an item that has just arrived, say what state it is in and how
/// many there are, and send it to the Mac. The photo is held in memory until it
/// is sent and is never written to this phone or its photo library.
struct NewItem: View {
    let model: Model
    @State private var photo: Data?
    /// The photo as taken, kept only while the one shown has had its
    /// background removed, so the employee can go back to it.
    @State private var original: Data?
    /// Counts photos, so a slow background removal cannot replace a newer one.
    @State private var shot = 0
    @State private var name = ""
    @State private var condition = ""
    @State private var qty = 1
    @State private var comment = ""
    @State private var camera = false
    @State private var sending = false
    @State private var sentNote = false
    @State private var place = Place()
    /// The employee's choice, remembered: send where the photo was taken.
    @AppStorage("sharePlace") private var sharePlace = true

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if let photo, let image = UIImage(data: photo) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: .infinity, maxHeight: 220)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .accessibilityLabel("The photo you took")
                        Button("Take it again") { takePhoto() }
                    } else {
                        Button { takePhoto() } label: {
                            Label("Take a photo", systemImage: "camera.fill")
                                .font(.headline)
                                .frame(maxWidth: .infinity, minHeight: 90)
                        }
                    }
                } footer: {
                    if sentNote { Label("Sent to the Mac.", systemImage: "checkmark.circle.fill").foregroundStyle(.green) }
                }

                if photo != nil {
                    Section {
                        Toggle("Share where this was taken", isOn: $sharePlace)
                            .onChange(of: sharePlace) { _, on in if on { place.find() } }
                    } footer: {
                        if sharePlace { Text(place.status) }
                    }
                }

                if original != nil {
                    Section {
                        Button("Keep the background") {
                            photo = original
                            original = nil
                        }
                    } footer: {
                        Text("The background was removed on this phone. If part of the item is missing, keep the background or take it again.")
                    }
                }

                if photo != nil {
                    Section("Condition") {
                        Picker("Condition", selection: $condition) {
                            ForEach(conditions, id: \.0) { Text($0.1).tag($0.0) }
                        }
                        .pickerStyle(.segmented)
                    }
                    Section {
                        Stepper(value: $qty, in: 1...100_000) {
                            HStack {
                                Text("Count")
                                TextField("Count", value: $qty, format: .number)
                                    .keyboardType(.numberPad)
                                    .multilineTextAlignment(.trailing)
                                    .font(.headline.monospacedDigit())
                            }
                        }
                        TextField("What is it? (optional)", text: $name)
                        TextField("Comment (optional)", text: $comment, axis: .vertical)
                            .lineLimit(2...4)
                    }
                    Section {
                        Button {
                            send()
                        } label: {
                            Text(sending ? "Sending…" : "Send to the Mac")
                                .font(.headline)
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .listRowInsets(EdgeInsets())
                        .disabled(sending || condition.isEmpty)
                    } footer: {
                        if condition.isEmpty { Text("Choose the condition to send.") }
                    }
                }

                if !model.arrivals.isEmpty {
                    Section {
                        ForEach(model.arrivals) { item in
                            NavigationLink {
                                ArrivalPhoto(model: model, item: item)
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(item.name ?? "Item")
                                        Text("\(conditions.first { $0.0 == item.condition }?.1 ?? item.condition) · \(day(item.at)), \(clock(item.at))")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                        if let who = item.sender {
                                            Text("From \(who)").font(.caption).foregroundStyle(.secondary)
                                        }
                                        if let note = item.comment { Text(note).font(.caption) }
                                        if item.place != nil {
                                            Label("Place shared", systemImage: "mappin.and.ellipse").font(.caption).foregroundStyle(.secondary)
                                        }
                                        if let guess = item.ai?.line {
                                            Text(guess).font(.caption).foregroundStyle(.tint)
                                        }
                                    }
                                    Spacer()
                                    Text("\(item.qty)").font(.headline).monospacedDigit()
                                }
                            }
                        }
                    } header: {
                        Text("Already on the Mac")
                    } footer: {
                        Text("From everyone. Tap one to see its photo.")
                    }
                }
            }
            .navigationTitle("New item")
            .refreshable { await model.load() }
            .scrollDismissesKeyboard(.interactively)
            .fullScreenCover(isPresented: $camera) {
                Camera { image in
                    camera = false
                    if let image { took(image) }
                }
                .ignoresSafeArea()
            }
        }
    }

    private func takePhoto() {
        sentNote = false
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
            camera = true
            return
        }
        #if DEBUG
        // The simulator has no camera: a drawn stand-in, so the rest of the
        // screen can still be checked. Not in the build that ships.
        let size = CGSize(width: 1200, height: 900)
        took(UIGraphicsImageRenderer(size: size).image { ctx in
            UIColor.systemGray4.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            UIColor.systemGray.setFill()
            ctx.fill(CGRect(x: 350, y: 250, width: 500, height: 400))
        })
        #else
        model.problem = "This iPhone has no camera."
        #endif
    }

    /// Show the photo at once, then swap in the same photo with its
    /// background removed, if this phone can find the item in it.
    private func took(_ image: UIImage) {
        shot += 1
        let mine = shot
        original = nil
        photo = shrink(image)
        if sharePlace { place.find() }
        Task {
            guard let cut = await liftSubject(image), let jpeg = shrink(cut) else { return }
            // Taken again, sent or thrown away meanwhile: leave it alone.
            guard mine == shot, photo != nil else { return }
            original = photo
            photo = jpeg
        }
    }

    private func send() {
        guard let jpeg = photo else { return }
        sending = true
        Task {
            if await model.send(jpeg: jpeg, name: name.trimmingCharacters(in: .whitespaces), condition: condition,
                                qty: min(max(qty, 1), 100_000), comment: comment.trimmingCharacters(in: .whitespacesAndNewlines),
                                place: sharePlace ? place.latest : nil) {
                // The Mac has it: let go of the only copy and start clean.
                photo = nil
                original = nil
                shot += 1
                name = ""
                condition = ""
                qty = 1
                comment = ""
                sentNote = true
            }
            sending = false
        }
    }
}

/// At most 1600 px on the long edge, as a JPEG. Redrawing also drops whatever
/// the camera attached to the picture (location included).
private func shrink(_ image: UIImage) -> Data? {
    let k = min(1, 1600 / max(image.size.width, image.size.height, 1))
    let size = CGSize(width: (image.size.width * k).rounded(), height: (image.size.height * k).rounded())
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.7) { _ in
        image.draw(in: CGRect(origin: .zero, size: size))
    }
}

/// Where the phone is, asked for once each time a photo is taken and never in
/// the background. iOS asks the employee the first time; "no" is respected and
/// the item is simply sent without a place.
@MainActor @Observable
final class Place: NSObject, CLLocationManagerDelegate {
    private(set) var latest: CLLocation?
    private(set) var status = "Finding where you are…"
    private let manager = CLLocationManager()
    /// True only between asking iOS for permission and its answer.
    private var asked = false

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    }

    func find() {
        latest = nil
        switch manager.authorizationStatus {
        case .notDetermined:
            status = "Finding where you are…"
            asked = true
            manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways:
            status = "Finding where you are…"
            manager.requestLocation()
        default:
            status = "Location is off for this app, so no place will be sent. You can turn it on in Settings."
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in
            // Only continue a request that was waiting for the answer: this is
            // also called when the app starts, and nothing is looked up then.
            guard self.asked, self.manager.authorizationStatus != .notDetermined else { return }
            self.asked = false
            self.find()
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let found = locations.last else { return }
        Task { @MainActor in
            self.latest = found
            self.status = "The place will be sent with the photo (within about \(Int(max(found.horizontalAccuracy, 1).rounded())) m)."
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in
            if self.latest == nil { self.status = "Could not find where you are, so no place will be sent." }
        }
    }
}

/// The item in a photo on a plain white background, cut out by the phone
/// itself (the same thing as lifting a subject in Photos). Nothing is sent
/// anywhere to do it, and it adds nothing to the app's size. Nil when the phone
/// finds no clear item, or cannot do this at all (the simulator).
private func liftSubject(_ image: UIImage) async -> UIImage? {
    await Task.detached(priority: .userInitiated) { () -> UIImage? in
        // Upright and no larger than what is sent, so the cut-out is quick.
        guard let data = shrink(image), let cg = UIImage(data: data)?.cgImage else { return nil }
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(cgImage: cg)
        do {
            try handler.perform([request])
            guard let found = request.results?.first, !found.allInstances.isEmpty else { return nil }
            let buffer = try found.generateMaskedImage(ofInstances: found.allInstances, from: handler, croppedToInstancesExtent: false)
            let item = CIImage(cvPixelBuffer: buffer)
            let onWhite = item.composited(over: CIImage(color: .white).cropped(to: item.extent))
            guard let out = CIContext().createCGImage(onWhite, from: item.extent) else { return nil }
            return UIImage(cgImage: out)
        } catch {
            return nil
        }
    }.value
}

/// The system camera. A photo taken this way is handed to the app and is not
/// saved to the photo library.
private struct Camera: UIViewControllerRepresentable {
    let done: (UIImage?) -> Void

    func makeCoordinator() -> Delegate { Delegate(done: done) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    final class Delegate: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let done: (UIImage?) -> Void
        init(done: @escaping (UIImage?) -> Void) { self.done = done }

        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            done(info[.originalImage] as? UIImage)
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { done(nil) }
    }
}

// MARK: - Meetings

private let qatar = TimeZone(identifier: "Asia/Qatar") ?? .current

private func clock(_ date: Date) -> String {
    var style = Date.FormatStyle.dateTime.hour().minute()
    style.timeZone = qatar
    return date.formatted(style)
}

private func day(_ date: Date) -> String {
    var style = Date.FormatStyle.dateTime.weekday(.wide).day().month(.wide)
    style.timeZone = qatar
    return date.formatted(style)
}

/// One arrival, opened: its photo, fetched from the Mac into memory and
/// dropped when the screen closes.
struct ArrivalPhoto: View {
    let model: Model
    let item: Arrival
    @State private var image: UIImage?
    @State private var missing = false

    var body: some View {
        ScrollView {
            if let image {
                Image(uiImage: image).resizable().scaledToFit()
                if let map = item.place?.map {
                    Link(destination: map) { Label("Where it was taken", systemImage: "mappin.and.ellipse") }
                        .padding()
                }
            } else if missing {
                Text("The photo is not on the Mac any more, or could not be fetched.")
                    .foregroundStyle(.secondary)
                    .padding()
            } else {
                ProgressView().padding(40)
            }
        }
        .navigationTitle(item.name ?? "Item")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if let data = await model.photo(of: item), let picture = UIImage(data: data) {
                image = picture
            } else {
                missing = true
            }
        }
    }
}

struct Meetings: View {
    let model: Model

    var body: some View {
        let today = model.feed.meetings.filter(\.today)
        let later = model.feed.meetings.filter { !$0.today }
        NavigationStack {
            Screen(model: model, title: "Meetings", empty: model.feed.meetings.isEmpty ? "No meetings in the next 7 days." : nil) {
                Section("Today") {
                    if today.isEmpty { Text("Nothing today.").foregroundStyle(.secondary) }
                    ForEach(today) { MeetingRow(meeting: $0, showDay: false) }
                }
                if !later.isEmpty {
                    Section("Next days") {
                        ForEach(later) { MeetingRow(meeting: $0, showDay: true) }
                    }
                }
            }
        }
    }
}

struct MeetingRow: View {
    let meeting: Meeting
    let showDay: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(clock(meeting.startsAt)).font(.headline).monospacedDigit()
                Text(meeting.name).font(.headline)
                Spacer()
                Label(meeting.mode == "studio" ? "Studio" : "Online",
                      systemImage: meeting.mode == "studio" ? "building.2" : "video")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if showDay { Text(day(meeting.startsAt)).font(.subheadline).foregroundStyle(.secondary) }
            if let topic = meeting.topic { Text(topic).font(.subheadline) }
            HStack(spacing: 20) {
                if let url = URL(string: "tel:\(meeting.phone.filter { $0 == "+" || $0.isNumber })"), !meeting.phone.isEmpty {
                    Link(destination: url) { Label(meeting.phone, systemImage: "phone") }
                }
                if let link = meeting.meetLink, let url = URL(string: link) {
                    Link(destination: url) { Label("Join", systemImage: "video") }
                }
            }
            .font(.subheadline)
            .buttonStyle(.borderless)
        }
        .padding(.vertical, 2)
    }
}

// MARK: - Jobs

private let kinds = [
    "step_model": "3D model file",
    "pcb_gerber": "Circuit board files",
    "assembly": "Assembly",
    "cad_engineer": "Engineer design",
]

struct Jobs: View {
    let model: Model
    @State private var starting: String?

    var body: some View {
        NavigationStack {
            Screen(model: model, title: "Jobs", empty: model.feed.jobs.isEmpty ? "No open jobs." : nil) {
                ForEach(model.feed.jobs) { job in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(job.project ?? "Project").font(.headline)
                        Text(kinds[job.kind] ?? job.kind).font(.subheadline).foregroundStyle(.secondary)
                        if let note = job.note { Text(note).font(.subheadline) }
                        HStack {
                            if job.late {
                                Label("Late", systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
                            } else if let due = job.etaAt {
                                Label("Due \(day(due)), \(clock(due))", systemImage: "clock").foregroundStyle(.secondary)
                            }
                            Spacer()
                            if job.status == "queued" {
                                Button(starting == job.id ? "Starting…" : "Start") {
                                    starting = job.id
                                    Task {
                                        await model.start(job: job)
                                        starting = nil
                                    }
                                }
                                .buttonStyle(.borderedProminent)
                                .disabled(starting != nil)
                            } else {
                                Label("In progress", systemImage: "hammer").foregroundStyle(.tint)
                            }
                        }
                        .font(.subheadline)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }
}

// MARK: - Shelf

struct Shelf: View {
    let model: Model
    @State private var filter = ""
    @State private var counting: Part?
    @State private var adding = false

    var body: some View {
        let rows = filter.isEmpty ? model.feed.stock : model.feed.stock.filter {
            $0.name.localizedCaseInsensitiveContains(filter) || ($0.sku ?? "").localizedCaseInsensitiveContains(filter)
        }
        NavigationStack {
            Screen(model: model, title: "Shelf", empty: model.feed.stock.isEmpty ? "Nothing is counted on the shelf yet. Tap + to add a part." : nil) {
                ForEach(rows) { part in
                    Button { counting = part } label: { PartRow(part: part) }
                        .tint(.primary)
                }
            }
            .searchable(text: $filter, prompt: "Find on the shelf")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { adding = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel("Add a part")
                }
            }
            .sheet(item: $counting) { Count(model: model, part: $0) }
            .sheet(isPresented: $adding) { AddPart(model: model) }
        }
    }
}

struct PartRow: View {
    let part: Part

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(part.name)
                if let sku = part.sku { Text(sku).font(.caption).foregroundStyle(.secondary) }
            }
            Spacer()
            Text("\(part.qty)").font(.headline).monospacedDigit()
        }
    }
}

/// Set how many of one product are on the shelf.
struct Count: View {
    let model: Model
    let part: Part
    @State private var qty = 0
    @State private var saving = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Stepper(value: $qty, in: 0...100_000) {
                        TextField("Units", value: $qty, format: .number)
                            .keyboardType(.numberPad)
                            .font(.title.monospacedDigit())
                    }
                } header: {
                    Text(part.name)
                } footer: {
                    Text("Units on the shelf now. The shop shows this number.")
                }
            }
            .navigationTitle("Count")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Save") {
                        saving = true
                        Task {
                            if await model.setShelf(part, qty: min(max(qty, 0), 100_000)) { dismiss() }
                            saving = false
                        }
                    }
                    .disabled(saving)
                }
            }
            .onAppear { qty = part.qty }
        }
        .presentationDetents([.medium])
    }
}

/// Find a product in the catalogue and put it on the shelf.
struct AddPart: View {
    let model: Model
    @State private var text = ""
    @State private var hits: [Part] = []
    @State private var searched = false
    @State private var counting: Part?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if hits.isEmpty {
                    Text(searched ? "No product with that name." : "Type at least 2 letters of the product name.")
                        .foregroundStyle(.secondary)
                }
                ForEach(hits) { part in
                    Button { counting = part } label: { PartRow(part: part) }
                        .tint(.primary)
                }
            }
            .navigationTitle("Add a part")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: "Product name")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
            }
            // One request after the typing pauses, not one per letter.
            .task(id: text) {
                let wanted = text.trimmingCharacters(in: .whitespaces)
                guard wanted.count >= 2 else { hits = []; searched = false; return }
                try? await Task.sleep(for: .milliseconds(400))
                if Task.isCancelled { return }
                hits = await model.search(wanted)
                searched = true
            }
            .sheet(item: $counting, onDismiss: { dismiss() }) { Count(model: model, part: $0) }
        }
    }
}

// MARK: - Made-up rows for the demo

extension Feed {
    static var sample: Feed {
        let now = Date()
        return Feed(
            meetings: [
                Meeting(id: "1", startsAt: now.addingTimeInterval(3600), today: true, mode: "studio", name: "Example Client A",
                        phone: "+974 5550 0101", topic: "Sample: plant watering device", meetLink: nil),
                Meeting(id: "2", startsAt: now.addingTimeInterval(86_400 * 2), today: false, mode: "online", name: "Example Client B",
                        phone: "+974 5550 0102", topic: nil, meetLink: "https://meet.example.com/sample"),
            ],
            jobs: [
                Job(id: "1", kind: "step_model", status: "queued", project: "Sample: desk lamp", note: "Needs a USB-C opening.",
                    etaAt: now.addingTimeInterval(86_400), late: false),
                Job(id: "2", kind: "assembly", status: "in_progress", project: "Sample: door sensor", note: nil,
                    etaAt: now.addingTimeInterval(-3600), late: true),
            ],
            stock: [
                Part(id: "1", name: "Sample board", sku: "SAMPLE-001", qty: 12),
                Part(id: "2", name: "Sample screw M3 × 10", sku: "SAMPLE-002", qty: 240),
                Part(id: "3", name: "Sample filament 1 kg", sku: nil, qty: 3),
            ]
        )
    }
}
