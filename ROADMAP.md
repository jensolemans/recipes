# Roadmap

What the site still needs to be on par with the best recipe apps: Paprika 3,
Mealie, the Cooklang app, Samsung Food, ReciMe, Mela, Crouton and NYT Cooking.

Tick an item off in the same commit that ships it. Items are in the order to
build them. Anything that needs a server must be free to run and easy to
maintain (a Cloudflare Worker is the default choice).

Today the site is for Jens, with his girlfriend, family and friends cooking
from his recipes. Later it may become an open source product that anyone can
run with their own recipes and their own Claude, never sold or run for
profit. Keep that option open: Drive is the most convenient place for the
recipes now, but new features should not depend on Drive's API more than
they need to (keep Drive calls in `drive.js` and the connector, and the data
in plain files like `.cook` and `config/*.json`), so another place to store
recipes can be added later. See "Someday".

## Now: recipes with Claude

Every recipe goes through Claude with Jens's `cooklang-recipe` skill, which
holds his style and preferences. Today that means copying between the Claude
chat and the editor for every import and every edit. The goal: Claude reads
and saves the recipes itself, from any chat on the phone or the laptop.

How it will work:
- **Import.** Share a recipe page to the Claude app (or attach a cookbook
  photo) and say "import". Claude writes it with the skill, picks the folder
  from the course, saves it, adds the dish photo and replies with the link.
- **Edit.** "Edit with Claude" on a recipe opens Claude with the recipe's path
  typed in. Say what to change; Claude reads the file, rewrites it in Jens's
  style and saves it in place.
- **After cooking.** "I made the dal, too salty, do the tempering first."
  Claude finds the recipe itself.
- **By hand** stays possible: the current editor becomes "Edit by hand" for
  typos and photos from the camera roll.

Built as a recipes connector (MCP server) for Claude on the same free
Cloudflare Worker that keeps the site signed in (`connector/`). Claude's
built-in Google Drive connector was tried first: it can find, read and create
files, but it cannot change a file's text (an edit would leave two files with
the same name) and it cannot save photos.

- [x] **Stay signed in.** Sign in once per device; the Worker keeps Google's
  long-lasting key, encrypted, and hands out one-hour keys. Google app set to
  In production (unverified, no logo, so no review needed).
- [x] **Connector, reading.** Claude signs in with Google once (only Jens's
  account). Tools: `list_folders` (folder tree and course to folder),
  `find_recipes` (title, tag, text), `read_recipe` (text, has a photo, site
  link). The connector's instructions tell Claude to always use the
  `cooklang-recipe` skill, so any chat works without a Project.
- [x] **Connector, saving.** `save_recipe` for new recipes and edits in place
  (same file, so Drive keeps its version history), refused when the file
  changed since Claude read it, checked first with the `cooklint` rules
  (ported to JavaScript, word lists read from `tools/cooklint.py`). `move_recipe` moves the photo along. No delete:
  that stays in the app.
- [x] **Connector, photos.** `set_photo` from a recipe page (its recipe
  data, then og:image) or an image link, saved as `<same name>.jpg`, at most
  1600 px and under 1 MB, like `scripts/fetch_photo.py`. Resized by
  Cloudflare's Images binding (free up to 5,000 a month), since the Worker
  has too little CPU time. Photos attached in the chat cannot reach the
  connector: Claude gives the "Add photo" link to the site's editor.
- [x] **Claude buttons in the app.** New and Edit open Claude
  (`claude.ai/new?q=...`) with the request typed in: the folder you are in, or
  the recipe's path. The recipe page keeps Cook, Add to list and Edit; Share,
  Print, Change photo and Edit file sit behind ⋯. New blank recipe is in the
  account menu. Offline or with the connector down, New and Edit open the
  editor, which keeps a draft on the device. Claude warns about prefilled
  prompts from links; kept for now (copy and open an empty chat avoids it).
- [ ] **Share to the app.** Share a link from the phone's share sheet straight
  into the app (Web Share Target in the manifest), for links that should go
  in by hand. *Mela, Crouton, ReciMe.*
- [ ] **Recipes without a photo.** A filter or badge, so every recipe gets
  one.
- [x] **Connector tests.** `npm test` in `connector/`, against a fake Google,
  Drive and recipe website.
- [ ] **Deploy from GitHub.** Deploy the Worker from GitHub Actions when
  `connector/` changes on main (needs a Cloudflare API token as a secret).
  Only needed once the connector is changed from somewhere else than the
  laptop.
