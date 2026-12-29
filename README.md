# URC AMC Support Ticketing

React + Node.js + PostgreSQL + Flowable (all via Docker).

- **Flowable** runs only the ticket workflow (`flowable/urc-ticket.bpmn20.xml`): URC-code check, triage, work, 24h idle/no-code timers.
- **Postgres (`urc` db)** holds users, roles, hierarchy (`users.parent_id`), zones, URC codes, tickets, alerts. Flowable uses its own `flowable` db on the same server.
- **Node API** receives email (IMAP poll), creates tickets, starts/completes Flowable tasks, sends customer emails, exposes the REST API.

## Run
    docker compose up --build
- App: http://localhost:5173  (login `admin@urc.local` / `Admin@123`)
- Flowable REST: http://localhost:8081/flowable-rest/service (rest-admin / test)
- Outgoing mail viewer (MailHog): http://localhost:8025

## Try it without a mailbox
1. Log in, go to *Users and codes*, create a Manager HO, an RM (zone) and a TSE; add URC code `22` to the TSE.
2. Simulate an email:
   curl -X POST localhost:4000/api/dev/simulate-email -H 'Content-Type: application/json' -d '{"from":"c@x.com","subject":"Printer down URC 22","body":"Please help. URC 22"}'
3. With a valid code it goes to the TSE; without one it waits with Manager HO and alerts fire.
4. For real email, fill `IMAP_*` / `SMTP_*` in `backend/.env`.

To test timers quickly, change `PT24H` in the BPMN to `PT1M`, then `docker compose down -v` and restart.


Email: admin@urc.local
Password: Admin@123




# Starting the project again

Your database data is saved in Docker, so users, URC codes and tickets are still there after a restart.

## Start-up (3 steps)

**1. Start Docker Desktop** and wait until it says "Engine running".

**2. Start the database, Flowable and MailHog.** In a terminal at the project root (`urc-ticketing`):
```
docker compose up -d postgres flowable mailhog
```
Wait about 1 to 2 minutes for Flowable to boot. To check that it's ready:
```
curl.exe -u rest-admin:test "http://localhost:8081/flowable-rest/service/repository/process-definitions?key=urcTicket&latest=true"
```
Look for `"total":1`. A connection error means Flowable is still starting.

**3. Start the backend and frontend, each in its own terminal.**

Terminal 1 (backend):
```
cd backend
node --env-file=.env.local --watch src/index.js
```
Wait for `API on 4000`.

Terminal 2 (frontend):
```
cd frontend
npm run dev
```
This works without any extra setup once you've changed `vite.config.js` to `http://localhost:4000` as described in my last message. If you haven't, run `$env:API_URL="http://localhost:4000"` first.

Then open http://localhost:5173 and log in with `admin@urc.local` / `Admin@123`. Customer emails can be viewed at http://localhost:8025.

## Shutting down

1. Press Ctrl+C in the backend and frontend terminals.
2. Stop the containers (this keeps your data):
   ```
   docker compose stop
   ```

## Things to avoid

- **`docker compose down -v`** deletes all data, including users and tickets. Use it only when you want a completely fresh start.
- Don't start the Docker `backend` or `frontend` containers while the local ones run. They use the same ports (4000 and 5173).
- You don't need `npm install` again unless you add a package or move to a new PC.

## If something doesn't work

| Problem | Fix |
|---|---|
| Backend: `ECONNREFUSED 5432` | Postgres isn't up. Run `docker compose up -d postgres`. |
| Backend: "Waiting for Flowable" | Wait 2 minutes. |
| Frontend: `ENOTFOUND backend` | The `vite.config.js` change or `API_URL` is missing. |
| Login fails after a restart | Check that the backend terminal still shows `API on 4000`. |