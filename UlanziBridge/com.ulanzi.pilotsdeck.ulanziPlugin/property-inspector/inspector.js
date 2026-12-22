const PLUGIN_UUID = "com.ulanzi.ulanzistudio.pilotsdeck";
const query = new URLSearchParams(window.location.search);
const uuid = query.get("uuid");
const key = query.get("key") ?? "";
const actionid = query.get("actionid") ?? "";
const address = query.get("address") ?? "127.0.0.1";
const port = query.get("port") ?? "3906";
const actionKey = uuid?.startsWith(`${PLUGIN_UUID}.`)
  ? uuid.slice(PLUGIN_UUID.length + 1)
  : "";

const form = document.querySelector("#form");
const title = document.querySelector("#action-title");
const intro = document.querySelector("#intro");
const textarea = document.querySelector("#settings");
const status = document.querySelector("#status");
const advancedStatus = document.querySelector("#advanced-status");
const openDesigner = document.querySelector("#open-designer");
const advancedSettings = document.querySelector("#advanced-settings");
const saveButton = document.querySelector("#save");
const socket = new WebSocket(`ws://${address}:${port}`);

const commandTypes = [
  ["FSUIPC: Macro", 0],
  ["FSUIPC: Script", 1],
  ["FSUIPC: Control", 2],
  ["MSFS/FSUIPC: L-Var", 3],
  ["FSUIPC: Offset", 4],
  ["FSUIPC: vJoy", 6],
  ["All Sims: vJoy Driver", 7],
  ["MSFS: H-Var (HTML event)", 8],
  ["MSFS: Calculator/RPN code", 9],
  ["X-Plane: Command", 10],
  ["X-Plane: DataRef", 11],
  ["MSFS: A-Var (SimVar)", 12],
  ["MSFS: B-Var (InputEvent)", 13],
  ["All Sims: Lua function", 14],
  ["All Sims: Internal variable", 15],
  ["MSFS: K-Var (SimEvent)", 16],
];

const gaugeOrientations = [
  ["Right", 0],
  ["Up", -90],
  ["Down", 90],
  ["Left", 180],
];

const commandFields = [
  {
    key: "ActionType",
    label: "Command type",
    type: "select",
    options: commandTypes,
    default: 3,
    help: "Choose the simulator or command system used by this action.",
  },
  {
    key: "AddressAction",
    label: "Command address",
    type: "text",
    help: "Enter the address or command in PilotsDeck's usual format.",
  },
];

const displayFields = [
  {
    key: "Address",
    label: "Value address",
    type: "text",
    help: "Variable or value to display, using PilotsDeck's normal address syntax.",
  },
  { key: "Scalar", label: "Scale value by", type: "text", default: "1" },
  { key: "Format", label: "Number/text format", type: "text" },
  { key: "DecodeBCD", label: "Decode BCD value", type: "checkbox" },
];

const appearanceFields = [
  {
    key: "DefaultImage",
    label: "Background image",
    type: "text",
    help: "Image path relative to the PilotsDeck plugin folder, for example Images/Empty.png.",
  },
  { key: "FontSize", label: "Font size", type: "text", default: "12" },
  {
    key: "FontColor",
    label: "Font color",
    type: "color",
    default: "#ffffff",
  },
];

