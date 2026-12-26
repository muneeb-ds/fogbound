# Fogbound

A two-team word game for the browser. Blue and Red each have one Spymaster who gives one-word clues, the Operatives find the words, and one word on the board is the Assassin.

Accounts, friends, a shared leaderboard with separate Spymaster, Operative and overall Elo ratings, public and private parties, nine word packs, your own words, turn timers, and a ghost team to race when there are only two or three of you.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

    npm install
    npm run dev

Open http://localhost:8787. To play against yourself, use a second browser or a private window. Local accounts are stored in `.wrangler/`.

## Put it online for free

It runs on Cloudflare's free plan, which needs an account but no card.

    npx wrangler login
    npm run deploy

The first deploy asks you to pick a `workers.dev` address and prints the link to share. There is no database to set up. Running `npm run deploy` again, or pushing to `main` when the repository is connected in Cloudflare, updates the site and keeps every account and result.

The free plan allows 100,000 requests a day, and live-game messages count at a twentieth of a request each.

## Change things

- Words: `shared/words.ts`. Each pack is a plain list.
- Team and role names: `LABEL` in `shared/types.ts`, plus the sentences in `src/`.
- Ratings: `shared/elo.ts`.
- Rules: `shared/engine.ts`.

## How it fits together

- `worker/directory.ts` holds accounts, friends, ratings and results in one SQLite-backed Durable Object.
- `worker/room.ts` runs one party each: seats, game, timer, chat and live connections. The secret key is only ever sent to Spymasters. In the code, Spymaster is `keeper`, Operative is `crew`, Blue is `tangerine` and Red is `teal`; those keys are stored with results, so they stay put.
- `src/` is the React interface.

## Tests

    npm test                # rules, ratings and word packs
    npm run check           # types (run `npx wrangler types` once first)

With `npm run dev` running in another terminal:

    npm run test:e2e        # accounts, friends, full rated games over the network
    npm run test:clock      # timers and people leaving, about a minute
    npm run test:browser    # four browsers play a game; set CHROME to your Chrome path

## Good to know

There is no email, so a forgotten password can only be reset with the recovery code shown at sign-up.
