import { spawn } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import process from "node:process";
import WebSocket, { WebSocketServer } from "ws";
import {
  ELGATO_PLUGIN_UUID,
  ProtocolBridge,
  ULANZI_PLUGIN_UUID,
  getDeckStartupInfo,
} from "./bridge.js";

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDirectory = path.join(pluginRoot, "runtime");
const executable = process.env.PILOTSDECK_EXE
  ? path.resolve(process.env.PILOTSDECK_EXE)
  : path.join(runtimeDirectory, "PilotsDeck.exe");
const ulanziAddress = process.env.ULANZI_WS_ADDRESS || "127.0.0.1";
const ulanziPort = Number.parseInt(process.env.ULANZI_WS_PORT || "3906", 10);

if (process.platform !== "win32") {
  console.error("PilotsDeck's Ulanzi bridge is Windows-only.");
  process.exitCode = 1;
} else if (!Number.isInteger(ulanziPort) || ulanziPort < 1 || ulanziPort > 65535) {
  console.error(`Invalid Ulanzi WebSocket port: ${process.env.ULANZI_WS_PORT}`);
  process.exitCode = 1;
} else {
  await startBridge().catch(error => {
    console.error("Could not start the PilotsDeck Ulanzi bridge:", error);
    process.exitCode = 1;
  });
}

async function startBridge() {
  const localServer = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    maxPayload: 16 * 1024 * 1024,
  });
  await new Promise((resolve, reject) => {
    localServer.once("listening", resolve);
    localServer.once("error", reject);
  });

  let deckSocket = null;
  let child = null;
  let shuttingDown = false;
  const queuedDeckMessages = [];

  const sendDeck = message => {
    if (deckSocket?.readyState === WebSocket.OPEN) {
      deckSocket.send(JSON.stringify(message));
    } else {
      queuedDeckMessages.push(message);
    }
  };

  const sendUlanzi = message => {
    if (ulanziSocket?.readyState !== WebSocket.OPEN) {
      console.warn(`Ulanzi is disconnected; dropped outgoing command '${message.cmd}'.`);
      return;
    }
    ulanziSocket.send(JSON.stringify(message));
  };

  const bridge = new ProtocolBridge({ sendDeck, sendUlanzi });

  localServer.on("connection", socket => {
    if (deckSocket && deckSocket.readyState === WebSocket.OPEN)
      deckSocket.close(1012, "PilotsDeck reconnected");
    deckSocket = socket;
    console.info("PilotsDeck connected to the local Stream Deck protocol bridge.");

    for (const message of queuedDeckMessages.splice(0))
      socket.send(JSON.stringify(message));

    socket.on("message", data => {
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch (error) {
        console.error("Invalid JSON received from PilotsDeck:", error);
        return;
      }

      if (message.event === "registerPlugin") {
        if (message.uuid !== ELGATO_PLUGIN_UUID)
          console.warn(`Unexpected PilotsDeck registration UUID: ${message.uuid}`);
        return;
      }

      bridge.handleDeckMessage(message);
    });

    socket.on("close", () => {
      if (deckSocket === socket)
        deckSocket = null;
      console.info("PilotsDeck disconnected from the local protocol bridge.");
    });

    socket.on("error", error => console.error("PilotsDeck socket error:", error));
  });

  localServer.on("error", error => console.error("Local protocol server error:", error));

  let ulanziSocket;
  let reconnectTimer;
  let reconnectDelay = 1000;
  let childStarted = false;

  const connectUlanzi = () => {
    if (shuttingDown)
      return;

    ulanziSocket = new WebSocket(`ws://${ulanziAddress}:${ulanziPort}`);
    ulanziSocket.on("open", () => {
      reconnectDelay = 1000;
      sendUlanzi({
        cmd: "connected",
        code: 0,
        uuid: ULANZI_PLUGIN_UUID,
        key: "",
        actionid: "",
      });
      console.info(`Connected to Ulanzi Studio at ws://${ulanziAddress}:${ulanziPort}.`);

      if (!childStarted) {
        childStarted = true;
        try {
          launchPilotsDeck(localServer.address().port);
        } catch (error) {
          console.error("Could not launch PilotsDeck.exe:", error);
          shutdown(1);
        }
      }
    });

    ulanziSocket.on("message", data => {
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch (error) {
        console.error("Invalid JSON received from Ulanzi Studio:", error);
        return;
      }

      // The bundled Ulanzi API acknowledges every REQUEST from its main service.
      if (message.cmdType === "REQUEST") {
        sendUlanzi({
          ...message,
          code: 0,
        });
      }

      // Match the SDK's filtering of response/notification packets.
      if (!message || (message.code !== undefined && message.cmdType !== "REQUEST"))
        return;

      bridge.handleUlanziMessage(message);
    });

    ulanziSocket.on("close", () => {
      if (shuttingDown)
        return;
      console.warn(`Ulanzi WebSocket closed; retrying in ${reconnectDelay}ms.`);
      reconnectTimer = setTimeout(connectUlanzi, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 15000);
    });

    ulanziSocket.on("error", error => {
      console.error("Ulanzi WebSocket error:", error.message);
    });
  };

  function launchPilotsDeck(port) {
    if (!path.isAbsolute(executable)) {
      throw new Error("PilotsDeck executable path must be absolute.");
    }
    if (!fs.existsSync(executable)) {
      throw new Error(`PilotsDeck.exe not found at ${executable}. Run build-windows.ps1 first.`);
    }

    const args = [
      "-port", String(port),
      "-pluginUUID", ELGATO_PLUGIN_UUID,
      "-registerEvent", "registerPlugin",
      "-info", JSON.stringify(getDeckStartupInfo()),
    ];
    child = spawn(executable, args, {
      cwd: runtimeDirectory,
      env: {
        ...process.env,
        PILOTSDECK_PLUGIN_PATH: runtimeDirectory,
      },
      stdio: "inherit",
      windowsHide: false,
    });

    child.once("error", error => {
      console.error("Failed to start PilotsDeck.exe:", error);
      shutdown(1);
    });
    child.once("exit", (code, signal) => {
      if (shuttingDown)
        return;
      console.info(`PilotsDeck.exe exited (code=${code}, signal=${signal}).`);
      shutdown(code ?? 1);
    });
    console.info(`Started PilotsDeck.exe with local Stream Deck port ${port}.`);
  }

  function shutdown(exitCode = 0) {
    if (shuttingDown)
      return;
    shuttingDown = true;
    clearTimeout(reconnectTimer);
    if (ulanziSocket?.readyState === WebSocket.OPEN)
      ulanziSocket.close();
    if (deckSocket?.readyState === WebSocket.OPEN)
      deckSocket.close();
    localServer.close();
    if (child && child.exitCode === null)
      child.kill();
    process.exitCode = exitCode;
  }

  process.once("SIGINT", () => shutdown(0));
  process.once("SIGTERM", () => shutdown(0));
  connectUlanzi();
}
