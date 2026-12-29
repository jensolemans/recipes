# Roadmap

Everything still to do on the recipe site: bugs, annoyances, improvements and
new features, in the order to build them.

- **New idea or annoyance?** Drop one line under Inbox. It gets sorted later.
- **Shipped something?** Move it to Done in the same commit, as
  one short line.
- **Ground rules.** Anything that needs a server must be free to run and easy
  to maintain (a Cloudflare Worker is the default). Keep Drive calls in
  `drive.js` and the connector, and the data in plain files (`.cook`,
  `config/*.json`), so another place to store recipes stays possible.
- **Who it is for.** Jens, with his girlfriend, family and friends cooking
  from his recipes. It is a personal project, so moving fast matters more than
  never breaking anything. Later it may become open source (see Someday).

## Inbox

(empty)

## 1. Now: fixes

Before any new feature.

**Sign-in**

- [ ] **Hand over the sign-in another way.** Change how the site gets its
  pass after Google's window closes. The site now starts asking before the
  pass is there, and Cloudflare KV can remember "not there yet" for up to a
  minute, which likely makes signing in slow (not measured). It has to keep
  working in Safari and the home-screen app.
- [ ] **Passes that end.** Let a device's pass run out when it is not used for
  a long time, and add a way to sign out all devices.
- [ ] **Stay signed in.** Find out why signing in is needed so often: a device
  should stay signed in.
- [ ] **Open signed in without the wait.** The avatar spins and editing waits
  while the Drive folder is read. Keep the last file list on the device, show
  everything at once and check Drive behind it. (Reading the folder already
  went from about 1.5 s to 0.5 s.)

**Bugs**

- [ ] **Saving again after a failed photo upload.** A new recipe ends up in
  Drive twice; an existing one wrongly says "This recipe changed in Google
  Drive". Remember what was already saved.
- [ ] **Renaming or moving a recipe on the shopping list.** The list loses it
  ("no longer in your collection"). It should follow, as the plan does.
- [ ] **Breadcrumb of a folder in a subfolder** opens the folder above it.
- [ ] **Offline photos survive a release.** Every new version of the site now
  deletes them all. Give photos a cache of their own.

**Publishing**

- [ ] **Only publish what passed the tests.** After a push to `main` that
  fails its tests, the next scheduled run still publishes that code.
- [ ] **Correct the "hourly update" text.** GitHub runs the schedule about
  every 6 hours, sometimes 18, not every hour. Change the text in the account
  menu, after saving, and in the README. Better still: let the connector start
  a publish after a save, so friends see changes within minutes.
- [ ] **Protect `main`, lightly.** Only the tests have to pass. No reviews,
  and Jens can skip it when needed.

## 2. Next: the app itself

- [ ] **Hands-on time and waiting time.** Chana masala says "8 h 50 min", but
  8 hours of that is soaking. Show them apart ("50 min + 8 h waiting") on the
  cards and the recipe page, and let the time filter and "Quickest" go by
  hands-on time. Prep plus cook is hands-on, the rest of the total is waiting;
  check that this holds for all recipes. It helps 27 recipes that now look too
  long for a weeknight.
- [ ] **Link previews.** A recipe link in a chat shows the photo, title and
  time instead of a bare address. Needs a small page per recipe from
  `build.py` with the preview tags, which opens the recipe in the app, since
  `#/r/...` never reaches the server. Links from Share use these pages.
- [ ] **Plan V2.** The weakest screen today: a timetable of empty cells, tiny
  cards with cut-off names, a title that does not line up with the top bar,
  and Saved above Today on phones. Model it on "Mijn Maaltijdplanner" in the
  Albert Heijn app: a cooking calendar for recipes, products and notes,
  planned straight from the recipe page, with the ingredients on the shopping
  list in one tap. Dinner first, unused meals hidden. Start with mockups based
  on screenshots of the AH app, then replace the drawing (`planner-view.js`)
  and keep the data and sync (`plan.js`).
