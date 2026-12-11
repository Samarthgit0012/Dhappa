# Dhappa

Real-life hide and seek for adults, with live maps. Hiders see hunters; hunters get a blurred circle for each hider every few minutes.

## Setup, once

1. Supabase dashboard, project `dhappa`: **Authentication → Sign In / Providers → Allow anonymous sign-ins → Save**.
2. This repository must be public for the free web link. After the first **Web link** run, if the page shows 404: **Settings → Pages → Deploy from a branch → `gh-pages` / root → Save**.

The app contains only the Supabase *publishable* key, which is meant to be public. Never commit a secret key.

## Where to get it

- Web (iPhone or Android): `https://<owner>.github.io/dhappa/`
- Android APK: the **android-test** release. It is signed with a debug key, for testing only.

## How it works

- Phones never read tables. Everything goes through the functions in `supabase/migrations`, which check who is asking.
- Each phone calls `sync` every 4 seconds: it sends one position and gets back only what its role may see.
- Hider positions are blurred on the server. Positions are deleted when a game ends, replay paths after an hour, games after a day.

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
python3 tests/e2e.py && python3 tests/e2e_more.py
```

Run `npm run build:map` after editing `src/map/mapCore.js`.

Not yet tested on real phones or real GPS.
