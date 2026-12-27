# Online multiplayer

## Run locally

1. Install Node.js if it is not already installed.
2. From this folder, run `node server.js`.
3. Open `http://localhost:4179` in each player's browser.
4. One player creates a room and shares the six-character code. Other players join with that code.
5. The host selects a player and a task, then chooses **ASSIGN TASK**.

Rooms support up to eight players. Players see each other's walking or driving position. Assigned tasks appear in the HUD and on the minimap.

## Make it reachable over the internet

Deploy this folder as a Node.js app and start it with `node server.js`. The host must provide a public HTTPS URL whose reverse proxy supports WebSocket upgrades at `/multiplayer`. All players open that same URL, then use the room code. The server reads the port from `PORT` when the host provides one; otherwise it listens on port 4179.

The multiplayer server uses only Node.js built-in modules.
