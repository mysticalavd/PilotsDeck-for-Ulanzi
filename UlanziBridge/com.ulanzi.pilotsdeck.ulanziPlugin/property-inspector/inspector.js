const query = new URLSearchParams(window.location.search);
const uuid = query.get("uuid");
const key = query.get("key") ?? "";
const actionid = query.get("actionid") ?? "";
const address = query.get("address") ?? "127.0.0.1";
const port = query.get("port") ?? "3906";
const textarea = document.querySelector("#settings");
const status = document.querySelector("#status");
const openDesigner = document.querySelector("#open-designer");
const socket = new WebSocket(`ws://${address}:${port}`);

openDesigner.hidden = !uuid?.endsWith(".meta");

function send(cmd, fields = {}) {
  if (socket.readyState !== WebSocket.OPEN) {
    status.textContent = "Not connected to Ulanzi Studio.";
    return;
  }

  socket.send(JSON.stringify({
    cmd,
    uuid,
    key,
    actionid,
    ...fields,
  }));
}

socket.addEventListener("open", () => {
  if (!uuid) {
    status.textContent = "Missing action UUID in inspector URL.";
    return;
  }
  send("connected", { code: 0 });
  send("getSettings");
  status.textContent = "Connected. Edit the action settings as JSON.";
});

socket.addEventListener("message", event => {
  let message;
  try {
    message = JSON.parse(event.data);
  } catch {
    status.textContent = "Received invalid data from Ulanzi Studio.";
    return;
  }

  if (message.cmd === "add" || message.cmd === "paramfromapp"
      || message.cmd === "didReceiveSettings") {
    textarea.value = JSON.stringify(message.param ?? message.settings ?? {}, null, 2);
  } else if (message.cmd === "sendToPropertyInspector") {
    status.textContent = "PilotsDeck updated the inspector data.";
  }
});

socket.addEventListener("error", () => {
  status.textContent = "Could not connect to Ulanzi Studio.";
});

socket.addEventListener("close", () => {
  status.textContent = "Disconnected from Ulanzi Studio.";
});

document.querySelector("#save").addEventListener("click", () => {
  let settings;
  try {
    settings = JSON.parse(textarea.value);
  } catch (error) {
    status.textContent = `Invalid JSON: ${error.message}`;
    return;
  }

  send("paramfromplugin", { param: settings });
  status.textContent = "Settings sent to PilotsDeck.";
});

openDesigner.addEventListener("click", () => {
  send("sendToPlugin", { payload: { settings: "OpenDesigner" } });
  status.textContent = "Opening the Composite Designer…";
});
