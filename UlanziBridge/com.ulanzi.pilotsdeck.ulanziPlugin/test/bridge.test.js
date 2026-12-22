import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ELGATO_PLUGIN_UUID,
  ProtocolBridge,
  ULANZI_PLUGIN_UUID,
  getDeckStartupInfo,
  getActionUuids,
} from "../plugin/bridge.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const actionUuid = `${ULANZI_PLUGIN_UUID}.switch`;
const actionId = "action-instance-1";
const context = `${actionUuid}___4___${actionId}`;

function createBridge() {
  const deckMessages = [];
  const ulanziMessages = [];
  const bridge = new ProtocolBridge({
    sendDeck: message => deckMessages.push(message),
    sendUlanzi: message => ulanziMessages.push(message),
    logger: { warn() {} },
  });
  return { bridge, deckMessages, ulanziMessages };
}

test("manifest has Ulanzi's plugin/action UUID structure and a Node entry point", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.equal(manifest.Type, "JavaScript");
  assert.equal(manifest.CodePath, "plugin/app.js");
  assert.equal(manifest.UUID.split(".").length, 4);
  assert.equal(manifest.UUID, ULANZI_PLUGIN_UUID);
  assert.equal(manifest.Actions.length, 10);
  assert.ok(manifest.Actions.every(action => action.UUID.split(".").length >= 5));
  assert.ok(manifest.Actions.every(action =>
    action.Devices.length === 1 && action.Devices[0] === "D200X"));
  assert.ok(manifest.Actions.every(action => action.Controllers.includes("Keypad")));
  assert.deepEqual(
    manifest.Actions.map(action => action.UUID).sort(),
    getActionUuids().sort(),
  );
  assert.ok(manifest.Actions.every(action =>
    fs.existsSync(path.join(root, action.PropertyInspectorPath))));
});

test("add and clear preserve the Ulanzi action context and map to PilotsDeck action IDs", () => {
  const { bridge, deckMessages } = createBridge();
  bridge.handleUlanziMessage({
    cmd: "add",
    uuid: actionUuid,
    key: "4",
    actionid: actionId,
    param: { settingsModel: { command: "test" } },
  });

  assert.equal(deckMessages[0].event, "deviceDidConnect");
  assert.equal(deckMessages[1].event, "willAppear");
  assert.equal(deckMessages[1].action, `${ELGATO_PLUGIN_UUID}.action.switch`);
  assert.equal(deckMessages[1].context, context);
  assert.deepEqual(deckMessages[1].payload.settings, { settingsModel: { command: "test" } });

  bridge.handleUlanziMessage({
    cmd: "clear",
    param: [{ uuid: actionUuid, key: "4", actionid: actionId }],
  });
  assert.equal(deckMessages[2].event, "willDisappear");
  assert.equal(deckMessages[2].context, context);
});

test("runtime key identifiers remain distinct and are forwarded without index filtering", () => {
  const { bridge, ulanziMessages } = createBridge();
  const keys = [
    { key: "lcd-0", actionid: "lcd-instance" },
    { key: "lcd-13-wide", actionid: "wide-instance" },
    { key: "encoder-slot-2", actionid: "encoder-instance" },
  ];

  for (const item of keys) {
    bridge.handleUlanziMessage({
      cmd: "add",
      uuid: actionUuid,
      ...item,
    });
    bridge.handleDeckMessage({
      event: "setImage",
      context: `${actionUuid}___${item.key}___${item.actionid}`,
      payload: { image: "data:image/png;base64,aW1hZ2U=" },
    });
  }

  assert.deepEqual(
    ulanziMessages.map(message => message.param.statelist[0].key),
    keys.map(item => item.key),
  );
  assert.deepEqual(
    ulanziMessages.map(message => message.param.statelist[0].actionid),
    keys.map(item => item.actionid),
  );
});

test("short press ignores run and forwards key down/up exactly once", () => {
  const { bridge, deckMessages } = createBridge();
  bridge.handleUlanziMessage({ cmd: "add", uuid: actionUuid, key: "4", actionid: actionId });
  deckMessages.length = 0;

  bridge.handleUlanziMessage({ cmd: "keydown", uuid: actionUuid, key: "4", actionid: actionId });
  bridge.handleUlanziMessage({ cmd: "run", uuid: actionUuid, key: "4", actionid: actionId });
  bridge.handleUlanziMessage({ cmd: "keyup", uuid: actionUuid, key: "4", actionid: actionId });

  assert.deepEqual(deckMessages.map(message => message.event), ["keyDown", "keyUp"]);
});

test("dial rotations carry direction and held state", () => {
  const { bridge, deckMessages } = createBridge();
  bridge.handleUlanziMessage({ cmd: "add", uuid: actionUuid, key: "4", actionid: actionId });
  deckMessages.length = 0;
  bridge.handleUlanziMessage({
    cmd: "dialrotate",
    uuid: actionUuid,
    key: "4",
    actionid: actionId,
    rotateEvent: "hold-left",
  });

  assert.equal(deckMessages[0].event, "dialRotate");
  assert.equal(deckMessages[0].payload.controller, "Encoder");
  assert.equal(deckMessages[0].payload.ticks, -1);
  assert.equal(deckMessages[0].payload.hold, true);
});

