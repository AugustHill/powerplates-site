# Power Plates Matchmaker

A private page at `/match/` for finding referral partners and introducing people.
Sign-in by passcode. Nothing about any person is stored in this repository.

## How it works

- Search by line of work or name, filtered by county.
- On the call, note who they would like to meet.
- Send the group text from your own phone, then mark it introduced. A note goes on
  both people in Follow Up Boss.
- "Update from Follow Up Boss" (under More) brings in everyone tagged `Power Plates`.
  It fills blanks and adds new people. It never overwrites what was typed.

## Where things are

- `match/` is the page.
- `netlify/functions/match.mjs` and `netlify/lib/` are the private server side.
- The list and the introductions are kept in Netlify Blobs (store name `matchmaker`).
- Checks: `npm test`.

## Settings (Netlify environment variables)

| Name | What it is |
| --- | --- |
| `MATCH_PASSCODE_DERRICK` | Passcode, at least 10 characters |
| `MATCH_PASSCODE_BROOKE` | Passcode for Brooke (optional) |
| `FOLLOWUPBOSS_API_KEY` | Lets the page read contacts and add notes |

Run `scripts/setup-matchmaker.ps1` to set or change them. Add `-KeyOnly` to change
just the Follow Up Boss key, or `-CheckOnly` to test that the computer can reach the
settings. Changing a passcode signs that person out everywhere. The page stays shut
until a passcode is saved.
