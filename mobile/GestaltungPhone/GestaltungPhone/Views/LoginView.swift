import SwiftUI

/// Sign-in with the owner's own site account. The password goes straight to
/// Supabase and is never stored; only the refresh token is kept, in the Keychain.
struct LoginView: View {
    let store: Store
    @State private var email = ""
    @State private var password = ""
    @State private var failed: String?
    @FocusState private var focus: Field?

    private enum Field { case email, password }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                VStack(spacing: 6) {
                    Image(systemName: "chart.bar.doc.horizontal")
                        .font(.system(size: 40))
                        .foregroundStyle(Viz.series1)
                    Text("Gestaltung").font(.title2.weight(.semibold))
                    Text("Sign in with your site admin account.")
                        .font(.callout).foregroundStyle(Viz.inkSecondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, 40)

                VStack(spacing: 10) {
                    TextField("Email", text: $email)
                        .textContentType(.username)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focus, equals: .email)
                        .submitLabel(.next)
                        .onSubmit { focus = .password }
                    Divider().overlay(Viz.hairline)
                    SecureField("Password", text: $password)
                        .textContentType(.password)
                        .focused($focus, equals: .password)
                        .submitLabel(.go)
                        .onSubmit { attempt() }
                }
                .padding(14)
                .background(Viz.surface, in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Viz.hairline, lineWidth: 1))

                if let failed {
                    ErrorBanner(message: failed)
                }

                Button(action: attempt) {
                    HStack {
                        if store.loading { ProgressView().controlSize(.small) }
                        Text(store.loading ? "Signing in…" : "Sign in")
                            .font(.callout.weight(.semibold))
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
                }
                .buttonStyle(.borderedProminent)
                .disabled(store.loading || email.isEmpty || password.isEmpty)

                Text("Only an admin account of gestaltung360.com can read this dashboard. Nothing is stored on this phone except your login session.")
                    .font(.caption2)
                    .foregroundStyle(Viz.inkMuted)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 8)

                Spacer(minLength: 20)
            }
            .padding(18)
            // On an iPad the form would otherwise stretch the full width of a
            // 13" screen; keep it as a centred card.
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .background(Viz.plane)
        .scrollDismissesKeyboard(.interactively)
    }

    private func attempt() {
        focus = nil
        failed = nil
        Task {
            let ok = await store.signIn(email: email, password: password)
            if !ok {
                failed = store.errorMessage ?? "That did not work."
                password = ""
            }
        }
    }
}
