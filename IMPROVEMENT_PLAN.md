# Improvement plan, 2026-12-26

Audit of `main` at `f6d4391`. Evidence is a file and line, a measurement or a reproduction. "Reproduced" means seen in the running app (production build, local Convex backend with this repo's functions, a stand-in for Clerk sign-in).

## Baseline

| | |
|---|---|
| Tests, types, build | 675 of 675 pass, clean, passes |
| Lint | 0 errors, 5 warnings |
| `pnpm audit --prod` | no known vulnerabilities |
| Lighthouse mobile, signed out (perf / a11y / best practices / SEO) | home 94/100/100/100, recipe 98/100/100/100, about 100/100/100/100 |
| Home, signed out | LCP 2.0 s, TBT 170 ms, **CLS 0.109** |
| Page weight | home 628 KiB, recipe 492 KiB, about 471 KiB |
| axe (10 pages, phone light + desktop dark) | clean but for `label-content-name-mismatch` on the planner's day tabs |

Measured locally, so not comparable with production numbers.

## Results, 2026-12-26

All nine SHIP items are merged and live. Each was built on its own branch and graded by a separate reviewer.

| Item | PR | Grade |
|---|---|---|
| A recipe form | #60 | 9 |
| B planner | #65 | 9.25 |
| C cooking timer | #63 | 9.5 |
| D amounts and times | #64 | 7.4, then 8.8 |
| E home | #67 | 7.75, then 9 |
| F public profiles | #61 | 9.1 |
| G print, share the list | #62 | 9.5 |
| H first load | #66 | 9.4 |
| I photos | #68 | 9.2 |

| Production, signed out | Before | After |
|---|---|---|
| Home photos shown on a phone | 9 of 37 | 37 of 37 |
| Home CLS, phone / desktop | 0.109 / 0.053 | 0.0005 / 0.005 |
| Profile HTML | no heading, no recipe links | heading and 12 links |
| Unknown profile | 200 | 404 |
| Lighthouse mobile, home (one run each) | 80/100/96/100 | 84/100/96/100 |
| Tests | 675 | 836 |

Not tried in production: anything that needs an account (form, planner, cook mode, shopping list, search with ⌘K). Those were walked through in a local production build. No real phone was used.

## Constraint: Convex

The README allows production Convex changes only through a manual `npx convex deploy`, after the owner confirms. Vercel never deploys them. Everything that must change `convex/` is therefore deferred, however small. `lib/` code is used by both sides: the app gets it from Vercel at once, the Convex functions at their next deploy.

## SHIP, by impact against effort

Impact and effort are 1 to 5.

### A. The recipe form shows the right recipe (I4 E2, risk low)

- `/create` opened from `/create?edit=X` keeps X's fields under "Нова рецепта" (`app/create/page.tsx:502-526, 906-918`). Reproduced. Saving duplicates X, and going back can overwrite X with another recipe.
- A link shared into the app is hidden by an older import draft (`components/import/SmartImport.tsx:82-88`).
- Difficulty can't be cleared (`app/create/page.tsx:260`, `components/import/ReviewStep.tsx:533`).

Accept when: `/create` is empty after an edit page and Back shows X again; a shared link opens on its own step without silently losing the draft; difficulty has an empty choice that saves as none; the unsaved-changes guard still works.

### B. Scrolling on a planned meal scrolls (I4 E2, risk medium)

- On a phone, a swipe that starts on a meal drags it and the page doesn't move: `touch-none` and a 6 px `PointerSensor` (`app/meal-planner/page.tsx:134, 338-342, 429-440`). Reproduced. The move is silent, with no way back.
- The recipe picker queries before it is opened (`MealSelector.tsx:47-54`).
- axe: the day tabs' names don't contain their visible text.

Accept when: a swipe scrolls and moves nothing; press and hold still drags; mouse and keyboard drag as before; a move offers "Отмени"; no picker query until it opens; axe clean.

### C. A cooking timer you can't miss (I4 E2, risk low)

- The alarm sounds once for under 2 seconds (`components/cook/alarm.ts:16-35`, `timer-store.ts:68-79`), and a suspended audio context is never resumed.
- Reading aloud goes on after changing the step or leaving (`voice.ts:149-173`). Voice control restarts forever on errors that won't pass (`voice.ts:122-141`).

Accept when: the alarm repeats until dismissed or "+1 мин", with a cap; it stops everywhere when the timer is dealt with, in other tabs too; sound works after a reload once the page is touched; the voice stops on step change and on leaving; voice control gives up with a message after repeated failures.

### D. Amounts and times read correctly (I3 E2, risk medium)

- `1 и 1/2 ч.ч. брашно` doubled gives `2 и 1`, and "1 и половина" is misread (`lib/quantities.ts:110, 248`). `3,6%` and `1 000 г` are scaled as amounts (`:113`).
- `1 кофичка` doubled for the week gives `2 бр. кофички` (`lib/shopping-lines.ts:339-346`).
- "1:15 ч" makes a 15-hour timer (`lib/recipe-text.ts:18-24`).

Accept when: each case above has a test and the right result; every existing test passes unchanged.

### E. Home: no jump, tonight's dinner, lighter filters (I3 E2, risk low)

- The sign-in banner appears late and pushes the page: CLS 0.108 of the 0.109. Reproduced (`app/home-page.tsx`, `SignInBanner`).
- Tonight's planned dinner shows only if it is among the loaded recipes (`:411-413`).
- The time slider starts a query per step (`RecipeFilters.tsx:101`).
- "Вход" forgets the search, filters and portions (`navbar.tsx:112`, `home-page.tsx:771`).

Accept when: signed-out CLS is under 0.05, and a dismissed banner stays away; a planned dinner outside the first page is featured; one query per slider drag, keyboard included; signing in returns to the same address with its query.

### F. Public profiles readable without JavaScript (I3 E2, risk low)

- The server HTML has no heading and no recipe links (`app/profile/[userId]/page.tsx`). Reproduced.
- A failed lookup marks a real profile `noindex` (`layout.tsx:11-12`).

Accept when: the HTML has the name, bio and links to public recipes only; a missing profile gives 404; a failed lookup is not `noindex`; live updates still work.

### G. Print a recipe, send the list (I3 E2, risk low)

- Print styles exist (`app/globals.css:215`), but nothing in the app prints. An installed app has no browser menu.
- The shopping list can't be shared or copied.

Accept when: owners and visitors can print from the recipe page; the list menu sends what is still to buy as plain text, through the share sheet or the clipboard, offline too.

### H. Lighter first load, leftovers (I2 E2, risk low)

- The command palette loads on every page, for signed-out visitors too (`app/layout.tsx:14`, `GlobalCommandPalette.tsx:6`).
- "За кухнята" asks signed-in people to sign in (`app/about/page.tsx:101-110`). The heart's ping ignores reduced motion (`like-button.tsx:43`). Five unused starter SVGs in `public/`. `web-share` in the Permissions-Policy header logs a console warning in Chrome.

Accept when: signed-out pages don't download the palette, ⌘K and the button work on the first press; less JavaScript on `/about`; the rest is gone.

### I. Recipe photos show up in production again (I5 E1, risk low)

Found while taking the production baseline. `/_next/image` answers `402 OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED` for every size that isn't cached: Vercel's image optimization quota is used up. On a phone (390 px, 2.6x) 25 of 32 photo requests failed, on a desktop 1 of 17, and each failed photo becomes the letter placeholder. The originals answer 200 (44 to 401 KB, one of 2.7 MB, in a sample of eight).

- `RecipePhoto`: when the optimized photo fails, load the original once; the letter stays for when that fails too. The last cook mode step uses the same.
- `next.config.ts`: keep optimized photos longer (the addresses in Convex storage never change content) and make fewer sizes, so the quota lasts.

Accept when: with `/_next/image` answering 402, the home and recipe pages show every photo, also when the failure comes before the page is interactive; with the original failing too, the letter shows, with no request loop; with a working optimizer, nothing changes. Raising the quota stays an owner decision (see DEFER).

## DEFER

### Needs a Convex deploy (owner confirms)

| # | Finding | I | E | Risk |
|---|---|---|---|---|
| 1 | Pantry search, auto-plan and filtered browsing need a limit on how much they read (details with the owner) | 4 | 2 | med |
| 2 | Pantry search gets slow as the number of recipes grows (details with the owner) | 4 | 2 | low |
| 3 | Import should cap how much text goes to the AI (details with the owner) | 3 | 1 | low |
| 4 | Pages not in UTF-8 import as garbage (`importRecipe.ts:520`) | 3 | 2 | low |
| 5 | Import silently cuts at 60 ingredients, 40 steps and 500 characters of description, under the app's own limits (`importRecipe.ts:416, 508, 665`) | 3 | 1 | low |
| 6 | Import's time limit has a gap (details with the owner) | 3 | 1 | low |
| 7 | "1,250 kcal" is read as 1, kJ as kcal (`importRecipe.ts:196`) | 2 | 1 | low |
| 8 | Search hides private recipes of someone with 20 better public matches (`recipes.ts:532`) | 2 | 1 | low |
| 9 | "The later tick wins" fails when the state already matches (`shoppingList.ts:500`) | 2 | 1 | low |
| 10 | One odd item from the AI discards the whole plan (`ai.ts:113, 214`) | 2 | 1 | low |
| 11 | A short link is credited as the source (`importRecipe.ts:69, 525`) | 2 | 1 | low |
| 12 | Some reads have no upper limit (details with the owner) | 2 | 2 | med |
| 13 | A missing Gemini key shows an English message with its name (`gemini.ts:66`) | 1 | 1 | low |
| 14 | Profiles in the sitemap | 2 | 2 | low |

### Product decisions or bigger changes

| # | Finding | I | E | Risk |
|---|---|---|---|---|
| 15 | An unsaved new recipe is lost if the phone drops the tab (`app/create/page.tsx:575`): where drafts live and for how long | 3 | 3 | med |
| 16 | No sorting (needs indexes, a schema change) | 3 | 3 | med |
| 17 | "В списъка" adds everything, with no way to skip what's at home (changes a core flow) | 3 | 3 | med |
| 18 | "До 30 минути" also shows recipes with no time (`convex/recipes.ts` ~485): intended? | 2 | 1 | low |
| 19 | Major versions: Clerk 7, `@hookform/resolvers` 7 and others | 2 | 3 | med |
| 20 | X in cook mode may bounce after signing in on the way (`CookMode.tsx:586`). Suspected, not reproduced | 2 | 1 | low |
| 21 | Vercel's image optimization quota is used up. With item I photos still show, but phones download originals: 4.6 MB for the whole home page instead of 0.3 MB before. Raise the plan, or store a small copy at upload (a schema change) | 4 | 1 to 3 | low |
| 22 | Share images of recipes with a WebP photo need the same optimizer, so they come without the photo (`lib/og-photo.ts`) | 2 | 1 | low |
| 23 | Signing in from "Планирай" and from the recipe page forgets the chosen number of people (`PlanRecipeButton.tsx`, `RecipeDetailClient.tsx`) | 2 | 1 | low |
