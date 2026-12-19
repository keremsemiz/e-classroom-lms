# E-Classroom

A multilingual learning and school management application by SMZ Education.

## Development

Use Node.js 24 and npm. Start in a fresh checkout with a new local database and synthetic identities.

```sh
npm ci --ignore-scripts
export DATABASE_URL=file:./local.db
npm run db:migrate
npm run db:local
npm run dev
```

Choose a synthetic login ending in `@example.invalid` at the private terminal prompt. Open [account activation](http://127.0.0.1:3000/activate) and use the login and one-time code to set your password.

## Verification

Run `npm run check`, `npm run build` and `npm test` with Google Chrome installed. The suite creates an isolated temporary database.

## Deployment

Deploy with the Next.js preset. Use separate database credentials for each environment. Keep secrets, databases, and internal operating documents out of the repository. Follow the private operator runbook for migration and account activation before a production rollout.
