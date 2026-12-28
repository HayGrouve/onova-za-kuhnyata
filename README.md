# Онова за кухнята

A Bulgarian cookbook at [kuhnyata.onovaza.com](https://kuhnyata.onovaza.com): write recipes or import them from a link, a photo or text, find one by what's in the fridge, cook step by step with timers, plan the week and shop for it from a list that works without a connection. One of the apps of онова за, with a shared account.

Next.js (App Router), Convex, Clerk, shadcn/ui and Tailwind, on Vercel. Gemini does the AI parts.

```bash
pnpm install
vercel env pull .env.local --environment=development
pnpm dev        # http://localhost:3000
pnpm test && pnpm typecheck && pnpm lint
```

## Environments and Convex

| Where | Convex deployment | Clerk instance |
| --- | --- | --- |
| Production (kuhnyata.onovaza.com) | `descriptive-snail-667` (prod) | онова за production (`clerk.onovaza.com`) |
| Vercel previews | `hearty-kookabura-538` (dev) | онова за development (`fancy-bobcat-6703`) |
| Local dev | `hearty-kookabura-538` (dev) | онова за development (`fancy-bobcat-6703`) |

- Vercel's `NEXT_PUBLIC_CONVEX_URL` has one value for Production and another for Preview and Development, so previews and local dev never read or write production data.
- Vercel's `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are split the same way: Preview and Development hold the онова за **dev** instance keys (`pk_live_` does not work on `*.vercel.app`), Production keeps its own. Each Convex deployment trusts its Clerk instance through `CLERK_JWT_ISSUER_DOMAIN`: dev has `https://fancy-bobcat-6703.clerk.accounts.dev`.
- Signed out, a protected page sends you to the dev Account Portal (`fancy-bobcat-6703.accounts.dev`), which says "онова за" and brings you back.
- Local setup: `vercel env pull .env.local --environment=development`, then keep `CONVEX_DEPLOYMENT=dev:hearty-kookabura-538` in `.env.local` (`npx convex dev` uses it). There is no `.env`; never commit `.env*` files.
- Push functions to dev with `npx convex dev --once`. The Vercel build runs `next build` only, so it never deploys Convex functions.
- Production Convex changes only through `npx convex deploy`, run from the PR head right before its merge, and only after the owner confirms.
- `NEXT_PUBLIC_SITE_URL` sets `metadataBase` (`lib/site-url.ts`), also used by the sitemap and canonical links. In Production it is `https://kuhnyata.onovaza.com`; without it the site uses Vercel's production domain, and localhost in dev. `armyant.app`, the old address, redirects there.
- UI copy is Bulgarian (informal "ти", no em or en dashes; `lib/copy.test.ts` checks the dashes). Difficulty, tags, aisles, meal types and days stay English keys in the data; `lib/labels.ts` holds their Bulgarian labels.
- `node scripts/og-image.mjs "$PWD"` re-renders the images with words on them (`app/opengraph-image.png`, `public/mission.png`).
- `POST /clerk/webhook` (`convex/http.ts`) erases a person on Clerk's `user.deleted`. It answers 503 until `CLERK_WEBHOOK_SIGNING_SECRET` is set on the Convex deployment.
- Dev data comes from the dev seed (`convex/devSeed.ts`), keyed by a Clerk user id and refused on any deployment but dev. Sign in once as a Clerk test user of the онова за dev instance (a `+clerk_test` email, code 424242; `clerk users create --app <онова за app> --instance dev --email you+clerk_test@example.com`), then: `npx convex run devSeed:seedTestUser '{"userId":"user_..."}'`.

### Working without the shared dev deployment

`CONVEX_AGENT_MODE=anonymous npx convex dev` runs a Convex backend on your own machine and writes its address to `.env.local`. Take `CONVEX_DEPLOYMENT` and the `NEXT_PUBLIC_CONVEX_*` values out of `.env.local` first (keep a copy), and run it with Node 24 or older: it refuses "use node" actions on newer ones. Set `CLERK_JWT_ISSUER_DOMAIN` and `GEMINI_API_KEY` with `npx convex env set`.

## AI calls

Every Gemini call counts against three limits in `convex/rateLimit.ts`:

- 40 an hour per person for what they ask for (import, meal plan, "Подреди"). Reading a saved recipe's ingredients in the background has its own 30 an hour.
- 60 a day per person, everything included.
- 500 a day for the whole app, so the bill has a ceiling. Set `AI_DAILY_LIMIT` on the Convex deployment to change it.

"Изтрий данните" keeps a person's counters, so it can't be used to start over; deleting the Акаунт erases them. The app's own counter stays either way. The shopping list finds aisles by itself (`convex/categories.ts`) and asks AI only about products it doesn't know, 40 a call.

## Offline shopping list

- Every change to the list is stored on the device first (`lib/offline-list.ts`) and sent when there is a connection (`lib/offline-sender.ts`, `shoppingList.sync`). Sending the same change twice does nothing the second time. When two devices tick the same thing, the later tick wins.
- A deleted item stays deleted: `removedItems` remembers its device id for 30 days, so a phone that repeats an old change doesn't bring it back. It also remembers what was bought for the plan, so shopping for the week again doesn't ask for it before its meal has passed.
- A change the server keeps failing on doesn't hold up the others. After four tries it is dropped, with a message, but only if the server refuses what is in it, or keeps failing it after saving another change of the same kind. When everything fails, everything waits, and the list says so.
- `public/sw.js` keeps one page, `/shopping-list`, which has no personal data in its HTML, and the files it needs. It never touches Clerk, Convex or any other page's content. It is registered only in production builds, with the build in its address, so every deployment replaces it.
- Signing out or switching accounts erases the saved list from the device.

## Unsaved recipes

- What is typed in a new recipe or an edit is kept in `localStorage` for 7 days after the last change (`lib/recipe-drafts.ts`, `hooks/use-recipe-draft.ts`) and is back in the form the next time, with a line that says so and a way to start over. If the recipe was saved again meanwhile, it asks first.
- Photos aren't kept, they are too big for `localStorage`; the line says to add the photo again. When the storage is full or blocked, nothing is kept and the form works as before.
- A draft belongs to the person who wrote it. Saving, discarding, signing out, switching accounts and "Изтрий данните" erase it. So does a session that ends by itself, once a page opens signed out.
- A save whose answer got lost leaves the draft, and the line says that the recipe may be there. Sending it again unchanged, with the same photo, finds the saved recipe; changed, or with another photo, it becomes a recipe of its own. `create` never writes over a recipe (`savedBefore` in `convex/recipes.ts`, `lib/draft-id.ts`). An import under review says the same; it is kept only until its tab is closed.
- Two tabs don't share a draft: the one that has it open holds a lock (`navigator.locks`).

## Reading many recipes

- A Convex function has a limit on how much it reads, and a recipe can be long. The search by products and the meal plan choose from the caller's own recipes and a fair share of everybody's public ones (`recipesToChooseFrom` in `convex/feed.ts`). Long recipes are marked `isLarge` and are read separately.
- New and edited recipes get the mark by themselves. For the ones from before it, run `npx convex run recipes:markLargeRecipes` once (`--prod` for production). It goes in small steps, can be run again at any time, and logs "done". Everything works before it too, only the choice can be smaller.
- Search results and favourites read whole recipes, so their pages are shorter than the feed's (`FULL_RECIPES_PAGE` in `convex/recipes.ts`), and `components/RecipeFeed.tsx` asks for the next one by itself.
- After a problem, the app can be rolled back alone. Functions can go back too, but not to a schema without `recipes.isLarge` once a recipe has the mark: Convex refuses to deploy it. Keep that field in what you deploy.
- A big account's export comes in parts: `exportMyData` says what is left and `lib/export-data.ts` asks `exportMyDataPage` for it.
- An app version can meet older or newer functions, because Vercel and Convex deploy separately. The app may use something new only after an answer shows that it is there.

## Without a connection

Everything else needs a connection. Convex keeps a change made offline in memory without a word, so writes go through `useOnlineMutation` and `useOnlineAction` (`hooks/use-online.ts`), which refuse with "Няма връзка" instead, and pages say it with `OfflineNotice`.

A lost connection doesn't sign anybody out. Clerk has no token to give offline, and Convex would take that for a sign-out until the next reload, so `lib/session-token.ts` waits and tries again for as long as Clerk has the session. That's why the provider is `ConvexProviderWithAuth` and not `ConvexProviderWithClerk`.

## Sizes for fingers

The controls in `components/ui` are at least 44px high on phones and touch screens (the `touch:` variant in `app/globals.css`) and compact with a mouse. Don't set a phone height where a control is used. A small mark that must stay small gets `tap-area`, which enlarges only where it can be pressed.