- [ ] **Shopping list on a computer.**
  - Use the width instead of one narrow column in the middle.
  - Line up the By aisle / By recipe switch and the other controls.
  - Make "Clear shopping list" small and out of the way.
  - Show which recipes and servings you are shopping for at the top. Handy
    with big lists, on phones too.
- [ ] **Friendlier editing.** Form fields for title, description, time,
  servings, course, cuisine, diet, difficulty and tags instead of raw
  frontmatter. The method stays Cooklang text, and the full text stays there
  for who wants it.
- [ ] **Accessibility sweep.** One pass over the whole app:
  - Orange text on white is too faint (2.9:1, should be 4.5:1).
  - Move the keyboard focus when a page opens.
  - Bigger tap targets on phones: a tap anywhere on an ingredient row ticks
    it, as in cook mode, and larger small buttons in the plan.
  - Try it with only a keyboard and with a screen reader.
- [ ] **Better use of the screen.**
  - Less empty space at the sides on a 16:9 monitor.
  - Mise en place on a computer: more than one narrow column.
  - Recipe on a phone: servings, list and save are below the first screen.

## 3. Next: the code

Small steps in between features, each its own commit, without changing how
the app works.

- [ ] **Split the big functions.** `showEditor` (470 lines), `showCook` (360)
  and `showRecipe` (230). Start by moving saving out of the editor, together
  with the save bugs above.
- [ ] **Untangle the modules.** Eight modules import each other in a circle
  (`app`, `choose`, `home`, `list`, `live`, `planner`, `recipe`, `side`). Move
  navigation and the shared recipe helpers into files of their own.
- [ ] **Test failures too, but keep it light.** A few checks where Drive fails
  halfway: a photo that does not upload, a rename with the recipe on the list,
  a lost connection. Add them to the existing areas and keep the whole run
  under about 30 seconds (17 now). No test for every small thing.
- [ ] **Stricter type check**, one file at a time, starting with `drive.js`
  and `shopping.js`.
- [ ] **Update the connector's packages.** `npm audit` reports 4 problems,
  3 of them high, in the development tools.
- [ ] **Refresh the README.** Parts are out of date, such as the one-hour
  sign-in and the theme button.

## 4. Next: recipes and the cooklang-recipe skill

Work on the skill and the recipes, not on the site.

- [ ] **Notes where they matter.** A note goes in the step it is about: how it
  differs with another type of bean belongs where the bean is used. Only notes
  on keeping leftovers go at the end.
- [ ] **Chapters are components.** Use `== Section ==` for parts that can be
  made, bought, left out or replaced on their own, not for phases. A pie:
  crust, filling, topping, combine. Swedish meatballs: meatballs, mash,
  vegetables, so the mash can be swapped for frozen fries. One-time swaps
  (below) needs this.
- [ ] **Almost vegetarian or vegan.** When only one thing is in the way, such
  as anchovies in a sauce or a chicken stock cube, Claude suggests leaving it
  out or replacing it.

## 5. Then: new features

- [ ] **One-time swaps.** When adding a recipe to the shopping list or the
  plan, leave out or replace an ingredient or a whole chapter: frozen fries
  for the mash, a bought crust, vegetable stock for chicken stock. A chapter
  can be replaced by another recipe or a plain item. It only holds for that
  list or plan entry; the recipe never changes. The list, the plan card and
  cook mode follow it (skipped steps left out, the other recipe's steps
  added). On phones it sits in the Add to list sheet.
- [ ] **Cooking log.** After cooking (Finish in cook mode, or Done on the
  plan), a quick rating and an optional note. The recipe shows how often and
  when it was last cooked, the rating and the notes. A note can go straight to
  Claude as an edit, and Claude can read the log. In Drive as
  `config/log.json`, synced like the plan; only Jens sees it.