const schemas = {
  display: {
    name: "Display Value (Deprecated)",
    modelKey: "settingsModel",
    sections: [
      { title: "Value to display", fields: displayFields },
      {
        title: "Appearance",
        fields: [
          ...appearanceFields,
          { key: "DrawBox", label: "Draw a box around the value", type: "checkbox" },
          { key: "BoxColor", label: "Box color", type: "color", default: "#ffffff" },
        ],
      },
    ],
  },
  displaySwitch: {
    name: "Display Value",
    modelKey: "settingsModel",
    sections: [
      { title: "Value to display", fields: displayFields },
      {
        title: "Button command",
        fields: [
          ...commandFields,
          { key: "AddressActionOff", label: "Command on release (optional)", type: "text" },
          { key: "ToggleSwitch", label: "Toggle command", type: "checkbox" },
        ],
      },
      { title: "Appearance", fields: appearanceFields },
    ],
  },
  switch: {
    name: "Simple Button",
    modelKey: "settingsModel",
    sections: [
      {
        title: "Button command",
        fields: [
          ...commandFields,
          { key: "AddressActionOff", label: "Command on release (optional)", type: "text" },
          { key: "ToggleSwitch", label: "Toggle command", type: "checkbox" },
          { key: "HoldSwitch", label: "Hold command while key is pressed", type: "checkbox" },
          { key: "HasLongPress", label: "Use a separate long-press command", type: "checkbox" },
          {
            key: "ActionTypeLong",
            label: "Long-press command type",
            type: "select",
            options: commandTypes,
            default: 3,
          },
          { key: "AddressActionLong", label: "Long-press command address", type: "text" },
        ],
      },
      {
        title: "Appearance",
        fields: [
          { key: "DefaultImage", label: "Button image", type: "text", default: "Images/Switch.png",
            help: "Image path relative to the PilotsDeck plugin folder, for example Images/Switch.png." },
        ],
      },
    ],
  },
  switchDisplay: {
    name: "Dynamic Button",
    modelKey: "settingsModel",
    sections: [
      { title: "Display state", fields: [
        ...displayFields,
        { key: "OnState", label: "On value", type: "text" },
        { key: "OffState", label: "Off value", type: "text" },
      ] },
      { title: "Button command", fields: [
        ...commandFields,
        { key: "ToggleSwitch", label: "Toggle command", type: "checkbox" },
      ] },
      { title: "Appearance", fields: [
        ...appearanceFields,
        { key: "OnImage", label: "On image", type: "text" },
        { key: "OffImage", label: "Off image", type: "text" },
      ] },
    ],
  },
  switchKorry: {
    name: "Korry Button",
    modelKey: "settingsModel",
    sections: [
      { title: "Top indicator", fields: [
        { key: "AddressTop", label: "Top value address", type: "text" },
        { key: "TopState", label: "Top active value", type: "text" },
        { key: "TopImage", label: "Top image", type: "text" },
      ] },
      { title: "Bottom indicator", fields: [
        { key: "AddressBot", label: "Bottom value address", type: "text" },
        { key: "BotState", label: "Bottom active value", type: "text" },
        { key: "BotImage", label: "Bottom image", type: "text" },
      ] },
      { title: "Button command", fields: commandFields },
    ],
  },
  displayRadio: {
    name: "COM Radio",
    modelKey: "settingsModel",
    sections: [
      { title: "Radio values", fields: [
        { key: "AddressRadioActiv", label: "Active frequency address", type: "text" },
        { key: "AddressRadioStandby", label: "Standby frequency address", type: "text" },
        { key: "Scalar", label: "Scale value by", type: "text", default: "1" },
        { key: "Format", label: "Frequency format", type: "text" },
        { key: "StbyHasDiffFormat", label: "Use a separate standby format", type: "checkbox" },
        { key: "ScalarStby", label: "Standby scale", type: "text", default: "1" },
        { key: "FormatStby", label: "Standby format", type: "text" },
      ] },
      { title: "Appearance", fields: appearanceFields },
      { title: "Button command", fields: commandFields },
    ],
  },
  displayGauge: {
    name: "Display Gauge",
    modelKey: "settingsModel",
    sections: [
      { title: "Gauge value", fields: [
        ...displayFields,
        { key: "MinimumValue", label: "Minimum value", type: "text", default: "0" },
        { key: "MaximumValue", label: "Maximum value", type: "text", default: "100" },
        { key: "BarOrientation", label: "Gauge direction", type: "select", options: gaugeOrientations, default: 0 },
      ] },
      { title: "Appearance", fields: [
        ...appearanceFields,
        { key: "DrawArc", label: "Draw an arc instead of a bar", type: "checkbox" },
        { key: "GaugeColor", label: "Gauge color", type: "color", default: "#006400" },
        { key: "ShowText", label: "Show the value as text", type: "checkbox", default: true },
      ] },
      { title: "Button command (optional)", fields: commandFields },
    ],
  },
  displayGaugeDual: {
    name: "Display Gauge (Dual)",
    modelKey: "settingsModel",
    sections: [
      { title: "Gauge values", fields: [
        { key: "Address", label: "First value address", type: "text" },
        { key: "Address2", label: "Second value address", type: "text" },
        { key: "MinimumValue", label: "Minimum value", type: "text", default: "0" },
        { key: "MaximumValue", label: "Maximum value", type: "text", default: "100" },
        { key: "BarOrientation", label: "Gauge direction", type: "select", options: gaugeOrientations, default: 0 },
      ] },
      { title: "Appearance", fields: [
        ...appearanceFields,
        { key: "DrawArc", label: "Draw arcs instead of bars", type: "checkbox" },
        { key: "GaugeColor", label: "Gauge color", type: "color", default: "#006400" },
        { key: "ShowText", label: "Show values as text", type: "checkbox", default: true },
      ] },
    ],
  },
};

let currentSettings = {};
const schema = schemas[actionKey];
const isComposite = actionKey === "meta";
const isProfileSwitcher = actionKey === "profileSwitcher";

openDesigner.hidden = !isComposite;

function send(cmd, fields = {}) {
  if (socket.readyState !== WebSocket.OPEN) {
    status.textContent = "Not connected to Ulanzi Studio.";
    return false;
  }

  socket.send(JSON.stringify({
    cmd,
    uuid,
    key,
    actionid,
    ...fields,
  }));
  return true;
}

function normalizeSettings(settings) {
  if (typeof settings === "string") {
    try {
      settings = JSON.parse(settings);
    } catch {
      return {};
    }
  }
  return settings && typeof settings === "object" && !Array.isArray(settings)
    ? JSON.parse(JSON.stringify(settings))
    : {};
}

