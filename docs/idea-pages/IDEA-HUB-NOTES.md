# Idea pages: where the rules come from

The automatic idea page (migration 0118) copies the way the owner's **Idea Hub**
works. Idea Hub is not a folder on the Mac: it is the owner's claude.ai Project
"new projects hub". Its page rules were pasted into the build session on
16 Dec 2026, together with two example pages (private artifacts):

- SafeDrop, a concept proposal with a solar evacuation lift (English first)
- Al Basma (Arabic first)

## What an Idea Hub page is (and what the generator copies)

One self-contained HTML file, English and Arabic, in this order:

1. Header: Gestaltung360, project name, "Concept proposal", date. Navy and steel.
2. The idea in short: 2-3 plain sentences.
3. Interactive three.js 3D model: orbit, Assembled / Exploded slider, part
   labels, one colour per part group.
4. What will be built: 4-8 very short lines.
5. Key dimensions: an SVG drawing in mm; guessed sizes are marked "assumed".
6. Circuit diagram if there are electronics: SVG blocks with plain names.
   Power red, ground black, signal blue, data green.
7. Flow diagram: SVG, start to result, with decisions.
8. Parts list: grouped, quantities only.
9. Work plan: Design > Build > Assembly & test > Handover, with durations.
10. Client questions in English and Arabic (max 10, only ones that change the
    price or the design), always including the prototype-or-product question.
11. EN / AR switch with correct right-to-left layout.

How SafeDrop builds its 3D model: one `THREE.Group` per part group, every part a
helper call (`B(group, parent, x0, x1, y0, y1, z0, z1, material, label)`), an
explode offset per group driven by a slider, canvas textures for detail (the
solar panel grid), soft shadows on a ground plane, hover tooltips with the part
name. The generator asks for the same, at true proportions in mm, with inner
parts so the exploded view shows the inside.

## Merged with the first idea-page prompt (16 Dec 2026)

- The four-step bar (Idea, Concept, Quote, Build) and "What we understood"
  (problem / who and where / success, guesses marked) inside "The idea in short".
- Palette: navy #0E1B33, steel #55657D, signal blue #2563EB, line #DCE3EC,
  background #F5F7FA, white cards with 14px radius. Inter and IBM Plex Sans Arabic.
- The reply buttons are not in the generated page: the website puts "Ask for a
  quote", WhatsApp and email under the frame. The Claude / ChatGPT buttons
  were dropped with the AI chat plugin.
- The prototype question reads "a prototype to test the idea, or a real
  product made in large numbers" ("school project" removed: never a student tone).
- No prices, never "free", no process / machine / material / chip / supplier
  names. The banned list is the union of both prompts.

## Where each rule lives in the code

| Rule | File |
| --- | --- |
| The generator's rulebook (what headless Claude follows) | `lib/idea/generator.ts` (`GENERATOR_RULES`, `CLIENT_FACING_RULES`) |
| The prompts for each step (questions, plan, page, fix, review) | `lib/idea/generator.ts` |
| The hard checks, in code (banned words, no network, size, 3D, ids) | `lib/idea/check.ts` |
| What runs next after each step | `lib/idea/steps.ts` |
| The questions and the standard set | `lib/idea/questions.ts` |
| How the page is served (sandbox, CSP) | `lib/idea/raw.ts`, `app/api/idea-page/[token]/route.ts` |

Models: Opus writes the questions, plans the concept and reviews the page;
Sonnet writes and fixes the page code.