- [ ] **Check Claude's Drive connector again.** Every few months, see if
  Claude's built-in Google Drive connector can change a file's text in place
  yet (in October 2026 it can create files and change their name, folder and
  details, not their contents). If it can, most of the recipes connector may
  no longer be needed: the skill writes the style, Drive saves the file. That
  would make the setup much simpler, also for friends running their own copy.
  Check what would be lost first: the version check, cooklint before saving,
  and photos.

Tested in October 2026, for letting friends run their own copy: per-file
Drive access (the `drive.file` scope with Google's file picker) cannot be
used instead of full Drive access. It would avoid Google's review and a
Google Cloud project per person, but picking the recipe folder only gives
access to the folder itself, not to the files in it (0 of 158 recipes
visible). Files from the Cooklang phone app or Drive for desktop would never
show up, so the site keeps the full `drive` scope.

Covers what used to be planned here as import from a link, from social media
and from a photo in the browser: Claude reads those itself.

## Next

Mostly front end, quick wins, used every week.

- [x] **Cook mode.** Full screen, one step at a time, large text, with that
  step's ingredients and timers shown alongside. Swipe or tap to move on.
  Keeps the screen on by itself. *Crouton, Mela, Samsung Food, Cooklang.*
  Steps already know their ingredients, so this is mainly a new view.
- [x] **Share and print.** A share button between print and edit. On phones a
  menu: share link, copy ingredients (plain text bullets), share the whole
  recipe as plain text, each through the system share sheet. On bigger
  screens a card with the same options and a QR code to open the recipe on
  any phone. Links and text keep the current scale. Plus a print layout:
  one page, no top bar or side panel, ingredients beside the method, at the
  current scale. *Paprika, Mela, Mealie, NYT Cooking.*
- [ ] **Link previews.** When Jens sends a recipe link in a chat ("how do
  you make the pancakes?"), the chat shows the recipe's photo, title and
  time instead of a bare address. Needs a small page per recipe from
  build.py with the preview tags, which opens the recipe in the app, since
  `#/r/...` never reaches the server. Links from Share use these pages.
- [ ] **One-time swaps.** When adding a recipe to the shopping list or the
  plan, leave out or replace an ingredient or a whole component (a
  `== Section ==` chapter): the mash replaced by frozen fries, the crust by
  a bought one, chicken stock by vegetable stock. A component can be
  replaced by another recipe from the collection or a plain item. The swap
  only holds for that list or plan entry; the recipe itself never changes.
  The shopping list, the plan card and cook mode follow it (skipped steps
  left out, the replacing recipe's steps added). On phones it sits in the
  Add to list sheet, where shopping is decided. Chapters in recipes should
  be components that can be made separately (see `ISSUES.md`), which the
  cooklang-recipe skill takes care of.
- [ ] **Cook mode people find.** Friends stay on the recipe page and never
  open cook mode: the button is one round icon among others, and on phones it
  is below the first screen. Make Cook the obvious next step, for example a
  labelled button pinned at the bottom on phones. Start with mockups of the
  recipe page on phone and desktop.
- [x] **Photos in steps.** Each step can have its own photo, shown in the
  method, large in cook mode and full screen with zoom. Files next to the
  recipe with Cooklang's step numbers (`spanakopita.3.2.jpg`: section 3,
  step 2). Added under Edit, Step photos; they follow their step when the
  recipe is edited, moved or deleted in the app. *Mela, Mealie, Crouton.*
- [ ] **Step photos through Claude.** `save_recipe` and `move_recipe` in the
  connector keep step photos with their step (today an edit through Claude
  that adds or removes a step leaves them on the old number), `set_photo`
  takes a step, and an import brings in the step photos of the recipe page
  when it lists them per step.
- [ ] **Plan V2.** A better meal plan, modelled on "Mijn Maaltijdplanner" in
  the Albert Heijn app: a cooking calendar for recipes, products and notes,
  planned straight from the recipe page, with the ingredients put on the
  shopping list in one tap. Today's plan has the same parts but feels like a
  timetable: tiny cards, rows of empty meals, and Saved above Today on phones.
  Start with mockups based on screenshots of the AH app, then replace the
  drawing (`planner-view.js`) and keep the data and sync (`plan.js`).
- [ ] **Plans through Claude.** Connector tools to read and change the plan
  (`read_plan`, `plan_recipe`, `move_meal`), so a saved import can go
  straight into Saved and "plan me five dinners from my collection,
  nothing over 45 minutes on weekdays" works from any chat.
- [ ] **Cooking log.** After cooking (the finish flow in cook mode, or Done
  on the plan), a quick rating and an optional note: what went well, what to
  change. The recipe page shows how often and when it was last cooked, the
  rating and the notes. A note can go straight to Claude as an edit ("I made
  the dal, too salty, do the tempering first"), and Claude can read the log
  through the connector. Stored in Drive as `config/log.json`, synced like
  the plan; only Jens sees it. Feeds "What to cook tonight".

## Then

The planning features, built the same way as the shopping list.

- [x] **Meal planner.** Save recipes you want to cook, put them on days if
  you like, shop it in one go and cook from Today. Signed in only; friends
  never see Plan. Design and mockups: the "Recipe planner" page
  (https://claude.ai/artifact/LPkwtHPAf7aphED45axHaM).
  *Mealime, Plan to Eat, Paprika, Samsung Food.*
  - **Saved.** Recipes to make some time, never shopped. A Save button on
    the recipe page puts a recipe straight in. "Cooking for" sets the
    default servings; a recipe can have its own (a filled bubble) and a
    note, with Reset. It leaves Saved when it is put on a day.
  - **Calendar.** Today to 3 days ahead, or to the last planned day; a ghost
    day adds one more. Breakfast, Lunch, Dinner and Snack with icons, empty
    ones only on hover or while dragging. A day folds away. The + on a day
    adds a recipe, an ingredient, a meal without a recipe or a note.
  - **Side panel** (a calendar and a basket toggle, P and L), full screen
    as a real week, and on phones a Plan tab with Saved over the calendar
    (Recipes, Plan, List, New). Drag cards and meals onto Saved, a meal,
    the shopping list or a bin; on phones hold to drag.
  - **Meals.** Servings, Also eat on (more days as one batch, cooked once
    or each day), move, back to Saved, remove. Alt drag copies on desktop.
  - **Cooking is ticked on purpose.** Only cook mode or Done count. A past
    day with an uncooked recipe stays in view with a warning.
  - **Shopping.** A check page with a range of days, one row per recipe with
    its days; cooked, bought, listed and meals without a recipe add nothing.
    Changing servings or removing a meal updates the list.
  - **Today** on top of the home page with Cook or Done.
  - **States.** Saved, planned, on the list, bought, cooked.
  - **Storage.** `config/plan.json` in Drive with the shopping list's
    offline queue. Moved recipes are followed, deleted ones say so.
- [ ] **Cook several recipes at once.** For a meal prep session or a dinner
  with sides: pick planned recipes and cook mode merges them into one run,
  ordered so long steps (oven, simmering, resting) start first and short ones
  fit in between, each step labelled with its recipe. Timers from all of them
  in one bar. *Samsung Food, Mealime.*
- [ ] **Reminder the day before.** A notification the evening before for
  steps that need time: marinate, soak, defrost, proof. Found from the
  planned recipes' steps and timers, or marked in the recipe. Needs a push
  notification from the Worker, since the site is closed by then.
- [ ] **Favourites and collections.** Hand-picked, ordered lists across
  folders, like "Weeknight", "Christmas" or "To try". Shown as a filter on
  the home page. *NYT Cooking (recipe box), Mealie and Paprika (cookbooks).*
  Stored in Drive as `config/collections.json`; public collections go into
  `recipes.json` at build time so friends see them too.
- [ ] **Search by ingredient.** "What can I make with leek and feta", with
  "without" for things to leave out. *Mealie, Samsung Food, Paprika.* The
  parsed recipes already list their ingredients.
- [ ] **What to cook tonight.** Help with the hardest part of cooking:
  picking something. A button on the home page gives one recipe, random but
  weighted, with a line on why it was picked and "Another one", Cook and
  Save. It weighs up the season (season tags, else in-season produce and
  how it is cooked: stews in winter, salads in summer), favourites not cooked
  in a while and nothing cooked in the last week or two (from the Cooking
  log, with its ratings), what is in Saved, and the day (quick on weeknights, a bigger
  project at the weekend). Within the current filters, else mains.
  *Paprika, Mela, Samsung Food.*

## Later

Useful, but lower priority.

- [ ] **Nutrition per serving.** Calories, protein, carbs and fat. Simplest:
  have Claude add it to the frontmatter at import time and show it.
  *Samsung Food, ReciMe, Mealie.*
- [ ] **Unit conversion on request.** A toggle for imported recipes in cups or
  °F. Units stay as written by default. *Paprika, Crouton.* The Cooklang
  parser can already convert.
- [ ] **Pantry stock.** What is actually in the house, used to skip shopping
  list items and for "what can I make now". *Samsung Food, Paprika.*
- [ ] **Shopping list extras.** Lists per store, adding items by voice, and
  sharing the list with someone else in the house. *Paprika, Samsung Food.*
- [ ] **Scale to what you have.** "I have 600 g chicken" scales the whole
  recipe to match. *Crouton, Paprika.*
- [ ] **Timers that survive.** Keep running across pages and restarts, with a
  notification when done.
- [ ] **Serve with.** Link a recipe to sides, sauces or dessert, and show a
  "make ahead" part.
- [ ] **Hands-free.** "Next step" and "start timer" by voice in cook mode.
  *Crouton, Samsung Food.*
- [ ] **Export.** All recipes as a zip, or a printable PDF cookbook.
  *Mealie, Paprika.*
- [ ] **Easier sharing with friends.** Send a recipe so it lands well on the
  other side: the `.cook` file with its photo (two files through the share
  sheet on phones, a zip on bigger screens) for friends who use Cooklang
  (link previews moved up to "Next"). Needs more groundwork first: how a
  friend gets the files into their own app.
- [ ] **Friends' favourites and notes.** Friends keep their own favourites in
  their browser, without editing rights. *NYT Cooking, Samsung Food.*
- [ ] **"I made this" notes from friends.** Comments on recipes, which needs a
  free backend. *NYT Cooking.*
- [ ] **Recipe helper.** "Make this vegetarian" or "what can I use instead of
  crème fraîche", with Claude behind a small backend.
  *Samsung Food, ReciMe.*
- [ ] **Cost per serving and drink pairing.** *Paprika, Samsung Food.*

## Someday: apps friends can set up themselves

Not planned yet, but the goal is an open source product, free to use and
never sold (see the top of this file). Claude and the cooklang-recipe skill
stay at the heart of it: every recipe goes through the skill, so a
collection stays clean and consistent, and each person brings their own
Claude. Jens's own setup (this site on GitHub Pages and the
Cloudflare connector) stays as it is. If the project should ever be
shareable, so friends run their own copy with their own recipes and their
own Claude, this is the plan. It came out of comparing a forked setup, a
hosted version for friends, per-file Drive access (tested, does not work:
see "Now") and self-hosting with Docker.

Independent apps, downloaded and updated from GitHub releases, no hosting,
no Google Cloud project per person. Each app points to a folder of `.cook`
files on the device, kept in sync by whatever the person already uses
(Drive for desktop, Autosync/Drivesync or FolderSync on Android, Dropbox),
like the Cooklang apps. Works offline and opens fast.

- [ ] **Desktop app.** This site packaged with Tauri, reading and writing the
  folder instead of Drive's API. The app builds the recipe index and
  thumbnails itself (today's build.py work). Updates itself from GitHub
  releases.
- [ ] **Local Claude connector.** The connector's tools (find, read, save,
  move, photo, cooklint) as a Claude Desktop extension that works on the
  folder: install, pick the folder, done. Works in Claude Desktop and Claude
  Code on that computer, not on Claude's phone app or claude.ai.
- [ ] **Shopping list on plain files.** Safe when two devices change it at
  once, for example one changes file per device that the app merges.
- [ ] **Android app.** Same code, with access to a folder kept in sync by a
  sync app.
- [ ] **Built-in Drive sync** (maybe). Only works without a full Drive scope
  if the app is the only one writing to the folder, since per-file access
  does not see files from other apps.
- [ ] **iPhone** (maybe never). iOS has no shared folder that a sync app keeps
  up to date for other apps.

Watch out for: unsigned apps warn on Windows and are blocked on Mac (Apple's
developer account is $99 a year), app store accounts cost money, and without
hosting there is no public page for friends unless the GitHub Pages publish
stays as an option.

## Already done

- [x] Search, folder browsing, filters and sort
- [x] Scaling that respects fixed quantities
- [x] Step timers with sound and notification
- [x] Tick off ingredients and equipment while cooking
- [x] Recipe references (recipes inside recipes)
- [x] Shopping list from recipes and parts, sorted by aisle, with pantry
  items, offline changes and sync between devices
- [x] Installable app that works offline
- [x] Dish photos, light and dark mode
- [x] Editor with live preview, lint, and paste from Claude
- [x] Import from a link, text or photo through `/import-recipe` on the laptop
