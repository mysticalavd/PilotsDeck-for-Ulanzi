export const ULANZI_PLUGIN_UUID = "com.ulanzi.ulanzistudio.pilotsdeck";
export const ELGATO_PLUGIN_UUID = "com.extension.pilotsdeck";
export const VIRTUAL_DEVICE_ID = "ULANZI";

const ULANZI_TO_ELGATO_ACTION = new Map([
  [`${ULANZI_PLUGIN_UUID}.display`, `${ELGATO_PLUGIN_UUID}.action.display`],
  [`${ULANZI_PLUGIN_UUID}.displaySwitch`, `${ELGATO_PLUGIN_UUID}.action.display.switch`],
  [`${ULANZI_PLUGIN_UUID}.switch`, `${ELGATO_PLUGIN_UUID}.action.switch`],
  [`${ULANZI_PLUGIN_UUID}.switchDisplay`, `${ELGATO_PLUGIN_UUID}.action.switch.display`],
  [`${ULANZI_PLUGIN_UUID}.switchKorry`, `${ELGATO_PLUGIN_UUID}.action.switch.korry`],
  [`${ULANZI_PLUGIN_UUID}.displayRadio`, `${ELGATO_PLUGIN_UUID}.action.display.radio`],
  [`${ULANZI_PLUGIN_UUID}.displayGauge`, `${ELGATO_PLUGIN_UUID}.action.display.gauge`],
  [`${ULANZI_PLUGIN_UUID}.displayGaugeDual`, `${ELGATO_PLUGIN_UUID}.action.display.gauge.dual`],
  [`${ULANZI_PLUGIN_UUID}.meta`, `${ELGATO_PLUGIN_UUID}.action.meta`],
  [`${ULANZI_PLUGIN_UUID}.profileSwitcher`, `${ELGATO_PLUGIN_UUID}.action.profile.switcher`],
]);

const ULANZI_EVENT_TO_ELGATO_EVENT = new Map([
  ["keydown", "keyDown"],
  ["keyup", "keyUp"],
  ["dialdown", "dialDown"],
  ["dialup", "dialUp"],
  ["dialrotate", "dialRotate"],
]);

function decodeImageData(image) {
  if (typeof image !== "string")
    return "";

  const dataUri = image.match(/^data:image\/[^;]+;base64,\s*([\s\S]+)$/i);
  return (dataUri ? dataUri[1] : image).replace(/\s/g, "");
}

function makeContext(message) {
  return `${message.uuid}___${message.key}___${message.actionid}`;
}

function splitContext(context) {
  const [uuid, key, ...actionParts] = String(context ?? "").split("___");
  return {
    uuid: uuid ?? "",
    key: key ?? "",
    actionid: actionParts.join("___"),
  };
}

export class ProtocolBridge {
  constructor({ sendDeck, sendUlanzi, logger = console }) {
    this.sendDeck = sendDeck;
    this.sendUlanzi = sendUlanzi;
    this.logger = logger;
    this.contexts = new Map();
    this.deviceAnnounced = false;
  }

  handleUlanziMessage(message) {
    if (!message || typeof message.cmd !== "string")
      return;

    switch (message.cmd) {
      case "add":
        this.#addAction(message);
        break;
      case "clear":
        this.#clearActions(message.param);
        break;
      case "paramfromapp":
      case "paramfromplugin":
      case "didReceiveSettings":
        this.#sendSettingsToDeck(message);
        break;
      case "sendToPlugin":
        this.#sendPluginMessage(message);
        break;
      case "didReceiveGlobalSettings":
        this.sendDeck({
          event: "didReceiveGlobalSettings",
          context: ELGATO_PLUGIN_UUID,
          payload: { settings: message.settings ?? message.param ?? {} },
        });
        break;
      case "setactive":
        this.#setActive(message);
        break;
      case "run":
        // Ulanzi emits run between keydown and keyup for a short press. Those
        // two events carry the press/release semantics PilotsDeck consumes.
        break;
      default: {
        const event = ULANZI_EVENT_TO_ELGATO_EVENT.get(message.cmd);
        if (event)
          this.#sendInputEvent(event, message);
        break;
      }
    }
  }

