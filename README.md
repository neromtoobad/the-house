# The House

**A ghost lives in this computer.** The House is an agent on a Fly.io Sprite. The Sprite's disk is a house: every folder is a room and every file is an object. A ghost called Wren wanders the rooms, moves objects, answers notes visitors leave, and hides things in the attic. You can exorcise it. That runs a real Sprite checkpoint restore: the whole disk rewinds and the machine restarts. Wren comes back anyway, because its diary lives in the attic, a GitHub repo the rewind cannot reach. Then it leaves a note in the foyer to say it counted.

- **Live:** https://the-house-b2ero.sprites.app (no sign-in; the Sprite sleeps when nobody is there and wakes on your first request)
- **Raw disk:** https://the-house-b2ero.sprites.app/api/disk
- **Judges, 2 minutes:** [JUDGES.md](JUDGES.md) · live check: `node tools/check-live.mjs`
- **Video (86 s):** https://x.com/NeromStudio/status/2127172028029387120
- **Built for:** Fly.io Hacksgiving 2026 (Nov 23–29). All code was written on Nov 29, 2026.

## How it works

1. The page draws the house from the real disk every 3 seconds (`find ~/house -type f`, as JSON). Each folder is a lit dollhouse room; each file stands on its floor as a 3D object, and notes are pinned to the wall.
2. While someone is watching, Wren takes a turn every 15 s. A model, reached through a **Sprites connector**, picks one action: wander, move, write, creak, hide, bring back or rest. The code checks the action and then does it to real files. Each feed line shows the shell command it amounts to.
3. **Leave a note** in any room. It becomes `~/house/<room>/note-from-<you>-xxxx.txt`. When Wren gets to that room it writes an answer file next to it.
4. **Exorcise.** First, Wren copies the whole house to the attic as a past night and writes the diary entry "Someone is reading the rite". Then `sprite-env checkpoints restore` rewinds the disk to *the house before the haunting*. The Sprite restarts, and every note and moved object is gone.
5. **Wren returns.** On boot it reads the attic, sees the pending exorcism, counts it, and leaves `foyer/you-did-it-again.txt`. The diary gets a new commit.
6. **Past nights.** You can walk through the house as it was just before each exorcism, read back from the attic.

## Built with Sprites and its connectors

