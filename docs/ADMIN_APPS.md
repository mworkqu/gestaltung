# The admin apps

Two apps the owner uses to watch and run the business. They live in this
repository so they are versioned and backed up with the site, but they are a
**separate entity from the website**: nothing here is imported by the site,
nothing here is built by `npm run build`, and deleting both folders would not
change a single page.

| Folder | What it is | Runs on |
|---|---|---|
| `mobile/GestaltungPhone/` | SwiftUI app | iPhone **and iPad** — one universal build |
| `mac/GestaltungDashboard/` | SwiftUI app, a Swift package | this Mac |
| `mobile/GestaltungStaff/` | SwiftUI app for employees, built to be tiny (about 0.4 MB): meetings, jobs, shelf | iPhone only |

Two codebases, three devices. A change to the phone app reaches iPad as well;
the Mac app is the only one that has to be changed separately.

## Why they are kept apart

Both apps act as a **super admin**. They can see every customer's idea, every
order and every supplier price. That is the point — they are the owner's own
dashboard — but it means the rules about them differ from the rules about the
website:

- **The phone app ships no secret.** It carries only the publishable key. The
  owner signs in with their own account and the site checks
  `profiles.role = 'super_admin'` on every call, so a copy of the app pulled
  out of TestFlight gives an attacker nothing.
- **The Mac app reads the service-role key** from the live site's
  `.env.local` at launch — never compiled in, never written to its
  preferences — and only ever reads with it.
- **Writing goes through the site, never straight to the table.** Both apps
  change own stock by calling `POST /api/mobile/stock`, which runs
  `lib/admin/shelf-apply.ts` — the same code the website's own stock page
  uses.

That last rule is not a style preference. Writing `own_stock` directly saves a
number but does not give the product its own-stock supplier offer, and without
that offer the product is **not** sold from our shelf first, whatever the count
says. The Mac app did exactly that once; see `docs/SOURCING_ORDER.md` for the
order suppliers are chosen in.

## What they talk to

Five endpoints, all admin-only, all under `app/api/mobile/`:

| Endpoint | | Writes? |
|---|---|---|
| `GET /api/mobile/summary` | the ideas: what a customer wrote and answered, and whether it is going well | no |
| `GET /api/mobile/business` | supply, inventory and demand; `?q=` searches the parts catalogue | no |
| `GET /api/mobile/report` | the whole-website report, section by section | no |
| `GET /api/mobile/products` | one product as the apps see it | no |
| `PATCH /api/mobile/products` | rename a product or change its price — nothing else, and it can create nothing | **yes** |
| `POST /api/mobile/stock` | units onto our own shelf; creates the part first if the catalogue lacks it | **yes** |
| `GET /api/mobile/intake` | the photo inbox: pictures waiting, drafts ready, signed thumbnail URLs | no |
| `POST /api/mobile/intake` | store one photo. It becomes nothing else — no part, no product, no shelf | **yes**, storage only |
| `DELETE /api/mobile/intake` | drop a photo nobody has described yet | **yes**, storage only |
| `POST /api/mobile/intake/apply` | one draft + the count you typed → a part on the shelf (or discard it) | **yes** |
| `GET /api/mobile/employees` | who works here, what each has photographed, and how each upload turned out | no |

That is the whole write surface. Everything else an app can reach is a read,
and none of it can touch orders, customers or projects.

The two intake writes that create a part — `POST /api/mobile/stock` and
`POST /api/mobile/intake/apply` — end in the same `applyShelfUnits` call, so
there is still exactly one implementation of "what happens when something goes
on our shelf". See `docs/PART_INTAKE.md` for the photo flow.

The apps decode by field name. If you rename or reshape what one of those
returns, change the matching Swift model in the same commit, or the app will
quietly show nothing for that field instead of failing.

## Building

```sh
cd mac/GestaltungDashboard && ./make-app.sh --install    # the Mac app
open mobile/GestaltungPhone/GestaltungPhone.xcodeproj    # iPhone / iPad
```

`mobile/GestaltungPhone/README.md` has the TestFlight steps. Build output
(`.build`, `build/`, DerivedData, archives) is ignored in both folders — only
source is committed.
