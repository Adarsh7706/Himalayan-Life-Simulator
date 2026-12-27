const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 4179;
const MAX_FRAME_BYTES = 64 * 1024;
const rooms = new Map();
const playerColors = [
  0x75cbd5,
  0xe99c72,
  0x9fc978,
  0xc4a4e8,
  0xe5ca6f,
  0x77a9e2,
  0xe17e9a,
  0x9cc8ad,
];

const taskCatalog = {
  market: {
    title: "Market parcel pickup",
    x: -8,
    z: -31,
    radius: 13,
    requiresVehicle: false,
    reward: 100,
  },
  hospital: {
    title: "Drive to City Hospital",
    x: -54,
    z: -93,
    radius: 20,
    requiresVehicle: true,
    reward: 250,
  },
  temple: {
    title: "Temple Road delivery",
    x: -96,
    z: 94,
    radius: 24,
    requiresVehicle: true,
    reward: 350,
  },
  skyline: {
    title: "Skyline Tower run",
    x: 193,
    z: 68,
    radius: 25,
    requiresVehicle: true,
    reward: 500,
  },
};

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
};

function writeFrame(socket, opcode, payload) {
  if (socket.destroyed) return;
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  let header;
  if (body.length < 126) {
    header = Buffer.from([0x80 | opcode, body.length]);
  } else if (body.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(body.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(body.length), 2);
  }
  socket.write(Buffer.concat([header, body]));
}

function sendJson(socket, message) {
  writeFrame(socket, 1, JSON.stringify(message));
}

function playerList(room) {
  return [...room.players.values()].map((player) => ({
    id: player.id,
    name: player.name,
    color: player.color,
    x: player.x,
    z: player.z,
    yaw: player.yaw,
    vehicle: player.vehicle,
    isHost: player.id === room.hostId,
    assignment: player.assignment,
  }));
}

function broadcast(room, message, except = null) {
  const encoded = JSON.stringify(message);
  for (const player of room.players.values()) {
    if (player.socket !== except) writeFrame(player.socket, 1, encoded);
  }
}

function broadcastRoster(room) {
  broadcast(room, { type: "roster", players: playerList(room) });
}

function cleanName(value) {
  const name = String(value || "Player")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 20);
  return name || "Player";
}

function createPlayer(socket, name, colorIndex) {
  const id = crypto.randomBytes(5).toString("hex");
  return {
    id,
    socket,
    name: cleanName(name),
    color: playerColors[colorIndex % playerColors.length],
    x: 0,
    z: 55,
    yaw: 0,
    vehicle: "walk",
    assignment: null,
  };
}

function sendRoomError(socket, message) {
  sendJson(socket, { type: "error", message });
}

function handleRoomMessage(socket, message) {
  if (!message || typeof message !== "object") return;
  if (!socket.playerId) {
    if (message.type === "create") {
      let roomCode;
      do {
        roomCode = crypto.randomBytes(3).toString("hex").toUpperCase();
      } while (rooms.has(roomCode));
      const player = createPlayer(socket, message.name, 0);
      const room = { code: roomCode, hostId: player.id, players: new Map() };
      room.players.set(player.id, player);
      rooms.set(roomCode, room);
      socket.playerId = player.id;
      socket.roomCode = roomCode;
      sendJson(socket, {
        type: "joined",
        playerId: player.id,
        room: roomCode,
        isHost: true,
        players: playerList(room),
      });
      broadcastRoster(room);
      return;
    }
    if (message.type === "join") {
      const roomCode = String(message.room || "").toUpperCase();
      const room = rooms.get(roomCode);
      if (!room) return sendRoomError(socket, "That room code was not found.");
      if (room.players.size >= 8)
        return sendRoomError(socket, "That room is full (8 players maximum).");
      const player = createPlayer(
        socket,
        message.name,
        room.players.size,
      );
      room.players.set(player.id, player);
      socket.playerId = player.id;
      socket.roomCode = roomCode;
      sendJson(socket, {
        type: "joined",
        playerId: player.id,
        room: roomCode,
        isHost: false,
        players: playerList(room),
      });
      broadcastRoster(room);
      return;
    }
    return sendRoomError(socket, "Create or join a room first.");
  }

  const room = rooms.get(socket.roomCode);
  const player = room?.players.get(socket.playerId);
  if (!room || !player) return sendRoomError(socket, "Room connection expired.");

  if (message.type === "move") {
    const x = Number(message.x);
    const z = Number(message.z);
    const yaw = Number(message.yaw);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw))
      return;
    player.x = Math.max(-780, Math.min(780, x));
    player.z = Math.max(-780, Math.min(780, z));
    player.yaw = yaw;
    player.vehicle = ["walk", "car", "bike"].includes(message.vehicle)
      ? message.vehicle
      : "walk";
    broadcast(
      room,
      {
        type: "state",
        player: {
          id: player.id,
          name: player.name,
          color: player.color,
          x: player.x,
          z: player.z,
          yaw: player.yaw,
          vehicle: player.vehicle,
        },
      },
      socket,
    );
    return;
  }

  if (message.type === "assign") {
    if (player.id !== room.hostId)
      return sendRoomError(socket, "Only the room host can assign tasks.");
    const recipient = room.players.get(String(message.playerId || ""));
    const task = taskCatalog[String(message.taskId || "")];
    if (!recipient || !task)
      return sendRoomError(socket, "Choose a player and a valid task.");
    recipient.assignment = {
      id: crypto.randomBytes(6).toString("hex"),
      ...task,
      completed: false,
    };
    broadcast(room, {
      type: "task-assigned",
      playerId: recipient.id,
      playerName: recipient.name,
      assignment: recipient.assignment,
    });
    broadcastRoster(room);
    return;
  }

  if (message.type === "task-complete") {
    const assignment = player.assignment;
    if (
      !assignment ||
      assignment.id !== message.assignmentId ||
      assignment.completed
    )
      return;
    const distance = Math.hypot(player.x - assignment.x, player.z - assignment.z);
    if (distance > assignment.radius + 3) return;
    if (assignment.requiresVehicle && player.vehicle === "walk") return;
    assignment.completed = true;
    broadcast(room, {
      type: "task-completed",
      playerId: player.id,
      assignment,
    });
    broadcastRoster(room);
  }
}

