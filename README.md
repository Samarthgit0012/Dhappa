# Dhappa

Real-life hide and seek for adults, with live maps. Hiders see hunters; hunters get a blurred circle for each hider every few minutes.

## Setup, once

1. Supabase dashboard, project `dhappa`: **Authentication → Sign In / Providers → Allow anonymous sign-ins → Save**.
2. This repository must be public for the free web link. After the first **Web link** run, if the page shows 404: **Settings → Pages → Deploy from a branch → `gh-pages` / root → Save**.

The app contains only the Supabase *publishable* key, which is meant to be public. Never commit a secret key.

3. Put the contact name and email in `public/privacy.html` and `public/support.html` (the `[[CONTACT_...]]` marks). The web job leaves those pages out until you do. Then set `POLICY_PUBLISHED = true` in `src/config.ts` so the app links to the policy.

## iPhone

- **iPhone build check** runs by itself: it compiles the app and opens it in a simulator. No Apple account needed.
- **Send to TestFlight** runs by hand (Actions tab). It needs the secrets `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8` (an Admin App Store Connect API key). It uploads a build; it does not submit it for review.

## Where to get it

- Web (iPhone or Android): https://samarthgit0012.github.io/Dhappa/ (the capital D matters)
- Android APK: the **android-test** release. It is signed with a debug key, for testing only.

## How it works

- Phones never read tables. Everything goes through the functions in `supabase/migrations`, which check who is asking.
- Each phone calls `sync` every 4 seconds: it sends one position and gets back only what its role may see.
- Hider positions are blurred on the server. Positions are deleted when a game ends, replay paths after an hour, games after a day.
- The practice round (`src/practice.ts`) answers the same calls on the phone itself, with computer players and no server.

## Develop

```sh
npm ci
npm run typecheck
npm test            # needs PostgreSQL locally, or DATABASE_URL
```

Browser tests (a whole game with several simulated phones):

```sh
npm run build:map
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 EXPO_PUBLIC_SUPABASE_KEY=test npx expo export -p web --clear --output-dir /tmp/dist-test
npm run fake-server &
python3 -m http.server 8099 --directory /tmp/dist-test &
python3 tests/e2e.py && python3 tests/e2e_more.py && python3 tests/e2e_practice.py
```

Run `npm run build:map` after editing `src/map/mapCore.js`.

Not yet tested on real phones or real GPS. The iPhone and Android builds pass on GitHub. Neither has been tried on a real phone yet.

The iPhone job also plays the practice round with Maestro (`.maestro/`) and saves store screenshots as a download on the run.