test("image and title updates become Ulanzi state statelist entries", () => {
  const { bridge, ulanziMessages } = createBridge();
  bridge.handleUlanziMessage({ cmd: "add", uuid: actionUuid, key: "4", actionid: actionId });

  bridge.handleDeckMessage({
    event: "setImage",
    context,
    payload: { image: "data:image/png;base64, aGVsbG8=" },
  });
  bridge.handleDeckMessage({
    event: "setTitle",
    context,
    payload: { title: "APU" },
  });

  const last = ulanziMessages.at(-1);
  assert.equal(last.cmd, "state");
  assert.equal(last.param.statelist[0].uuid, actionUuid);
  assert.equal(last.param.statelist[0].data, "aGVsbG8=");
  assert.equal(last.param.statelist[0].textData, "APU");
  assert.equal(last.param.statelist[0].showtext, true);
});

test("encoder canvas feedback takes precedence over the Stream Deck Plus background icon", () => {
  const { bridge, ulanziMessages } = createBridge();
  bridge.handleUlanziMessage({ cmd: "add", uuid: actionUuid, key: "4", actionid: actionId });

  bridge.handleDeckMessage({
    event: "setFeedback",
    context,
    payload: { canvas: "data:image/png;base64,ZW5jb2Rlcg==" },
  });
  bridge.handleDeckMessage({
    event: "setImage",
    context,
    payload: { image: "data:image/png;base64,YmFja2dyb3VuZA==" },
  });

  const icon = ulanziMessages.at(-1).param.statelist[0];
  assert.equal(icon.data, "ZW5jb2Rlcg==");
});

test("inactive contexts defer image updates and flush the latest image when reactivated", () => {
  const { bridge, ulanziMessages } = createBridge();
  bridge.handleUlanziMessage({ cmd: "add", uuid: actionUuid, key: "4", actionid: actionId });
  bridge.handleUlanziMessage({
    cmd: "setactive",
    uuid: actionUuid,
    key: "4",
    actionid: actionId,
    active: false,
  });
  bridge.handleDeckMessage({
    event: "setImage",
    context,
    payload: { image: "data:image/png;base64,aW5hY3RpdmU=" },
  });
  assert.equal(ulanziMessages.length, 0);

  bridge.handleUlanziMessage({
    cmd: "setactive",
    uuid: actionUuid,
    key: "4",
    actionid: actionId,
    active: true,
  });
  assert.equal(ulanziMessages.length, 1);
  assert.equal(ulanziMessages[0].param.statelist[0].data, "aW5hY3RpdmU=");
});

test("saved Ulanzi parameters are delivered to the existing PilotsDeck settings event", () => {
  const { bridge, deckMessages, ulanziMessages } = createBridge();
  bridge.handleUlanziMessage({ cmd: "add", uuid: actionUuid, key: "4", actionid: actionId });

  bridge.handleUlanziMessage({
    cmd: "paramfromapp",
    uuid: actionUuid,
    key: "4",
    actionid: actionId,
    param: { settingsModel: { command: "updated" } },
  });
  bridge.handleDeckMessage({
    event: "setSettings",
    context,
    payload: { settingsModel: { command: "saved" } },
  });

  assert.equal(deckMessages.at(-1).event, "didReceiveSettings");
  assert.deepEqual(deckMessages.at(-1).payload.settings, {
    settingsModel: { command: "updated" },
  });
  assert.equal(ulanziMessages.at(-1).cmd, "setSettings");
  assert.equal(ulanziMessages.at(-1).uuid, actionUuid);
  assert.deepEqual(ulanziMessages.at(-1).settings, {
    settingsModel: { command: "saved" },
  });
});

test("Ulanzi inspector messages reach the existing PilotsDeck plugin handler", () => {
  const { bridge, deckMessages } = createBridge();
  bridge.handleUlanziMessage({ cmd: "add", uuid: actionUuid, key: "4", actionid: actionId });

  bridge.handleUlanziMessage({
    cmd: "sendToPlugin",
    uuid: actionUuid,
    key: "4",
    actionid: actionId,
    payload: { settings: "OpenDesigner" },
  });

  const message = deckMessages.at(-1);
  assert.equal(message.event, "sendToPlugin");
  assert.equal(message.action, `${ELGATO_PLUGIN_UUID}.action.switch`);
  assert.equal(message.context, context);
  assert.deepEqual(message.payload, { settings: "OpenDesigner" });
});

test("startup info matches the Elgato plugin handshake contract", () => {
  const info = getDeckStartupInfo();
  assert.equal(info.plugin.uuid, ELGATO_PLUGIN_UUID);
  assert.deepEqual(info.devices, []);
});