  handleDeckMessage(message) {
    if (!message || typeof message.event !== "string")
      return;

    switch (message.event) {
      case "setImage":
        this.#setImage(message.context, message.payload?.image);
        break;
      case "setFeedback":
        this.#setFeedback(message.context, message.payload);
        break;
      case "setTitle":
        this.#setTitle(message.context, message.payload?.title);
        break;
      case "setState":
        this.#setState(message.context, message.payload?.state);
        break;
      case "setSettings":
        this.#sendActionCommand("setSettings", message.context, {
          settings: message.payload ?? {},
        });
        break;
      case "getSettings":
        this.#sendActionCommand("getSettings", message.context);
        break;
      case "setGlobalSettings":
        this.#sendUlanzi("setGlobalSettings", {
          settings: message.payload ?? {},
        });
        break;
      case "getGlobalSettings":
        this.#sendUlanzi("getGlobalSettings");
        break;
      case "sendToPropertyInspector":
        this.#sendActionCommand("sendToPropertyInspector", message.context, {
          payload: message.payload ?? {},
        });
        break;
      case "sendToPlugin":
        this.#sendPluginMessage(message);
        break;
      case "showAlert":
        this.#sendActionCommand("showAlert", message.context);
        break;
      case "showOk":
        this.#sendUlanzi("toast", { message: "PilotsDeck completed the action." });
        break;
      case "openUrl":
        this.#sendUlanzi("openurl", { url: message.payload?.url ?? "" });
        break;
      case "logMessage":
        this.#sendUlanzi("logMessage", {
          message: message.payload?.message ?? "",
          level: "info",
        });
        break;
      case "switchToProfile":
        this.logger.warn("Ulanzi bridge does not support Stream Deck profile switching.");
        this.#sendActionCommand("showAlert", message.context);
        break;
      case "setFeedbackLayout":
        this.logger.warn("PilotsDeck Stream Deck feedback layouts are not compatible with Ulanzi layouts.");
        break;
      default:
        this.logger.warn(`Unsupported PilotsDeck host command: ${message.event}`);
        break;
    }
  }

  #addAction(message) {
    const action = ULANZI_TO_ELGATO_ACTION.get(message.uuid);
    if (!action) {
      this.logger.warn(`Ignoring unknown Ulanzi action UUID: ${message.uuid}`);
      return;
    }

    const context = makeContext(message);
    if (this.contexts.has(context)) {
      this.sendDeck({
        event: "willDisappear",
        action: this.contexts.get(context).action,
        context,
        device: VIRTUAL_DEVICE_ID,
      });
    }

    const controller = message.controller === "Encoder" ? "Encoder" : "Keypad";
    this.contexts.set(context, {
      ...splitContext(context),
      action,
      controller,
      active: true,
      image: "",
      feedbackImage: "",
      title: "",
      state: 0,
    });

    if (!this.deviceAnnounced) {
      this.deviceAnnounced = true;
      this.sendDeck({
        event: "deviceDidConnect",
        device: VIRTUAL_DEVICE_ID,
        deviceInfo: {
          name: "Ulanzi",
          type: "StreamDeckVirtual",
          size: { columns: 1, rows: 1 },
        },
      });
    }

    this.sendDeck({
      event: "willAppear",
      action,
      context,
      device: VIRTUAL_DEVICE_ID,
      payload: {
        controller,
        settings: message.param ?? {},
      },
    });
  }

  #clearActions(items) {
    if (!Array.isArray(items))
      return;

    for (const item of items) {
      if (!item || typeof item.uuid !== "string")
        continue;

      const context = makeContext(item);
      const action = this.contexts.get(context)?.action
        ?? ULANZI_TO_ELGATO_ACTION.get(item.uuid);
      if (!action)
        continue;

      this.sendDeck({
        event: "willDisappear",
        action,
        context,
        device: VIRTUAL_DEVICE_ID,
      });
      this.contexts.delete(context);
    }
  }

  #sendSettingsToDeck(message) {
    const context = makeContext(message);
    const action = this.contexts.get(context)?.action
      ?? ULANZI_TO_ELGATO_ACTION.get(message.uuid);

    if (message.uuid === ULANZI_PLUGIN_UUID) {
      this.sendDeck({
        event: "didReceiveGlobalSettings",
        context: ELGATO_PLUGIN_UUID,
        payload: { settings: message.settings ?? message.param ?? {} },
      });
      return;
    }

    if (!action) {
      this.logger.warn(`Ignoring settings for unknown Ulanzi action: ${message.uuid}`);
      return;
    }

    this.sendDeck({
      event: "didReceiveSettings",
      action,
      context,
      device: VIRTUAL_DEVICE_ID,
      payload: { settings: message.param ?? message.settings ?? {} },
    });
  }

  #sendInputEvent(event, message) {
    const context = makeContext(message);
    const actionContext = this.contexts.get(context);
    const action = actionContext?.action
      ?? ULANZI_TO_ELGATO_ACTION.get(message.uuid);
    if (!action)
      return;

    const controller = event.startsWith("dial") ? "Encoder" : "Keypad";
    if (actionContext)
      actionContext.controller = controller;
    const payload = {
      controller,
      pressed: event === "keyDown" || event === "dialDown",
      hold: false,
    };

    if (event === "dialRotate") {
      const rotation = String(message.rotateEvent ?? "");
      payload.hold = rotation.startsWith("hold-");
      payload.pressed = payload.hold;
      payload.ticks = typeof message.ticks === "number" && Number.isFinite(message.ticks)
        ? message.ticks
        : rotation.endsWith("right") ? 1 : -1;
    }

    this.sendDeck({
      event,
      action,
      context,
      device: VIRTUAL_DEVICE_ID,
      payload,
    });
  }

  #getContext(context) {
    const existing = this.contexts.get(context);
    if (existing)
      return existing;

    const identity = splitContext(context);
    const action = ULANZI_TO_ELGATO_ACTION.get(identity.uuid);
    if (!action)
      return null;

    const created = {
      ...identity,
      action,
      controller: "Keypad",
      active: true,
      image: "",
      feedbackImage: "",
      title: "",
      state: 0,
    };
    this.contexts.set(context, created);
    return created;
  }

  #setImage(context, image) {
    const target = this.#getContext(context);
    if (!target)
      return;
    target.image = decodeImageData(image);
    this.#sendIconState(target);
  }

  #setActive(message) {
    if (typeof message.active !== "boolean")
      return;

    const context = message.context ?? makeContext(message);
    const target = this.#getContext(context);
    if (!target)
      return;

    target.active = message.active;
    if (target.active)
      this.#sendIconState(target);
  }

  #setFeedback(context, feedback) {
    const target = this.#getContext(context);
    if (!target || !feedback || typeof feedback !== "object")
      return;

    const image = Object.values(feedback).find(value =>
      typeof value === "string" && value.startsWith("data:image/"));
    if (!image)
      return;

    target.controller = "Encoder";
    target.feedbackImage = decodeImageData(image);
    this.#sendIconState(target);
  }

  #setTitle(context, title) {
    const target = this.#getContext(context);
    if (!target)
      return;
    target.title = typeof title === "string" ? title : "";
    this.#sendIconState(target);
  }

  #setState(context, state) {
    const target = this.#getContext(context);
    if (!target)
      return;
    target.state = Number.isInteger(state) ? state : 0;
    this.#sendIconState(target, true);
  }

  #sendIconState(target, useManifestState = false) {
    if (!target.active)
      return;

    const image = target.controller === "Encoder"
      ? target.feedbackImage || target.image
      : target.image;
    const icon = image
      ? { type: 1, data: image }
      : { type: 0, state: useManifestState ? target.state : 0 };

    this.#sendUlanzi("state", {
      param: {
        statelist: [{
          uuid: target.uuid,
          key: target.key,
          actionid: target.actionid,
          ...icon,
          textData: target.title,
          showtext: Boolean(target.title),
        }],
      },
    });
  }

  #sendPluginMessage(message) {
    const context = message.context ?? makeContext(message);
    const target = this.#getContext(context);
    if (!target) {
      this.logger.warn(`Cannot forward property inspector message for context: ${context}`);
      return;
    }

    this.sendDeck({
      event: "sendToPlugin",
      action: target.action,
      context,
      device: VIRTUAL_DEVICE_ID,
      payload: message.payload ?? {},
    });
  }

  #sendActionCommand(cmd, context, extra = {}) {
    const target = this.#getContext(context);
    if (!target) {
      this.logger.warn(`Cannot send ${cmd} for unknown PilotsDeck context: ${context}`);
      return;
    }

    this.#sendUlanzi(cmd, {
      uuid: target.uuid,
      key: target.key,
      actionid: target.actionid,
      ...extra,
    });
  }

  #sendUlanzi(cmd, params = {}) {
    this.sendUlanzi({
      cmd,
      uuid: ULANZI_PLUGIN_UUID,
      key: "",
      actionid: "",
      ...params,
    });
  }
}

export function getDeckStartupInfo() {
  return {
    application: {
      font: "Arial",
      language: "en",
      platform: "windows",
      platformVersion: "10",
      version: "3.0.11",
    },
    plugin: {
      uuid: ELGATO_PLUGIN_UUID,
      version: "0.9.9.0",
    },
    devicePixelRatio: 1,
    colors: {
      buttonPressedBackgroundColor: "#000000",
      buttonPressedBorderColor: "#000000",
      buttonPressedTextColor: "#ffffff",
      disabledColor: "#808080",
      highlightColor: "#00a8ff",
      mouseDownColor: "#ffffff",
    },
    devices: [],
  };
}

export function getActionUuids() {
  return [...ULANZI_TO_ELGATO_ACTION.keys()];
}

export function getContextIdentity(context) {
  return splitContext(context);
}
