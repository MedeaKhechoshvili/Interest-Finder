# Run InterestFinder with Docker

From the repository root, run:

```bash
docker compose up --build -d --wait
```

Open [http://localhost](http://localhost) and create an account. Compose starts
the frontend, backend, four local catalog providers, and PostgreSQL. You do not
need a local Python, Node.js, PostgreSQL, `.env` file, or provider API keys.
Only the frontend port, `80`, is published to localhost.

The app creates its tables in a fresh PostgreSQL database on first start. The
database and the backend's generated JWT signing secret and password pepper are
stored in named volumes. For a real deployment, set `PASSWORD_PEPPER` in the
environment so the pepper is not stored next to the database. Stop the app with `docker compose down`. To also delete the local data
and start fresh, use `docker compose down -v`.

For a backend you run outside Docker, change only `DATABASE_URL` to select
PostgreSQL. For example, with an existing PostgreSQL server listening locally:

```dotenv
DATABASE_URL=postgresql+psycopg://username:password@127.0.0.1:5432/interestfinder
```

Run `uv sync --locked` after pulling these changes to install the PostgreSQL
driver. Your existing SQLite data stays in its original file. This setup starts
a clean PostgreSQL database.
