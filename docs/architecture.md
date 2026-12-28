# How the store is put together

A Next.js app with a Postgres database, private file storage, and a small Python service that measures CAD files.

## Folders

| Folder                 | What goes there                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/app`              | Pages and routes. Keep them thin.                                                                          |
| `src/features/<name>`  | A feature's components, actions and queries: `parts`, `configurator`, `pricing`, `cart`, `orders`, `admin` |
| `src/contracts`        | Types that cross a boundary: between features, into jsonb columns, or to the CAD reader                    |
| `src/db`               | Tables and starter data                                                                                    |
| `src/server`           | Sign-in, storage, email, the CAD reader client and settings. Server only.                                  |
| `src/components`       | Interface pieces used by more than one feature                                                             |
| `contracts/cad-reader` | The reader's JSON Schemas, rules and examples                                                              |
| `cad`                  | The Python CAD reader                                                                                      |

## Building a feature

- **Next.js 16** differs from older versions. Read `node_modules/next/dist/docs/` first.
- **Who is asking:** use `src/server/session.ts`. Filter every query by owner, in the query itself. A layout doesn't protect the actions beneath it, so call `requireAdmin()` in each admin query and action.
- **Visitors become guests** the first time they create something, through `getOrCreateOwnerId()`. A guest is a real user row. When they sign in, `src/server/guests.ts` moves their data to the account. Start all of a drop's uploads in one request: parallel first requests would each make a separate guest. A new table with an owner must be added there.
- **Input:** parse it with Zod in every action and route.
- **Settings:** read them with `env()`, never `process.env`, and add new ones to `.env.example`.
- **Tables:** change `src/db/schema`, then run `pnpm db:generate`. Migrations are numbered, so if two branches both add one, delete yours after merging and generate it again. Never edit one that is already in `main`.

## Files

Files never pass through the app. `startUpload()` in `src/server/files.ts` returns a signed URL and headers, the browser PUTs the file there, and `confirmUpload()` checks that it arrived. `downloadUrl()` gives a link that works for 15 minutes; check that the person may see the file first.

SVG previews come from customer files. Show them with `<img>`, or clean them before putting them in the page.

## Parts

`uploading` → `analyzing` → `ready` or `failed`. `readCadFile()` never throws. A part whose analysis is `unsupported` is `ready`: the customer can ask for a custom quote. `failed` means the file couldn't be read.

## Prices

All the types are in `src/contracts/pricing.ts`.

- Customer prices are whole cents. Shop rates are dollars, often fractions of a cent. Round once, to the unit price.
- `margin` is a share of the selling price: price = cost ÷ (1 − margin).
- Rate cards don't change once active. Saving new rates makes a new card, and the latest `active_from` in the past is in force.
- A quote is one price for one part, configuration and quantity, and is never updated. Cart items and orders point at quotes, so a new rate card can't change a price someone has seen.
- `CostBreakdown` holds our costs and margin. Never send it, or a whole `quotes` row, to the browser.
- Material, size and bend limits are checked in the store, not in the CAD reader.

The pricing feature exports these from `@/features/pricing`, for the configurator and cart to call:

```ts
priceConfiguration(input: { partId: string; ownerId: string; configuration: PartConfiguration; quantity: number }): Promise<PriceResult>
saveQuote(input: /* the same */): Promise<{ quote: SavedQuote } | { issues: ConfigurationIssue[] }>
getPartOptions(input: { partId: string; ownerId: string }): Promise<PartOptions | null>
getActiveRateCard(): Promise<RateCard | null>
```

`saveQuote` works the price out again on the server. It never accepts one from the browser.

The sum itself is in `src/features/pricing/engine.ts` and the limits are in `rules.ts`:

- Sheet is charged for the rectangle around the flat part, tube for its length, both times the waste factor.
- Setup is charged once per line and spread over the quantity.
- The largest quantity discount reached comes off the selling price. If that lands below cost, the part goes to a custom quote.
- Unit prices round up to the cent.
- An issue is marked `fix` only when another material would really work. Otherwise it's `custom_quote`.

## Orders

Once an order is paid, remove its quotes from its owner's active cart, matching on `quote_id`. There is no link from order to cart, because signing in can merge a guest's cart into another.

An order copies the part's name, configuration and measurements into `order_items`. `order_events` is its history, and rows marked `visible_to_customer` make up the customer's status page. `orders.access_token` lets a guest open that page from an email, so treat it as a password.

Stripe can send an event twice. Insert its id into `stripe_events` first, in the same transaction as the work, and stop if it's already there.
