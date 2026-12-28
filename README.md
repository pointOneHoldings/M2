# M2

An online store for custom metal parts: upload a CAD file, see an instant price, and order. "M2" is a working title, set in `src/lib/site.ts`.

## Run it

You need Node 22, pnpm and Postgres.

```sh
pnpm install
cp .env.example .env.local
docker compose up -d --wait  # or use your own Postgres and change DATABASE_URL
pnpm db:setup                # tables and a starter catalog with made-up rates
pnpm dev                     # http://localhost:3000
```

Nothing else needs an account. Files go to `.data/files`, emails to `.data/outbox`, and CAD measurements come from samples until `CAD_READER_URL` points at the Python reader.

To open `/admin`, sign up in the store and run `pnpm admin:grant you@example.com`. Then choose a new password with **Forgot password**; the email lands in `.data/outbox`.

## Check it

```sh
pnpm check       # formatting, lint, types, contracts and tests
pnpm test:e2e    # the built store in a real browser
```

A production build refuses to start on the local stand-ins. To try one yourself, set `ALLOW_STAND_INS=true`.

Tests wipe and rebuild their own databases, `m2_test` and `m2_e2e`.

## Learn more

- [How the store is put together](docs/architecture.md)
- [The CAD reader contract](contracts/cad-reader/README.md)
- [What a real deployment needs](docs/deploying.md)
