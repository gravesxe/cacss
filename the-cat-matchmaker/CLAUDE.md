# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Static marketing site for **The Cat Matchmaker** (trading as "By Cats and Kittens Sitter"), a UK cat-sitting agency that works like Rover. Vetted sitters apply through a form, and the owner reviews each application and contacts the sitter independently. Clients looking for a sitter in their area also enquire through a form. **All matching and communication goes through the site owner.** Sitters must not take bookings with matched owners outside the agency (stated in the sitter FAQ).

Planned feature: a profile page for each sitter who joins.

## Commands

There is no build system, package manager, linter or test suite. To preview, run `python3 -m http.server` from the repo root and open `http://localhost:8000/home.html`. Use a server, not `file://`: `js/main.js` is an ES module, and browsers block modules over `file://`.

## Architecture

Four HTML pages share one stylesheet and one script. There are no templates or partials, so the header, footer and `<head>` are copied into each page. Change shared markup in all four.

- [home.html](home.html): landing page. Sends owners to `cat-owners.html` and sitters to `cat-sitters.html`.
- [cat-owners.html](cat-owners.html): visits, prices (`#prices`), FAQ and the enquiry form (`#enquire`).
- [cat-sitters.html](cat-sitters.html): role, pay (`#pay`), requirements and FAQ. Its "Apply now" buttons point to `apply.html`.
- [apply.html](apply.html): the sitter application form, 17 numbered questions and nothing else. With JavaScript it shows one question at a time (Back, Continue and a progress bar), checking each question before moving on. Without it, all the questions show on one page. The questions, field names and input formatting come from `cat-matchmaker.html` on the main Cats and Kittens Sitter site. It posts JSON (files base64-encoded, `availability` as an array) to its own Apps Script deployment, so keep the field `name`s unchanged. The enquiry form on `cat-owners.html` posts to a different deployment. `initApplyForm` in `js/main.js` handles it. Its Apps Script is [apps-script/cat sitter-application.gs](apps-script/cat sitter-application.gs): it checks every answer again, emails the application with the files attached (reply-to the applicant), and keeps the files in a Drive folder that empties itself after `RETENTION_DAYS`. Setup steps are at the top of the file. It replies `{ status: "success" }` or `{ status: "error", message }`, and apply.html shows that message.
- [css/styles.css](css/styles.css): all styles. [js/main.js](js/main.js): all behaviour. No inline styles or inline scripts.

All links and asset paths are relative (`cat-owners.html`, `assets/logo.png`), so the site works from any folder. The host should serve `home.html` as the index.

### CSS conventions

- Colours, type, spacing, radius, motion and icons are custom properties at the top of `styles.css`. Use the tokens; don't hard-code values. Semantic tokens (`--surface-*`, `--text-*`, `--accent`, `--line*`) sit on top of the raw palette (`--colour-*`).
- Cascade layers, in order: `reset, base, layout, shared, pages`.
- Class names start with the part of the site they belong to: `nav-*`, `hero-*`, `section-*`, `layout-*`, `btn-*`, `card-*`, `list-*`, `steps-*`, `compare-*`, `phone-*`, `faq-*`, `form-*`, `cta-*`, `foot-*`, `util-*`.
- Classes used on one page only start with the page: `home-*`, `owners-*`, `sitters-*`. They live in the pages layer at the end of the file.
- Icons are lucide paths stored as data-URI custom properties (`--icon-check` and so on) and drawn with `mask`, so they take the text colour. There's no icon library.

### Writing style

Use the Oxford comma in every list of three or more items, in visible text and in the copy of this file: "fresh water, litter, play, and company", "DBS-checked, insured, and trained". Lists of two items take no comma before "and" or "or".

### Design direction

Warm paper surfaces, ink text and the brand maroon `#7a1c1c` (the jumper in the logo) as the only accent. Headlines use Newsreader, everything else Instrument Sans (both from Google Fonts). The signature detail is `.card-note`: a maroon margin line, like an exercise book, on cards about a specific cat or sitter. Maroon fills the hero and the closing call-to-action band, and the sections between them follow the original design: off-white (`--colour-stone-50`) bands alternating with white `.section-alt` bands ruled top and bottom. The home page and `apply.html` set their own colours (`home-section-*`, `.apply-section`). Boxes that sit on the page (cards, step photos, price tables) share one warm `--shadow-card`. Green (`--positive`) means good and red (`--error`) means no: ticks in `.list-check` are green, crosses in `.list-cross` are red. Small pill tags are allowed on the home match card and for `.section-label`. Keep the rest of the chrome quiet and let the real photos carry the colour.

### Header navigation

The header holds the logo, a "Back to Cats and Kittens Sitter" button (`.nav-back`, linking to the main business site), the Menu and the main action. The menu (`.nav-panel`) lists the current page's sections first (`.nav-links-sections`, one link per section `id`), then the other pages (`.nav-links-pages`). When you add or rename a section, update that page's list. `js/main.js` shows the menu as a second row of the header when it fits and otherwise keeps it in a native popover behind the Menu button (`.nav-bar.is-wide` toggles this; `--header-offset` grows to match, for anchor scrolling). Below 48rem the back button moves into the menu. Without JavaScript the popover menu still works. The popover polyfill loads only in browsers that lack popover support.

### Enquiry form

The enquiry form on `cat-owners.html` (`#enquire`, linked from "Find a sitter" in every header) posts to a Google Apps Script web app, which emails the enquiry to the owner at catsandkittenssitter@gmail.com. The script lives in [apps-script/cat-owner-enquiry.gs](apps-script/cat-owner-enquiry.gs) with setup steps at the top. It runs in Google's editor, not on this site. Put its `/exec` URL in the form's `action`.

`js/main.js` (`initEnquiryForm`) formats fields as people type (UK phone `07123 456789`, postcode `NW1 6XE`, `@g` completes to `@gmail.com`, cats 1–99, visits 1–3), keeps the start date from tomorrow and the end date after the start, and requires at least one visit time or "No preference". It sends with `fetch` and `reply=json`, then shows the element named in `data-thanks`, or an error in `.form-status`. Without JavaScript the form posts normally and the script shows its own thank-you page. A hidden `website` field is a spam trap. The script checks every field again on the server.

Validation uses native constraints and `:user-invalid`. Each field's error message is linked with `data-error="<error id>"`, and the script keeps `aria-invalid` and `aria-describedby` in step with what's on screen.

### Assets

[assets/](assets/) holds the photos, `logo.png` and `favicon.png`. The JPEGs are large (up to 800 KB) and could be resized and converted to WebP before launch.

### Pre-launch TODOs left in the HTML

- Canonical `<link>` tags are commented out with a `YOUR-DOMAIN` placeholder on every page.
- The enquiry form's `action` still holds the `YOUR-DEPLOYMENT-ID` placeholder until the Apps Script is deployed.

## Git notes

The earlier saved-from-browser copies of the site ("Drop-In Cat Sitters Across the UK \_ ….html" and "Professional, Vetted Cat Sitting Services … .html") were deleted in the working tree. The cleaned-up `home.html`, `cat-owners.html` and `cat-sitters.html` replace them.