function parseFrames(socket, incoming) {
  socket.frameBuffer = Buffer.concat([socket.frameBuffer, incoming]);
  while (socket.frameBuffer.length >= 2) {
    const first = socket.frameBuffer[0];
    const second = socket.frameBuffer[1];
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let length = second & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (socket.frameBuffer.length < 4) return;
      length = socket.frameBuffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (socket.frameBuffer.length < 10) return;
      const extendedLength = socket.frameBuffer.readBigUInt64BE(2);
      if (extendedLength > BigInt(MAX_FRAME_BYTES)) return socket.destroy();
      length = Number(extendedLength);
      offset = 10;
    }
    if (length > MAX_FRAME_BYTES) return socket.destroy();
    const maskBytes = masked ? 4 : 0;
    if (socket.frameBuffer.length < offset + maskBytes + length) return;
    let payload = socket.frameBuffer.subarray(
      offset + maskBytes,
      offset + maskBytes + length,
    );
    if (masked) {
      const mask = socket.frameBuffer.subarray(offset, offset + 4);
      payload = Buffer.from(payload);
      for (let index = 0; index < payload.length; index++)
        payload[index] ^= mask[index % 4];
    }
    socket.frameBuffer = socket.frameBuffer.subarray(offset + maskBytes + length);
    if (opcode === 0x8) {
      writeFrame(socket, 0x8, payload);
      socket.end();
      return;
    }
    if (opcode === 0x9) {
      writeFrame(socket, 0x0a, payload);
      continue;
    }
    if (opcode !== 0x1) continue;
    try {
      handleRoomMessage(socket, JSON.parse(payload.toString("utf8")));
    } catch (error) {
      sendRoomError(socket, "Could not read that multiplayer message.");
    }
  }
}

function removeSocket(socket) {
  if (!socket.roomCode || !socket.playerId) return;
  const room = rooms.get(socket.roomCode);
  if (!room) return;
  room.players.delete(socket.playerId);
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === socket.playerId)
    room.hostId = room.players.keys().next().value;
  broadcastRoster(room);
}

const server = http.createServer((request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400);
    response.end("Bad request");
    return;
  }
  const relativePath = pathname.replace(/^\/+/, "") || "index.html";
  const filePath = path.resolve(ROOT, relativePath);
  const relative = path.relative(ROOT, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500);
      response.end(error.code === "ENOENT" ? "Not found" : "Read error");
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
      "Content-Length": data.length,
    });
    response.end(request.method === "HEAD" ? undefined : data);
  });
});

server.on("upgrade", (request, socket, head) => {
  const pathname = new URL(request.url, "http://localhost").pathname;
  const websocketKey = request.headers["sec-websocket-key"];
  if (pathname !== "/multiplayer" || !websocketKey) {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash("sha1")
    .update(websocketKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      "Sec-WebSocket-Accept: " +
      accept +
      "\r\n\r\n",
  );
  socket.frameBuffer = Buffer.alloc(0);
  socket.setNoDelay(true);
  socket.on("data", (chunk) => parseFrames(socket, chunk));
  socket.on("close", () => removeSocket(socket));
  socket.on("error", () => removeSocket(socket));
  if (head.length) parseFrames(socket, head);
});

const heartbeat = setInterval(() => {
  for (const room of rooms.values())
    for (const player of room.players.values())
      writeFrame(player.socket, 0x9, Buffer.alloc(0));
}, 30000);
heartbeat.unref?.();

server.listen(PORT, "0.0.0.0", () => {
  console.log("Game server listening at http://localhost:" + PORT);
  console.log("WebSocket endpoint: /multiplayer");
});