- [ ] **Plans through Claude.** Connector tools to read and change the plan
  (`read_plan`, `plan_recipe`, `move_meal`), so "plan me five dinners from my
  collection, nothing over 45 minutes on weekdays" works from any chat, and an
  import can go straight into Saved. After Plan V2.
- [ ] **What to cook tonight.** A button on the home page gives one recipe,
  with why it was picked, "Another one", Cook and Save. It weighs up the
  season, favourites not cooked in a while, nothing from the last week or two,
  what is in Saved, and the day (quick on weeknights, bigger at the weekend).
  Within the current filters, else mains. After the cooking log.
- [ ] **Search by ingredient.** "What can I make with leek and feta", with
  "without" for things to leave out.
- [ ] **Favourites and collections.** Hand-picked, ordered lists across
  folders, like "Weeknight" or "Christmas", as a filter on the home page. In
  Drive as `config/collections.json`; public ones go into `recipes.json` so
  friends see them too.
- [ ] **Cook several recipes at once.** Cook mode merges planned recipes into
  one run: long steps first, short ones in between, each step labelled with
  its recipe, all timers in one bar.
- [ ] **Share to the app.** Share a link from the phone's share sheet straight
  into the app (Web Share Target).
- [ ] **Reminders and alarms when the app is closed.** The evening before for
  steps that need time (marinate, soak, defrost, proof), and when a timer is
  done. Needs push notifications from the Worker. Timers already survive a
  reload or a closed tab, but do not ring then.
- [ ] **Plan and shop together.** Invite others to add recipes and items to
  the plan and the shopping list, with their icon on what they added.

## 6. Later

- [ ] **Narrower Google Drive access.** The site and the connector ask for the
  whole Drive but only need the recipe folder. Google's per-file access was
  tested in October 2026 and does not work for an existing folder: picking it
  gave access to 0 of 158 recipes. Left to try: a separate Google account that
  only holds the recipe folder.
- [ ] **Nutrition per serving.** Calories, protein, carbs and fat, added to
  the frontmatter by Claude at import.
- [ ] **Unit conversion on request** for recipes in cups or °F. Units stay as
  written by default.
- [ ] **Pantry stock.** What is in the house, to skip items on the list and
  for "what can I make now".
- [ ] **Shopping list extras.** Lists per store, adding items by voice.
- [ ] **Scale to what you have.** "I have 600 g chicken" scales the recipe.
- [ ] **Serve with.** Link a recipe to sides, sauces or dessert, and show a
  "make ahead" part.
- [ ] **Hands-free.** "Next step" and "start timer" by voice in cook mode.
- [ ] **Export.** All recipes as a zip, or a printable PDF cookbook.
- [ ] **Send a recipe to a friend who uses Cooklang.** The `.cook` file with
  its photo. First work out how it gets into their app.
- [ ] **Friends' favourites and notes**, kept in their own browser.
- [ ] **"I made this" notes from friends.** Needs a free backend.
- [ ] **Recipe helper.** "Make this vegetarian" or "what can I use instead of
  crème fraîche", with Claude behind a small backend.
- [ ] **Cost per serving and drink pairing.**
- [ ] **Recipes without a photo.** A filter or badge. All 238 have one now.
- [ ] **Deploy the connector from GitHub** when `connector/` changes on
  `main`. Only needed once it is changed from somewhere else than the laptop;
  needs a Cloudflare API token as a secret.
- [ ] **Check Claude's own Drive connector again**, every few months. In
  October 2026 it could create files but not change their text. Once it can,
  most of the recipes connector may not be needed. Check what would be lost:
  the version check, cooklint before saving, and photos.

## Someday: open source

Free to use, never sold. Anyone runs it with their own recipes and their own
Claude; every recipe still goes through the cooklang-recipe skill. Jens's own
setup stays as it is. Needs a licence file: without one nobody may reuse the
code. There are two ways to do it.

### A. Apps that work on a folder

Downloaded from GitHub releases. No hosting and no Google Cloud project per
person. Each app points to a folder of `.cook` files, kept in sync by what the
person already uses (Drive for desktop, Dropbox, a sync app on Android).

