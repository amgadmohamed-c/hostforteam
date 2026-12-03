# Fantasy El Regala — backend

NestJS + TypeScript (strict) + Prisma + PostgreSQL. See `docs/ARCHITECTURE.md`.

```bash
cp .env.example .env   # dev secrets included; production rejects the dev-only- placeholders
docker compose up -d db
npm install
npx prisma generate
npx prisma migrate dev --name init
npx prisma migrate dev --create-only --name integrity   # paste prisma/sql/integrity.sql, then re-run migrate dev
npm test            # unit + wiring smoke tests (no DB needed)
npm run start:dev   # http://localhost:3000/api/docs
```
