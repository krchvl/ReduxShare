import attemptStatusPanelMedia from "../assets/help/attemptStatusPanel.webm";
import attemptStatusPanelPoster from "../assets/help/attemptStatusPanel.webp";
import autoselectAvgMedia from "../assets/help/autoselectAvg.webm";
import autoselectAvgPoster from "../assets/help/autoselectAvg.webp";
import hotkeyMedia from "../assets/help/hotkey.webm";
import hotkeyPoster from "../assets/help/hotkey.webp";
import humanMedia from "../assets/help/human.webm";
import humanPoster from "../assets/help/human.webp";

export const HELP_HINT_IDS = [
  "autoselectAvg",
  "human",
  "attemptStatusPanel",
  "hotkey",
] as const;

export type SettingHelpId = (typeof HELP_HINT_IDS)[number];

export const HELP_MEDIA: Record<SettingHelpId, string> = {
  autoselectAvg: autoselectAvgMedia,
  human: humanMedia,
  attemptStatusPanel: attemptStatusPanelMedia,
  hotkey: hotkeyMedia,
};

export const HELP_POSTERS: Record<SettingHelpId, string> = {
  autoselectAvg: autoselectAvgPoster,
  human: humanPoster,
  attemptStatusPanel: attemptStatusPanelPoster,
  hotkey: hotkeyPoster,
};