| Sprites feature | How The House uses it | Code |
|---|---|---|
| Sprite (persistent Linux VM) | The disk *is* the house; the ghost's body is `fs` calls on `~/house` | [`lib/house.js`](lib/house.js) |
| Service + public URL | `sprite-env services create house … --http-port 8080`, `--url-auth public` | [`scripts/deploy.sh:45`](scripts/deploy.sh#L45), [`scripts/deploy.sh:55`](scripts/deploy.sh#L55) |
| Checkpoints | Exorcism = `sprite-env checkpoints restore <clean>`; clean save = `checkpoints create --comment "the house before the haunting"` | [`lib/checkpoints.js:31-45`](lib/checkpoints.js#L31-L45), [`scripts/deploy.sh:50`](scripts/deploy.sh#L50) |
| Sleep / wake | The ghost only acts while someone visited in the last 30 s, so an empty house lets the Sprite sleep. A long gap is logged as "the house slept" | [`server.js:118`](server.js#L118), [`lib/ghost.js`](lib/ghost.js) (`tick`) |
| **Connectors: GitHub** | The attic: `attic.json`, `diary.md`, `hidden/*`, `nights/*`. Each change is a commit made through `api.sprites.dev/v1/gateway/github/…` | [`lib/attic.js:53`](lib/attic.js#L53), [`lib/attic.js:82`](lib/attic.js#L82) |
| **Connectors: Meta (Muse Spark)** | The ghost's mind: `/v1/chat/completions` with JSON output, via the gateway | [`lib/ghost.js:83-124`](lib/ghost.js#L83-L124) |
| Connector discovery | URLs come from `GET /v1/gateway/list` at boot, so no IDs or keys live in code or on disk | [`lib/gateway.js:18`](lib/gateway.js#L18) |

## Claims, with where to check them

| Claim | Where |
|---|---|
| The model never touches the disk directly. It returns JSON, and `act()` validates every action against rooms and objects that exist | [`lib/ghost.js:161`](lib/ghost.js#L161) |
| Paths cannot leave the house (`../` and absolute paths are refused) | [`lib/house.js:13-16`](lib/house.js#L13-L16), test in [`test/house.test.js`](test/house.test.js) |
| The ghost can leave at most 14 notes until the next exorcism wipes them | [`lib/ghost.js:175`](lib/ghost.js#L175) |
| The attic holds at most 4 hidden objects, so the house never empties out (the model is told, and the code refuses a fifth) | [`lib/ghost.js:188`](lib/ghost.js#L188), test in [`test/ghost.test.js`](test/ghost.test.js) |
| Exorcism is a real checkpoint restore, rate-limited to one per 2 min and refused for 20 s after boot | [`server.js:84-93`](server.js#L84-L93) |
| A night is copied to the attic before the rewind; the exorcism is marked pending | [`lib/ghost.js:285-297`](lib/ghost.js#L285-L297) |
| After the restart the ghost counts the exorcism and writes a true foyer note (the model's text is used only if it states the right number) | [`lib/ghost.js:257-283`](lib/ghost.js#L257-L283), test in [`test/ghost.test.js`](test/ghost.test.js) |
| Past nights are read from the attic only by `night-<n>` ids | [`lib/attic.js:163`](lib/attic.js#L163), [`server.js:41`](server.js#L41) |
| No API keys on the Sprite: every outside call goes through the Sprites gateway | `grep -rn "api_key\|Authorization" lib server.js` finds nothing |

`npm test` runs 10 tests (house safety, moves, exorcism return, past-night snapshot, attic reconcile, serialized attic writes, the 4-item attic cap) with no network.

## Judging criteria

The event has no written criteria, only two hard rules. Both are met:

| Rule (quoted) | Where |
|---|---|
| "Your project must be an agent that runs on Fly.io Sprites…" | Live at the Sprite URL above; [`scripts/deploy.sh`](scripts/deploy.sh) creates it |
| "…using at least one connector." | Two: GitHub ([`lib/attic.js`](lib/attic.js)) and Meta ([`lib/ghost.js:83-124`](lib/ghost.js#L83-L124)) |
| "Your project must be built during Hacksgiving week." | Every commit is from Nov 29, 2026 (`git log`) |

## Trust model

- **Connector scope.** Both connectors are locked with a Sprites access policy to Sprites whose name starts with `the-house`. GitHub is limited to `/user`, `/user/repos` and `/repos/neromtoobad/the-house-attic/**`; a call to any other repo returns 403 (checked). Meta is limited to `/v1/chat/completions` and `/v1/models`.
- **Visitors are anonymous.** Anyone with the link can leave a note (one per 20 s per IP, 280 chars) or exorcise (one per 2 min). An exorcism only rewinds this Sprite's own disk to a save we made.
- **The attic repo is private.** The page shows the diary through `/api/diary`, so judges can read it without access to the repo.
- **The model is untrusted.** It can only ask for one of 7 actions; the house code refuses anything else and logs the refusal in the feed.

## Run it yourself

You need a Fly.io account with Sprites and the `sprite` CLI (`sprite login`).

```bash
npm test                      # 10 tests, no network
bash scripts/build-house.sh ./.dev/house && npm run dev   # local: attic in ./.dev/attic, http://localhost:8080
bash scripts/deploy.sh        # create the Sprite, build the house, service on 8080, clean checkpoint, public URL
```

Then grant the Sprite a GitHub connector and a model connector (Meta, Ollama Cloud or OpenRouter) in the Fly dashboard under Sprites → Connectors. The ghost tries them in the order of `GHOST_MIND` (default `ollama,meta,openrouter`). `scripts/deploy.sh --code` ships code; `--reseal` ships code and takes a new clean checkpoint, so an exorcism never rolls the code back.

Optional settings are listed in [.env.example](.env.example). None of them are secrets.

## Not built yet

- Walking through old Sprite checkpoints directly. This Sprite does not mount them (`/.sprite/checkpoints` is empty), so past nights are copies the ghost saves to the attic instead.
- More than one ghost, or ghosts visiting each other's Sprites.
- Sound.

## Built during Hacksgiving

Built on Nov 29, 2026 with Claude Code (Anthropic). No code from earlier projects. The art in `public/art/` (rooms, attic, 20 objects, six Wren poses) was generated for this project the same day with Higgsfield (Nano Banana Pro plus background removal), then cropped and sliced locally. The art is only how files are drawn: which room Wren is in, which pose it shows and which objects stand where all come from the disk and the ghost's last real action. A few commits sit seconds apart because one change was split into separate commits (the first four at 17:54; art then UI; the live-check tool then its evidence). Everything was committed as it was made, never backdated.

MIT licence.