- [ ] **Desktop app.** This site packaged with Tauri, using the folder instead
  of Drive's API and making the index and thumbnails itself.
- [ ] **Local Claude connector.** The same tools as a Claude Desktop extension
  that works on the folder. Not on Claude's phone app or claude.ai.
- [ ] **Shopping list on plain files.** Safe when two devices change it at
  once, for example one changes file per device.
- [ ] **Android app.** Same code, on a folder kept in sync by a sync app.
- [ ] **Built-in Drive sync** (maybe). Only if the app is the only one writing
  to the folder.
- [ ] **iPhone** (maybe never). iOS has no folder that a sync app keeps up to
  date for other apps.

Watch out for: unsigned apps warn on Windows and are blocked on Mac (Apple's
developer account is $99 a year), app store accounts cost money, and friends
have no public page without hosting.

### B. A public website on everyone's own Google Drive

Researched in December 2026, not built or tested. Anyone signs in with Google
on one hosted site and their recipes live in their own Drive.

It could work with the `drive.file` scope if the app makes the folder and
every file in it. That should avoid Google's review, the yearly security
check, the "unverified app" warning and the 100-user limit of the full `drive`
scope. The downside: files added by the Cooklang phone app or straight in
Drive stay invisible until they are imported.

Not the way to go: Plaintext Pantry (https://plaintextpantry.com, source at
https://github.com/joe307bad/plaintextpantry) only uses Google to log in and
keeps the recipes in the maker's own database (PowerSync), which means running
a server and holding everyone's recipes.

- [ ] **Test first.** A separate Google project with only `drive.file`: make a
  folder and a recipe on one device, and check that a second device and the
  Claude connector see them. Stop here if they do not.
- [ ] **Two versions.** Jens's site keeps the full scope; the public one gets
  its own Google project and address. A name and logo on Google's sign-in
  screen needs a domain you own; whether `github.io` counts is not known.
- [ ] **First sign-in.** Make the "Cooklang Recipes" folder and offer an
  import. The folder ID is fixed in the config today.
- [ ] **Recipes kept on the device.** New users have no index built for them,
  so the app keeps their recipes and small photos itself.
- [ ] **Sign-in for anyone.** The Worker would hold encrypted Google keys for
  strangers: needs a real privacy policy and a way to delete an account.
- [ ] **Connector per person.** Finds each person's own folder; Jens's house
  style becomes optional.
- [ ] **Sharing.** Recipes start private, as there is no public build for
  other users. Work out how they share with friends.

## Done

How each part works is in `docs/ARCHITECTURE.md`.

**Browse and read**
- Search, folder browsing, filters and sort
- Dish photos, light and dark mode, installable app that works offline
- Scaling that respects fixed quantities, recipes inside recipes
- Ingredients per chapter or by aisle, as tick boxes
- Share (link, text, QR code) and print
- All action buttons on one row, the rest under ⋯

**Cook**
- Cook mode: one step at a time or all steps, screen stays on
- Start cooking as a labelled button, pinned on phones
- Photos in steps
- Timers that survive a reload or a closed tab
- After cooking, a prompt to improve the recipe

**Shop and plan**
- Shopping list by aisle or recipe, with pantry items, offline changes and
  sync between devices
- Undo and update for recipes on the list, links to the steps that use an item
- Meal planner: Saved, the calendar and Today, in step with the shopping list
  (design: https://claude.ai/artifact/LPkwtHPAf7aphED45axHaM)

**Edit and Claude**
- Editor with live preview, checks, drafts and paste from Claude
- Change photo and step photos under Edit
- Sign in once per device, also for people the folder is shared with
- Recipes connector for Claude: find, read, save, move, dish and step photos
- New and Edit ask: Claude or the editor
- `/import-recipe` on the laptop

**Under the hood**
- Browser tests per area, connector tests, type check, all in CI
- Content Security Policy, photos and downloads kept between builds
