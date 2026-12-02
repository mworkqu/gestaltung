# The part photo inbox

Photograph a new product the moment it is in your hand. Let the describing
happen later. Nothing reaches the store until you press Add.

```
  phone / iPad / Mac            Claude, in a chat              phone / iPad / Mac
 ┌────────────────────┐       ┌────────────────────┐        ┌────────────────────┐
 │  take the photo    │  ──▶  │  look at it,       │  ──▶   │  check the draft,  │
 │  → inbox/…jpg      │       │  search the        │        │  type a count,     │
 │                    │       │  catalogue, ask,   │        │  press Add         │
 │  NOTHING else      │       │  write drafts/…json│        │  → a part exists   │
 └────────────────────┘       └────────────────────┘        └────────────────────┘
```

## Why it is split in three

A new product arrives in your hand, not at a keyboard, and the useful moment to
record it is right then — before it goes in a drawer and is forgotten. But that
is the worst moment to type a name, a category, a price and a spec sheet. So the
phone's job ends at the photo, and the describing is a separate, later job.

The step that creates a part is deliberately the **last** one, and it is yours.
Claude never adds anything to the store: it writes a file saying what it thinks
the thing is, and you decide.

## Where it lives

A single private Supabase bucket, `part-intake`:

| Path | What it is |
|---|---|
| `inbox/2026-11-30-7f3a.jpg` | a photo, waiting |
| `drafts/2026-11-30-7f3a.json` | what Claude made of it |
| `done/2026-11-30-7f3a.json` | the draft of a part that now exists |

No table and no migration: there are tens of these, not millions, and the draft
is meant to be opened and edited by hand. The bucket is private — the apps get
signed URLs that last fifteen minutes, and nothing here is ever public.

Applying a draft **moves** it to `done/` and leaves the photo where it is, so a
mistake can be looked at afterwards. Discarding removes both.

## The draft file

```json
{
  "version": 1,
  "photo": "inbox/2026-11-30-7f3a.jpg",
  "title": "Bambu PLA Basic 1 kg — Blue",
  "newPart": {
    "name": "Bambu PLA Basic Filament 1KG - Blue",
    "nameAr": "خيط طباعة بي إل إيه أزرق",
    "category": "filament",
    "unitPrice": 85,
    "description": "1 kg spool, 1.75 mm, with reusable cardboard core.",
    "tags": ["pla", "1.75mm", "bambu"],
    "specs": { "diameter": "1.75 mm", "weight": "1 kg" }
  },
  "confidence": "high",
  "questions": ["Matte or Basic? The label is at an angle."],
  "notes": "Price read off the shelf tag, not the box.",
  "suggestedQty": 3,
  "at": "2026-11-30T20:00:00.000Z"
}
```

A draft says **either** `newPart` **or** `existingPartId`, never both:

- `existingPartId` — Claude recognised something already in the catalogue.
  Adding it sets that part's shelf count; it does not make a second product.
  This is the catalogue-first rule from `docs/SOURCING_ORDER.md`, applied when
  the photo is read rather than when you press Add.
- `newPart` — it is not in the catalogue. Adding it creates the part
  **unpublished**, so it is not in the shop until you finish it on the website.

`confidence` is `high`, `medium` or `low`; anything unrecognised reads as `low`,
so a hand-edited file can never accidentally look more certain than it is.
`suggestedQty` is only what the packaging seemed to say — the count that is
saved is always the one you type.

Everything is clamped on read (`lib/mobile/intake.ts`): a bad field is dropped,
a draft that names neither a part nor a new one is refused.

## What each side does

**The apps** (`mac/…/Views/IntakeView.swift`, `mobile/…/Views/IntakeView.swift`)

- Mac: Company → Intake. Drag pictures onto the window, or Add photos…
- Phone/iPad: Stock → Photograph a new product. Camera or photo library; the
  image is downscaled to a 2000 px long edge before it leaves the phone.
- Both show the drafts with a count box and an Add button.

**The site** (`app/api/mobile/intake/`)

| Call | Does |
|---|---|
| `GET /api/mobile/intake` | photos, drafts, signed thumbnail URLs |
| `POST /api/mobile/intake` | store one photo (raw body, image content-type) |
| `DELETE /api/mobile/intake?path=inbox/…` | drop a photo |
| `POST /api/mobile/intake/apply` | `{draft, qty}` → a part; or `{draft, discard:true}` |

Admin-only bearer auth, same as every other `/api/mobile` route. The apply call
runs **as the owner**, not as the service role, and goes through
`applyShelfUnits` — the same code the website's stock page and the add-item
sheet use. It adds no new way to put something on the shelf; only a new way to
describe it first.

**Claude**, via `scripts/part-intake.sh`:

```bash
./scripts/part-intake.sh list              # what is waiting
./scripts/part-intake.sh pull /tmp/intake  # download the undescribed photos
./scripts/part-intake.sh push draft.json   # upload one draft
./scripts/part-intake.sh drafts            # read back what is there
```

Say **"go through the part inbox"** and Claude will: pull the new photos, look
at each one, search the catalogue for it, write a draft per photo, push them,
and tell you what it could not work out. Anything ambiguous becomes a
`questions` line on the card rather than a guess.

## Photos from the staff phones

Employees use the small staff app (`mobile/GestaltungStaff`). Their photos do
**not** go to the bucket: each one is written to `~/GestaltungArrivals` on the
Mac that serves the site — `<date>-<time>-<tag>.jpg`, a `.json` note beside it
(condition, count, name, comment, who, when, and where it was taken if the
employee shared that) and a line in `list.csv`. The
owner moves that folder to a USB drive when it grows; the next photo starts a
new one.

**The Mac's own AI looks at each one** (`lib/mobile/arrivals-ai-server.ts`,
Ollama, `gemma4:12b`). It says what the item is, searches the catalogue for
it, and writes the store product it is closest to — and up to two more it
could be — into the note file as `"ai"`. It is the least urgent thing the Mac
does: it waits until nobody has used the website for ten minutes
(`ARRIVALS_AI_QUIET_MINUTES`), takes one photo at a time, and frees the
model's memory as soon as it is done or someone turns up. `ARRIVALS_AI=off`
turns it off. It is a suggestion and it is often the right kind of part but
the wrong variant; the owner makes the last check and presses Add.

In the Mac dashboard, Company → Intake shows them under **From the staff
phones**, with the AI's line under each. **Approve** uploads that one photo into `inbox/` above and writes the
inbox path into the note file as `"inbox"`; **Skip** marks it `"skipped"`.
From there it is the same three steps as any other photo.

When Claude goes through the inbox it also reads the note files in
`~/GestaltungArrivals`: for an inbox photo named by a note's `"inbox"`, the
employee's count becomes the draft's `suggestedQty` and the condition and
comment go into its `notes`, so they are in front of the owner at Add.

## What this cannot do

- It cannot publish anything. New parts are created unpublished, every time.
- It cannot set a count by itself. The number is always typed by the owner.
- It cannot touch an existing product's description. The extra fields Claude
  reads off a photo (Arabic name, description, tags, specs) are written **only**
  onto a part it just created, never over something already written.
- It does not read photos automatically. A photo sits in the inbox until a
  person asks Claude to look. That is the design, not a limitation to fix: it is
  what keeps this free and keeps a wrong guess from ever reaching the shop.
