# ShyPy breach and incident plan

What to do when personal data may have been exposed, lost or changed without permission, or when the service is
attacked. This is a working draft written from the code and the PRD. **A lawyer must confirm every deadline and
recipient in the "Who must be told" table before launch**, and the owner must fill in the names marked TODO.

## What counts as an incident

- Someone outside ShyPy read, copied or changed user data: accounts, phone numbers, emails, birth dates, messages,
  topics, photos, voice notes, call records, coin purchases, reports.
- A staff account (moderator or admin) was used by the wrong person, or a staff member looked at data without a reason.
- A secret leaked: `JWT_SECRET`, the database URL, LiveKit keys, store or push credentials, a database backup.
- Data was lost or corrupted and cannot be restored from backup.
- The service was attacked (credential stuffing, scraping, denial of service), even if no data left.

If you are not sure, treat it as an incident and start the clock.

## People

| Role | Who | Does what |
| --- | --- | --- |
| Incident lead | TODO (owner) | Decides severity, runs the steps below, keeps the log |
| Engineer on call | TODO | Contains and fixes; preserves evidence |
| Grievance Officer | TODO (the person named in the app, P6) | Talks to users and to the authorities |
| Lawyer | TODO | Confirms what must be reported, to whom and by when |

## The first hour

1. **Write down the time** you learned of it. Every deadline counts from this moment. Open an incident log (a private
   document) and note each action with its time.
2. **Contain it.**
   - Leaked `JWT_SECRET`: set a new one and restart the API. Every session ends and everyone signs in again.
   - A user's account taken over: delete their rows in `sessions`, then contact them. Each device is signed out
     when its access token runs out, at most 15 minutes later.
   - A staff account misused: set its `role` back to `user` and delete its sessions. Staff tokens stop working at the
     next refresh, at most 15 minutes later; rotate `JWT_SECRET` if that is too long.
   - Leaked LiveKit, store, push or SMS keys: revoke and reissue them at the provider, then update the environment.
   - Leaked database credentials or backup: change the database password, restrict network access, and assume the
     whole database was read.
   - Attack in progress: lower `Limits.RatePublicPerMin` and `RateUserPerMin`, block the source at the host or proxy.
3. **Keep the evidence.** Do not delete logs, the `audit_log` table or the affected server. Take a database snapshot.
   Server logs contain paths, user IDs and status codes, never message or topic text, so they can be shared with
   investigators.
4. **Tell the incident lead and the lawyer.**

## Working out what happened

- `audit_log` records every case a moderator opened and every decision, with the staff member's ID and the time.
- `sessions` and `devices` show when and from which device an account was used.
- `coin_ledger` is append-only: compare it with store receipts to find unauthorised purchases or spends.
- Access logs (`http` lines) show method, path, status and user ID per request.
- Write down: what data, how many people, from when to when, how it happened, whether it has stopped.

## Who must be told

Confirm each row with the lawyer. The times below are the ones this plan was written against.

| Who | When | What |
| --- | --- | --- |
| CERT-In (Indian Computer Emergency Response Team) | Within 6 hours of noticing a reportable cyber incident | The incident report in CERT-In's format |
| Data Protection Board of India (DPDP Act 2023) | Without delay, with the fuller report inside the period the DPDP Rules set | Nature, extent, timing, likely impact, what was done |
| Each affected user | Without delay, in plain language, in the app and by their sign-in contact | What happened, what data, what we did, what they should do, who to contact |
| Apple and Google | If store accounts, payments or their sign-in were involved | As their developer terms require |
| Payment, SMS, push, hosting and LiveKit providers | If their systems or keys were involved | So they can revoke and investigate |

Message to users: say what happened and when, which of their data was involved, what ShyPy has done, what they
should do (sign in again, watch for calls or messages asking for codes or money), and how to reach the Grievance
Officer. Do not name other users. Do not guess: say what is not yet known. Write it in English and Hindi.

## Afterwards

- Fix the cause, add a test or a check that would have caught it, and note the change in the incident log.
- Within two weeks, write a short review: timeline, cause, what worked, what did not, what changes.
- Keep the incident log, the notices sent and the review for as long as the lawyer advises.
- Re-read this plan and correct anything that turned out wrong.

## Before launch

- [ ] Names and phone numbers filled in above, and a second person for each role.
- [ ] Lawyer has confirmed the "Who must be told" table.
- [ ] Log alerts set up for `moderation deadlines missed`, `unhandled error` and `panic` lines.
- [ ] Database backups are encrypted, tested by a restore, and their location is written down.
- [ ] One practice run of "leaked JWT_SECRET" on staging.
