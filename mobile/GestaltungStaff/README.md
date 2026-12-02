# Gestaltung Staff — the small iPhone app

For Gestaltung employees. iPhone only. Built to take as little room on a phone
as an app can: the shipping build is about **0.5 MB** installed, and it stores
nothing on the phone except the sign-in tokens.

Four tabs:

- **New item** — the main job. Photograph an item that has just arrived, choose
  its condition (New / Good / Used / Damaged), set the count, optionally say
  what it is and add a comment, and press **Send to the Mac**. The phone
  itself cuts the item out of its background onto plain white before sending
  (Vision, the same thing as lifting a subject in Photos: nothing is sent
  anywhere for it and it adds nothing to the app's size); **Keep the
  background** goes back to the photo as taken. With **Share where this was
  taken** on (the employee's choice, asked by iOS the first time), the phone's
  position at that moment goes with the photo; it is looked up once per photo
  and never in the background. The photo is
  held in memory only: it is never written to the phone or its photo library,
  and it is dropped the moment the Mac has it. It lands in `~/GestaltungArrivals`
  on the Mac that serves the site, with a note file and a line in `list.csv`
  (`lib/mobile/arrivals.ts`). The list under the form shows what every
  employee sent, who sent it, and what the Mac's AI thinks it matches in the
  store; tapping a line fetches its photo from the Mac into memory. The owner
  approves it in the Mac dashboard
  (Company → Intake → "From the staff phones"); nothing reaches the shop before
  that and the Add that follows.

- **Meetings** — today's customer meetings and the six days after: time, name,
  studio or online, the topic, a tap-to-call number and the Join link.
- **Jobs** — the open engineering jobs, oldest first, with the due time. A
  queued job has a **Start** button (the same thing as Start on the website).
- **Shelf** — what is counted on our own shelf. Tap a row to change the count;
  **+** finds any product in the catalogue and puts it on the shelf.

A job is finished on the website, not here: finishing needs the result file
uploaded, and that is not a phone job.

- **Bundle id:** `com.gestaltung.staff.phone`
- **Minimum iOS:** 17.0 · iPhone only
- **Built with:** SwiftUI, system symbols, no packages, no images but the icon

## Who can sign in

Any account whose `profiles.role` is `super_admin`. The app holds no secret: it
signs in to Supabase with the public key and sends the token to the website,
which checks the role before answering (`lib/auth/bearer.ts`) — exactly as the
owner's app (`mobile/GestaltungPhone`) does.

## What it talks to

| Call | For |
|---|---|
| `POST /api/mobile/arrivals?condition=&qty=&name=&comment=&lat=&lon=&acc=` (JPEG body) | send one photographed item to the Mac; the last three only when the place is shared |
| `GET /api/mobile/arrivals` | the "Already on the Mac" list |
| `GET /api/mobile/arrivals?photo=<name>` | one of those photos, to look at |
| `GET /api/mobile/staff` | Meetings, Jobs and Shelf, in one request |
| `POST /api/mobile/staff` `{ "job": id }` | Start a job |
| `GET /api/mobile/business?q=` | catalogue search for **+** |
| `POST /api/mobile/stock` `{ partId, qty }` | set a shelf count |

`/api/mobile/arrivals` and `/api/mobile/staff` are new with this app and must
be live before the app does anything; the other two are already used by the owner's app.

## Why it is small

- System controls and SF Symbols only; the one image is a flat-colour icon.
- No third-party code, no charts, no iPad layout, no localisations. The camera
  is the system one, which costs the app nothing.
- Release build: `-Osize`, link-time optimisation, dead code and symbols
  stripped (see the Release settings in the project file).
- No disk cache (`URLCache` capacity is zero), so it does not grow with use.

## Running it

```bash
xcodebuild -project GestaltungStaff.xcodeproj -scheme GestaltungStaff -sdk iphonesimulator -configuration Debug -derivedDataPath build/DerivedData build
```

**Try the demo** on the sign-in screen shows made-up rows and sends nothing,
for checking the screens without an account. It is also what Apple's reviewer
uses, so a review never sees company data. `-demo YES` on the command line
starts the app in it.

## TestFlight

Same steps as `mobile/GestaltungPhone/README.md`, with this app's own record in
App Store Connect: name **Gestaltung Staff**, bundle id
`com.gestaltung.staff.phone`. Add each employee as an internal tester.
