# Gestaltung Dashboard — iPhone app

A read-only dashboard for gestaltung360.com: the ideas people submitted, what
they wrote, what they answered, what came out of it, and whether it is going
well. Same data and the same "is it good?" rule as the Mac app.

- **Bundle id:** `com.gestaltung.dashboard.phone`
- **Team:** X64Z9733VB
- **Minimum iOS:** 17.0 · iPhone and iPad
- **Built with:** SwiftUI + Swift Charts, no third-party packages

## How it gets data — and why there is no key in it

The Mac app runs on the Mac that serves the site, so it can read the
service-role key out of `.env.local`. **A phone app cannot do that safely**:
anything shipped inside an app can be extracted by anyone who installs it, and
the service-role key grants full read *and write* to the entire database.

So this app holds no secret at all:

1. You sign in with your own site admin account. The app sends your email and
   password straight to Supabase using the **public anon key** — the same key
   the website already hands to every browser.
2. Supabase returns an access token. The refresh token is kept in the iOS
   Keychain; the password is never stored.
3. Every request goes to `GET https://gestaltung360.com/api/mobile/summary`
   with that token. The website verifies it, checks `profiles.role` is
   `super_admin`, and only then reads the data with its own service key.

A non-admin account signs in to Supabase fine but gets 403 from the site.
The app only ever issues GETs; it cannot change anything.

## Running it

```bash
open GestaltungPhone.xcodeproj
```

Or from the command line, into the simulator:

```bash
xcodebuild -project GestaltungPhone.xcodeproj -scheme GestaltungPhone -sdk iphonesimulator -configuration Debug -derivedDataPath build/DerivedData build
```

## Putting it on your phone with TestFlight

The app is built and compiles for a real device. Three things are left, and
all three need your Apple ID — nobody else can do them for you.

**1. Sign in to Xcode** (one time)

Xcode → Settings → Accounts → **+** → Apple ID, and sign in with the Apple ID
that has the Developer Program membership. Without this, archiving fails with
"No Accounts: Add a new account in Accounts settings."

**2. Create the app record in App Store Connect** (one time)

At <https://appstoreconnect.apple.com> → Apps → **+** → New App:

| Field | Value |
|---|---|
| Platform | iOS |
| Name | Gestaltung Dashboard |
| Primary language | English (U.K.) |
| Bundle ID | `com.gestaltung.dashboard.phone` |
| SKU | `gestaltung-dashboard-phone` |

If the bundle ID is not in the list, Xcode registers it for you the first time
you archive with your account added — do step 3 first, then come back.

**3. Archive and upload**

In Xcode: choose **Any iOS Device** as the destination, then
**Product → Archive**. When the Organizer opens: **Distribute App → TestFlight
(Internal Only)** → Upload. Xcode creates the distribution certificate and
profile itself.

Or from the command line, once your account is added:

```bash
xcodebuild -project GestaltungPhone.xcodeproj -scheme GestaltungPhone -configuration Release -destination 'generic/platform=iOS' -archivePath build/GestaltungPhone.xcarchive archive -allowProvisioningUpdates
```

Then install TestFlight from the App Store on your iPhone, sign in with the
same Apple ID, and the build appears under Internal Testing a few minutes after
processing. Internal testers (you, and up to 99 people on your team) need no
Apple review.

### Why TestFlight and not the public App Store

An admin dashboard for one company is the case Apple's review guideline on
apps with a limited or internal audience is written about; submitting it
publicly usually ends in rejection with a note to use TestFlight, Custom Apps,
or Unlisted distribution. TestFlight also updates in minutes instead of days.

If you later want it listed anyway, the same archive uploads to the App Store —
it would just need review, screenshots, a privacy policy URL and a support URL.

## The one thing that must ship first

The app calls `/api/mobile/summary`, which lives on branch
`mobile-dashboard-api` in `~/gestaltung` and is **not deployed yet**. Until it
is merged to `origin/main` and `update-live.command` has run, the app will sign
in and then show "The site answered with an error (HTTP 404)".
