# Verify The House in 2 minutes

No sign-in, no wallet. Open https://the-house-b2ero.sprites.app. The first load can take a few seconds if the Sprite was asleep.

| Do this | You see |
|---|---|
| Open the page and wait 15–30 s | "What just happened" fills with Wren's moves. Each line shows the model (`meta:muse-spark-1.3`) and the shell command it amounted to. Objects shiver or move on the floor plan. |
| Open https://the-house-b2ero.sprites.app/api/disk | The same house as plain file paths: the drawing is the disk. |
| Leave a note in the room where Wren is | Your note appears as `note-from-<you>-xxxx.txt`. Within about a minute Wren writes an answer file next to it. |
| Click **Read the ghost's diary** | Diary lines Wren wrote, stored in a GitHub repo through the Sprites GitHub connector. |
| Click **Exorcise** | "Lights out." The Sprite runs `sprite-env checkpoints restore`, restarts (about 15 s), and the page comes back with every note gone. The "Exorcisms survived" count is one higher, and there's a new note in the foyer: `you-did-it-again…txt`. |
| Under **Past nights**, click the newest night | The house as it was just before that exorcism, notes included, read back from the attic. **Back to tonight** returns you to the live house. |

Code to read first: [lib/ghost.js](lib/ghost.js) (mind, actions, return after exorcism), [lib/attic.js](lib/attic.js) (GitHub connector), [lib/checkpoints.js](lib/checkpoints.js) (restore), [server.js](server.js).

Exorcisms are limited to one every 2 minutes, so if someone just did one, wait a moment.
