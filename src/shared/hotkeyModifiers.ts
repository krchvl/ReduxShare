export const HOTKEY_MODIFIER_ORDER = ["ctrl", "alt", "shift", "meta"] as const;

export type HotkeyModifier = (typeof HOTKEY_MODIFIER_ORDER)[number];

const MODIFIER_ALIASES: Record<string, HotkeyModifier> = {
  alt: "alt",
  cmd: "meta",
  command: "meta",
  control: "ctrl",
  ctrl: "ctrl",
  meta: "meta",
  option: "alt",
  shift: "shift",
  super: "meta",
  win: "meta",
};

const MODIFIER_KEY_PROPERTIES: Record<
  HotkeyModifier,
  "ctrlKey" | "altKey" | "shiftKey" | "metaKey"
> = {
  ctrl: "ctrlKey",
  alt: "altKey",
  shift: "shiftKey",
  meta: "metaKey",
};

const MODIFIER_LABELS: Record<HotkeyModifier, string> = {
  ctrl: "Ctrl",
  alt: "Alt",
  shift: "Shift",
  meta: "Win",
};

function isMacPlatform() {
  return typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
}

export function parseHotkeyModifiers(value: unknown): HotkeyModifier[] {
  if (typeof value !== "string") {
    return [];
  }

  const requested = new Set(
    value
      .toLowerCase()
      .split("+")
      .map((part) => MODIFIER_ALIASES[part.trim()]),
  );

  return HOTKEY_MODIFIER_ORDER.filter((modifier) => requested.has(modifier));
}

export function normalizeHotkeyModifiers(value: unknown): string {
  return parseHotkeyModifiers(value).join("+");
}

export function getEventHotkeyModifiers(
  event: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey">,
): string {
  return HOTKEY_MODIFIER_ORDER.filter((modifier) => event[MODIFIER_KEY_PROPERTIES[modifier]]).join(
    "+",
  );
}

export function formatHotkeyLabel(
  key: string,
  modifiers: unknown,
  isMac = isMacPlatform(),
): string {
  const labels = parseHotkeyModifiers(modifiers).map((modifier) =>
    modifier === "meta" && isMac ? "Cmd" : MODIFIER_LABELS[modifier],
  );

  return [...labels, key].join("+");
}