function makeField(field, model) {
  const wrapper = document.createElement("div");
  wrapper.className = field.type === "checkbox" ? "field check" : "field";

  const value = model[field.key] ?? field.default ?? "";
  let control;

  if (field.type === "select") {
    control = document.createElement("select");
    for (const [label, optionValue] of field.options) {
      const option = document.createElement("option");
      option.value = String(optionValue);
      option.textContent = label;
      control.append(option);
    }
    control.value = String(value);
  } else if (field.type === "textarea") {
    control = document.createElement("textarea");
    control.value = String(value);
  } else if (field.type === "checkbox") {
    control = document.createElement("input");
    control.type = "checkbox";
    control.checked = Boolean(value);
  } else {
    control = document.createElement("input");
    control.type = field.type === "color" ? "color" : "text";
    control.value = field.type === "color" && !/^#[\da-f]{6}$/i.test(String(value))
      ? (field.default ?? "#ffffff")
      : String(value);
    if (field.placeholder)
      control.placeholder = field.placeholder;
  }

  control.dataset.setting = field.key;
  const label = document.createElement("label");
  if (field.type === "checkbox") {
    control.id = `setting-${field.key}`;
    label.htmlFor = control.id;
    label.textContent = field.label;
    wrapper.append(control, label);
  } else {
    label.htmlFor = `setting-${field.key}`;
    control.id = label.htmlFor;
    label.textContent = field.label;
    wrapper.append(label, control);
  }

  if (field.help) {
    const help = document.createElement("small");
    help.textContent = field.help;
    wrapper.append(help);
  }
  return wrapper;
}

function renderSettings(settings) {
  currentSettings = normalizeSettings(settings);
  textarea.value = JSON.stringify(currentSettings, null, 2);
  form.replaceChildren();

  if (schema) {
    title.textContent = schema.name;
    const model = currentSettings[schema.modelKey] ?? {};
    for (const sectionDefinition of schema.sections) {
      const section = document.createElement("section");
      section.className = "section";
      const heading = document.createElement("h2");
      heading.textContent = sectionDefinition.title;
      section.append(heading);
      for (const field of sectionDefinition.fields)
        section.append(makeField(field, model));
      form.append(section);
    }
    intro.textContent = "Edit these fields, then save. Leave optional addresses blank if you do not use them.";
  } else if (isComposite) {
    title.textContent = "Composite Action";
    intro.textContent = "Open the Composite Designer in PilotsDeck to edit this action. Its full visual editor is not yet ported to Ulanzi.";
  } else if (isProfileSwitcher) {
    title.textContent = "Profile Switcher";
    intro.textContent = "Profile switching is not supported by the current Ulanzi bridge.";
  } else {
    title.textContent = "PilotsDeck settings";
    intro.textContent = "This action does not yet have a dedicated settings form.";
  }

  saveButton.hidden = !schema && !isComposite;
  advancedSettings.hidden = !schema && !isComposite;
  document.querySelector("#apply-json").hidden = !schema;
}

function collectFormSettings() {
  const next = normalizeSettings(currentSettings);
  if (!schema)
    return next;

  const model = normalizeSettings(next[schema.modelKey]);
  for (const control of form.querySelectorAll("[data-setting]")) {
    const field = schema.sections.flatMap(section => section.fields)
      .find(item => item.key === control.dataset.setting);
    if (!field)
      continue;

    if (field.type === "checkbox")
      model[field.key] = control.checked;
    else if (field.type === "select")
      model[field.key] = Number(control.value);
    else
      model[field.key] = control.value;
  }
  next[schema.modelKey] = model;
  return next;
}

socket.addEventListener("open", () => {
  if (!uuid) {
    status.textContent = "Missing action UUID in inspector URL.";
    return;
  }
  send("connected", { code: 0 });
  send("getSettings");
  status.textContent = "Connected. Settings will load when the action is selected.";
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
      || message.cmd === "didReceiveSettings" || message.cmd === "setSettings") {
    renderSettings(message.param ?? message.settings ?? {});
    status.textContent = "Settings loaded.";
  } else if (message.cmd === "sendToPropertyInspector") {
    status.textContent = "PilotsDeck updated the inspector.";
  }
});

socket.addEventListener("error", () => {
  status.textContent = "Could not connect to Ulanzi Studio.";
});

socket.addEventListener("close", () => {
  status.textContent = "Disconnected from Ulanzi Studio.";
});

document.querySelector("#save").addEventListener("click", () => {
  currentSettings = collectFormSettings();
  textarea.value = JSON.stringify(currentSettings, null, 2);
  if (send("paramfromplugin", { param: currentSettings }))
    status.textContent = "Settings sent to PilotsDeck.";
});

document.querySelector("#apply-json").addEventListener("click", () => {
  try {
    renderSettings(JSON.parse(textarea.value));
    advancedStatus.textContent = "JSON applied to the form. Save settings to send it to PilotsDeck.";
  } catch (error) {
    advancedStatus.textContent = `Invalid JSON: ${error.message}`;
  }
});

openDesigner.addEventListener("click", () => {
  if (send("sendToPlugin", { payload: { settings: "OpenDesigner" } }))
    status.textContent = "Opening the Composite Designer…";
});

renderSettings({});
