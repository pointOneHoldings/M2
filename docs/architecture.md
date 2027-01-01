# How the store is put together

A Next.js app with a Postgres database, private file storage, and a small Python service that measures CAD files.

## Folders

| Folder                 | What goes there                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app`              | Pages and routes. Keep them thin.                                                                                                                                                          |
| `src/features/<name>`  | A feature's components, actions and queries: `parts`, `configurator`, `pricing`, `custom-quotes`, `cart`, `orders`, `admin`                                                                |
| `src/contracts`        | Types that cross a boundary: between features, into jsonb columns, or to the CAD reader                                                                                                    |
| `src/db`               | Tables and starter data                                                                                                                                                                    |
| `src/server`           | Sign-in, storage, email, the CAD reader client and settings. Server only.                                                                                                                  |
| `src/components`       | Interface pieces used by more than one feature                                                                                                                                             |
| `src/components/ui`    | shadcn/ui components on the Vercel UI SDK (`@ui-sdk/react`). Build new screens from these and `form-fields.tsx`. They have our own changes, so never overwrite one with the shadcn command |
| `contracts/cad-reader` | The reader's JSON Schemas, rules and examples                                                                                                                                              |
| `cad`                  | The Python CAD reader                                                                                                                                                                      |

## Building a feature

- **Next.js 16** differs from older versions. Read `node_modules/next/dist/docs/` first.
- **Who is asking:** use `src/server/session.ts`. Filter every query by owner, in the query itself. A layout doesn't protect the actions beneath it, so call `requireAdmin()` in each admin page and action, before any admin query.
- **Visitors become guests** the first time they create something, through `getOrCreateOwnerId()`. A guest is a real user row. When they sign in, `src/server/guests.ts` moves their data to the account. Start all of a drop's uploads in one request: a new visitor's parallel requests would each make a separate guest. A new table with an owner must be added there.
- **Input:** parse it with Zod in every action and route.
- **Settings:** read them with `env()`, never `process.env`, and add new ones to `.env.example`.
- **Tables:** change `src/db/schema`, then run `pnpm db:generate`. Migrations are numbered, so if two branches both add one, delete yours after merging and generate it again, then recreate your local database. Never edit one that is already in `main`.

## Files

Uploads never pass through the app. `startUpload()` in `src/server/files.ts` returns a signed URL and headers, the browser PUTs the file there, and `confirmUpload()` checks that it arrived. `downloadUrl()` gives a link that works for 15 minutes; check that the person may see the file first.

SVG previews come from customer files. Show them with `<img>`, or clean them before putting them in the page.

## Parts

`uploading` → `analyzing` → `ready` or `failed`. `readCadFile()` never throws. A part whose analysis is `unsupported` is `ready`: the customer can ask for a custom quote. `failed` means the file couldn't be read. If trying again won't help, the customer can ask for a custom quote here too, and that quote has no measurements.

Reading takes up to a minute, and a guest can sign in meanwhile, which changes the part's owner. Check the owner when the work starts, then save the result by part id alone, and confirm its previews with `confirmPreview()`.

## Prices

All the types are in `src/contracts/pricing.ts`.

- Customer prices are whole cents. Shop rates are dollars, often fractions of a cent. Round once, to the unit price.
- `margin` is a share of the selling price: price = cost ÷ (1 − margin).
- Rate cards don't change once active. Saving new rates makes a new card, and the latest `active_from` in the past is in force.
- A quote is one price for one part, configuration and quantity, and is never updated. Cart items and orders point at quotes, so a new rate card can't change a price someone has seen.
- A quote keeps the measurements it priced, and an order copies from the quote. A part's units can't be corrected once it has a quote, because an old quote in a saved cart or another tab would then be for the wrong size. The customer uploads the file again instead.
- Our costs and margin live in `quote_costs` and the rate tables. Never send either to the browser.
- A part the store can't price gets a `custom` configuration: a plain description that an admin writes.
- Material, size and bend limits are checked in the store, not in the CAD reader.

## What features give each other

A feature exports what others may use from `src/features/<name>/index.ts`, and its server actions from `actions.ts`. In the browser, features may also use the files that `parts/index.ts` names, and `custom-quotes/request-action.ts`. Features import nothing else from each other; pages in `src/app` put a feature's own pieces together. The code there is the agreement, so the type checker catches a mismatch.

| Feature         | Gives                                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pricing`       | A price for a configuration, saving a quote (it works the price out again, never trusting the browser), and the rate card in force. That card holds the margin, so it stays on the server. |
| `parts`         | A part, if it belongs to the person asking                                                                                                                                                 |
| `custom-quotes` | Asking for a custom quote, the admin's answers, and telling the admins about a saved request                                                                                               |
| `cart`          | Putting a part or an answered custom quote in the visitor's cart, and reading a cart line so it can be edited                                                                              |

Answering a custom quote saves a `quotes` row with `source: "custom"` directly, because `saveQuote` only knows the rates.

The sum itself is in `src/features/pricing/engine.ts` and the limits are in `rules.ts`:

- Sheet is charged for the rectangle around the flat part, tube for its length, both times the waste factor.
- Setup is charged once per line and spread over the quantity.
- The largest quantity discount reached comes off the selling price. That comes out of the margin. A price below cost goes to a custom quote, and the admin refuses a discount larger than the margin.
- Unit prices round up to the cent.
- A bend has to be within the sheet's angle, radius and length limits. Its flanges and the cutouts near it need enough flat metal for the die. When the reader leaves those out, the part goes to a custom quote.
- An issue is marked `fix` only when another material would really work. Otherwise it's `custom_quote`.

## Orders

- **Shipping** belongs to the cart feature. It uses the quote's `unitWeightLb` and `unitSizeIn` with the active card's `shipping_rates`. Each part counts at its real or its size-based weight, whichever is more, and boxes are filled up to the weight limit. A cart that doesn't fit gets a freight message instead of checkout.
- **Agreed shipping:** a part over every method's limits goes to a custom quote. Its answer carries the freight in `shippingCents`: checkout adds that amount and leaves the item out of the rate table.
- **Minimum order:** checkout stays closed until the subtotal reaches `minOrderCents`, and the cart says how much is missing.
- **Review** comes after payment. An order at or above `reviewOrderCents` becomes `in_review` instead of `paid`, and an admin releases or refunds it.

Once an order is paid, remove its quotes from its owner's active cart, matching on `quote_id`. There is no link from order to cart, because signing in can merge a guest's cart into another.

An order copies the part's name, configuration and measurements into `order_items`. `order_events` is its history, and rows marked `visible_to_customer` make up the customer's status page. `orders.access_token` lets a guest open that page from an email, so treat it as a password.

The code is in `src/features/orders`. `lifecycle.ts` holds every status change, `payments.ts` the money, `stripe.ts` the calls to Stripe, `jobs.ts` the hand-off to the shop, and `outbox.ts` the sending of emails.

Paying sends the customer an email and the shop a link to a job sheet at `/jobs/<token>`. The sheet has files, choices and the shipping address, and never prices. The shop enters the tracking number there. File downloads on the sheet pass through the app, so that the shop gets each file under its own name.

A status change saves its emails to `order_emails` in the same transaction, and `deliverEmails()` sends them afterwards. A failed one is tried again for a day, by any later order change and every five minutes by `/api/cron/order-emails`. The admin pages show what wasn't sent.

Stripe can send an event twice, or before the one it depends on. Every handler checks what was already done, so a repeat changes nothing, and throwing makes Stripe send it again later.

A customer has at most one unpaid order. Checking out again closes the last one, and a payment for a closed one is held for review.
