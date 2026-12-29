# Recipes Worker

A small Cloudflare Worker (free plan) next to the static site. It keeps the
site signed in to Google (sign in once per device and it never runs out), and
it is the recipes connector for Claude: any Claude chat, on the phone or the
laptop, can find, read, save and move recipes in the Drive folder.

How it works is described at the top of `src/index.js`. The site uses it when
`authUrl` is set (repo variable `AUTH_URL`, or `authUrl` in `local.json`);
without it, the site signs in with Google for an hour at a time as before.

## Setup (once)

1. **Cloudflare.** Make a free account at dash.cloudflare.com. Then, in this
   folder:

   ```
   npm install
   npx wrangler login
   npx wrangler deploy
   ```

   The deploy creates the `AUTH` storage and prints the Worker's address,
   `https://recipes-connector.<your subdomain>.workers.dev`.

2. **Google Cloud**, in the project that holds the site's sign-in
   (Google Auth Platform, or APIs & Services):
   - Clients: open the site's web client and add the redirect URI
     `https://recipes-connector.<your subdomain>.workers.dev/auth/callback`.
     Copy its client secret, or add a new one.
   - Audience: set the publishing status to **In production**. In Testing,
     Google ends the sign-in after 7 days. Google shows an "unverified app"
     warning when you sign in; continue past it, it is your own app.

**Letting friends sign in.** Share the recipes folder in Google Drive with
their Google account as an **Editor**. That is all: at sign-in the Worker asks
Drive whether the account can edit the folder (the owner in `ALLOWED_EMAILS`
always can). Remove them from the folder's sharing and they can no longer
sign in or change anything. View-only sharing is not enough.

3. **Secrets.** In this folder:

   ```
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

   (paste the client secret), and a random key to encrypt Google's key with:

   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))" | npx wrangler secret put TOKEN_KEY
   ```

   Changing `TOKEN_KEY` later signs every device out.

4. **The site.** Add the repo variable `AUTH_URL` (Settings, Secrets and
   variables, Actions, Variables) with the Worker's address, and the same as
   `"authUrl"` in `local.json`. Then sign in once on each device.

5. **Publish after a save** (optional). Lets the Worker start the publish
   workflow, so friends see a change within minutes. On GitHub: Settings,
   Developer settings, Fine-grained tokens, Generate new token. Repository
   access: only `recipes`. Permissions: Actions, read and write. Then:

   ```
   npx wrangler secret put GITHUB_TOKEN
   ```

   The token runs out on the date you pick. After that saving still works,
   but friends wait for GitHub's own schedule until you put in a new one.

## Connect Claude

In claude.ai: Settings, Connectors, Add custom connector. Name `Recipes`,
URL `https://recipes-connector.recipes-connector.workers.dev/mcp`. Connect:
Allow, then Google. The phone app picks it up from the account.

Tools: `list_folders`, `find_recipes`, `read_recipe`, `save_recipe` (new
recipes and edits in place; refused when the recipe changed since Claude read
it, or when it fails the house style of `tools/cooklint.py`, whose rules
`src/lint.js` ports; step photos follow their step), `move_recipe` (the
photos move along), `set_photo`
(from a recipe page or image link: its recipe data, then og:image, at most
1600 px and under 1 MB, resized with Cloudflare's Images binding, free up to
5,000 a month; with a step it adds, replaces or removes that step's photo),
`page_photos` (the photo per step on a recipe page). The laptop's `/import-recipe` uses these same tools. No delete;
a removed step photo goes to Drive's trash.
The connector's instructions tell Claude to use the cooklang-recipe skill.

## Day to day

- Deploy changes: `npx wrangler deploy` in this folder.
- Logs: `npx wrangler tail`.
- Sign out a lost phone: "Sign out all devices" in the site's account menu.
  Within about a minute no device gets new Google keys; one it already has
  works for up to an hour. Claude stays connected. For one device only,
  remove its pass:
  `npx wrangler kv key list --binding AUTH --remote` shows the `device:` keys
  (the value has the email and when it was made); delete one with
  `npx wrangler kv key delete --binding AUTH --remote "device:..."`.
  A pass runs out by itself after 180 days without use.
  To end everything at once, Claude too, remove the app in your Google account's
  third-party access page.
- Tests: `npm test` in this folder, before every deploy. It starts a fake
  Google, Drive and recipe website (`test/fake-google.mjs`) and the Worker
  with `wrangler dev` pointed at them, runs `test/signin.test.mjs` (the
  site's sign-in) and `test/connector.test.mjs` (Claude connecting and every
  tool), and stops it all again. It reads `tools/cooklint.py` from the synced
  folder (`recipesDir` in `../local.json`), or the copy in
  `../tests/fixtures/recipes/tools/` where there is none (CI), and never
  writes to Drive.
- On Windows, stopping `wrangler dev` by hand can leave its `workerd`
  processes running on the port; stop the whole process tree.
