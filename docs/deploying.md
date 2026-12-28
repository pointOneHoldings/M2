# What a real deployment needs

A production build refuses to run until these are set, so a stand-in can't reach customers by accident. Never set `ALLOW_STAND_INS` on a deployment.

| Setting                                                               | Where it comes from                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `APP_URL`                                                             | The store's https address                                                             |
| `DATABASE_URL`                                                        | A hosted Postgres, such as Neon. Use its pooled address.                              |
| `AUTH_SECRET`                                                         | `openssl rand -base64 32`                                                             |
| `STORAGE_DRIVER=vercel-blob`                                          | A Vercel Blob store with **private** access, connected to the project                 |
| `CAD_READER_URL`, `CAD_READER_SECRET`                                 | The deployed Python reader and a secret shared with it                                |
| `EMAIL_DRIVER=resend`, `EMAIL_FROM`, `RESEND_API_KEY`                 | A Resend account with the sending domain verified                                     |
| `PAYMENT_DRIVER=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | A Stripe account, with a webhook to `/api/stripe/webhook`                             |
| `STRIPE_TAX`                                                          | `on` once Stripe Tax has your registrations, or `off` to charge no sales tax          |
| `SHOP_EMAIL`                                                          | Where the shop receives jobs. Optional: without it, an admin passes each job sheet on |
| `SUPPORT_EMAIL`                                                       | An address you read. Customers and the shop write to it                               |
| `CRON_SECRET`                                                         | `openssl rand -base64 32`                                                             |

Before each release, run `pnpm db:migrate:production` with the production settings in the environment. It ignores `.env.local`, checks the settings and stops if one is missing. A serverless host may only start the server on the first request, so also check that `/api/health` answers `ok` before sending customers to a new release. Run `pnpm db:seed` once, then replace every rate and clear the placeholder box on the rates page. The starter rates are made up, so until then a deployment sends every part to a custom quote instead of pricing it.

Vercel Blob and Resend haven't been tried with real accounts yet. Upload, preview and reset a password on the first deployment before relying on them.

The Stripe webhook needs these events: `checkout.session.completed`, `checkout.session.expired`, `charge.refunded` and `refund.failed`. Try a test-mode order and a refund first. The requests were only checked against Stripe's mock server.

`vercel.json` calls `/api/cron/order-emails` every five minutes, to try failed order emails again. Vercel sends `CRON_SECRET` with it. A cron that frequent needs a paid Vercel plan. Another host needs its own scheduler that sends `Authorization: Bearer <CRON_SECRET>`.

## Before launch

- Limit how many files and how much reader time one visitor can use. Uploads are open to guests.
- Delete abandoned uploads, and guests who never came back.
