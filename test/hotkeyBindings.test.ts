import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MainScreen } from "../src/components/MainScreen";
import { I18nProvider } from "../src/i18n/react";
import { DEFAULT_SETTINGS, DEFAULT_UPDATE_STATE, type Settings } from "../src/types";
import { formatHotkeyBindingFromKeyboardEvent } from "../src/lib/hotkeys";
import {
  formatHotkeyLabel,
  normalizeHotkeyModifiers,
  parseHotkeyModifiers,
} from "../src/shared/hotkeyModifiers";
import {
  formatStoredHotkeyLabel,
  hotkeyMatchesEvent,
  normalizeHotkeyBinding,
} from "../src/content/quizAttempt/hotkeys";
import { syncAnswerWidgetHotkey } from "../src/content/quizAttempt";
import { setCurrentStoredState } from "../src/state";
import { syncLanguage, syncContentUi } from "../src/logic/runtime";
import { getQuizAttemptTestApi } from "./helpers/quizAttemptApi";
import { loadQuestionFixture } from "./helpers/fixtures";

function keyEvent(init: KeyboardEventInit) {
  return new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
}

describe("hotkey modifier helpers", () => {
  it("normalizes modifiers into a canonical order and drops unknown parts", () => {
    expect(normalizeHotkeyModifiers(undefined)).toBe("");
    expect(normalizeHotkeyModifiers(["ctrl"])).toBe("");
    expect(normalizeHotkeyModifiers("shift + ctrl")).toBe("ctrl+shift");
    expect(normalizeHotkeyModifiers("Command")).toBe("meta");
    expect(normalizeHotkeyModifiers("ctrl+bogus+alt+ctrl")).toBe("ctrl+alt");
    expect(parseHotkeyModifiers("alt")).toEqual(["alt"]);
  });

  it("formats the binding label with platform-specific meta naming", () => {
    expect(formatHotkeyLabel("R", "")).toBe("R");
    expect(formatHotkeyLabel("K", "shift+ctrl")).toBe("Ctrl+Shift+K");
    expect(formatHotkeyLabel("R", "meta", true)).toBe("Cmd+R");
    expect(formatHotkeyLabel("R", "meta", false)).toBe("Win+R");
  });
});

describe("popup hotkey recorder", () => {
  it("captures plain keys without modifiers", () => {
    expect(formatHotkeyBindingFromKeyboardEvent(keyEvent({ key: "r", code: "KeyR" }))).toEqual({
      label: "R",
      code: "KeyR",
      modifiers: "",
    });
  });

  it("captures key combinations with every modifier", () => {
    expect(
      formatHotkeyBindingFromKeyboardEvent(
        keyEvent({ key: "R", code: "KeyR", ctrlKey: true, shiftKey: true }),
      ),
    ).toEqual({ label: "R", code: "KeyR", modifiers: "ctrl+shift" });
    expect(
      formatHotkeyBindingFromKeyboardEvent(
        keyEvent({ key: "r", code: "KeyR", altKey: true, metaKey: true }),
      ),
    ).toEqual({ label: "R", code: "KeyR", modifiers: "alt+meta" });
  });

  it("matches by physical code regardless of the keyboard layout", () => {
    expect(
      formatHotkeyBindingFromKeyboardEvent(keyEvent({ key: "к", code: "KeyR", ctrlKey: true })),
    ).toEqual({ label: "R", code: "KeyR", modifiers: "ctrl" });
  });

  it("ignores lone modifier keys", () => {
    expect(
      formatHotkeyBindingFromKeyboardEvent(
        keyEvent({ key: "Control", code: "ControlLeft", ctrlKey: true }),
      ),
    ).toBeNull();
    expect(
      formatHotkeyBindingFromKeyboardEvent(
        keyEvent({ key: "Shift", code: "ShiftLeft", shiftKey: true }),
      ),
    ).toBeNull();
  });
});

describe("page hotkey matcher", () => {
  it("defaults to the plain R binding for settings stored before modifiers existed", () => {
    expect(normalizeHotkeyBinding(undefined)).toEqual({ key: "R", code: "KeyR", modifiers: "" });
    expect(normalizeHotkeyBinding({ hotkey: "K" })).toEqual({
      key: "K",
      code: "KeyK",
      modifiers: "",
    });
  });

  it("requires the exact modifier set of the binding", () => {
    const plain = normalizeHotkeyBinding({ hotkey: "R", hotkeyCode: "KeyR" });

    expect(hotkeyMatchesEvent(plain, keyEvent({ key: "r", code: "KeyR" }))).toBe(true);
    expect(hotkeyMatchesEvent(plain, keyEvent({ key: "R", code: "KeyR", shiftKey: true }))).toBe(
      false,
    );
    expect(hotkeyMatchesEvent(plain, keyEvent({ key: "r", code: "KeyR", ctrlKey: true }))).toBe(
      false,
    );

    const combo = normalizeHotkeyBinding({
      hotkey: "R",
      hotkeyCode: "KeyR",
      hotkeyModifiers: "shift+ctrl",
    });

    expect(
      hotkeyMatchesEvent(
        combo,
        keyEvent({ key: "R", code: "KeyR", ctrlKey: true, shiftKey: true }),
      ),
    ).toBe(true);
    expect(hotkeyMatchesEvent(combo, keyEvent({ key: "r", code: "KeyR" }))).toBe(false);
    expect(hotkeyMatchesEvent(combo, keyEvent({ key: "r", code: "KeyR", ctrlKey: true }))).toBe(
      false,
    );
  });

  it("ignores key repeats and composition events", () => {
    const plain = normalizeHotkeyBinding(undefined);

    expect(hotkeyMatchesEvent(plain, keyEvent({ key: "r", code: "KeyR", repeat: true }))).toBe(
      false,
    );
    expect(hotkeyMatchesEvent(plain, keyEvent({ key: "r", code: "KeyR" }))).toBe(true);
    expect(hotkeyMatchesEvent(plain, keyEvent({ key: "r", code: "KeyR", isComposing: true }))).toBe(
      false,
    );
  });

  it("labels the stored binding for tooltips", () => {
    expect(formatStoredHotkeyLabel({ key: "K", code: "KeyK", modifiers: "ctrl+shift" })).toBe(
      "Ctrl+Shift+K",
    );
  });
});

describe("MainScreen hotkey binding", () => {
  let root: Root | null = null;
  let container: HTMLElement | null = null;

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    document.body.innerHTML = "";
    container = null;
  });

  function clickTab(label: string) {
    const tab = Array.from(container!.querySelectorAll<HTMLButtonElement>(".settings-tab")).find(
      (candidate) => candidate.querySelector(".settings-tab__label")?.textContent === label,
    );

    if (!tab) {
      throw new Error(`Tab "${label}" is not rendered`);
    }

    act(() => {
      tab.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  }

  function renderExtraTab(settings: Settings = DEFAULT_SETTINGS) {
    const onSettingsChange = vi.fn<(settings: Settings) => void>();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        createElement(
          I18nProvider,
          { language: "ru" },
          createElement(MainScreen, {
            settings,
            updateState: DEFAULT_UPDATE_STATE,
            isCheckingUpdates: false,
            onSettingsChange,
            onCheckUpdates: () => {},
            onResetSettings: () => {},
            onLogout: () => {},
          }),
        ),
      );
    });

    clickTab("Прочее");
    return onSettingsChange;
  }

  function getHotkeyButton() {
    const button = container!.querySelector<HTMLButtonElement>(".hotkey-button");
    expect(button).toBeInstanceOf(HTMLButtonElement);
    return button as HTMLButtonElement;
  }

  function startBinding() {
    act(() => {
      getHotkeyButton().click();
    });
  }

  it("enters binding mode from the extra tab and moves focus onto the button", () => {
    renderExtraTab();
    const button = getHotkeyButton();
    expect(button.textContent).toBe("R");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.tabIndex).toBe(0);

    startBinding();

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toBe("...");
    expect(document.activeElement).toBe(button);
  });

  it("binds a key combination and leaves binding mode", () => {
    const onSettingsChange = renderExtraTab();
    const button = getHotkeyButton();
    startBinding();

    act(() => {
      window.dispatchEvent(keyEvent({ key: "K", code: "KeyK", ctrlKey: true, shiftKey: true }));
    });

    expect(onSettingsChange).toHaveBeenCalledTimes(1);
    const nextSettings = onSettingsChange.mock.calls[0]![0];
    expect({
      hotkey: nextSettings.hotkey,
      hotkeyCode: nextSettings.hotkeyCode,
      hotkeyModifiers: nextSettings.hotkeyModifiers,
    }).toEqual({ hotkey: "K", hotkeyCode: "KeyK", hotkeyModifiers: "ctrl+shift" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(document.activeElement).not.toBe(button);
  });

  it("ignores lone modifiers and cancels on Escape", () => {
    const onSettingsChange = renderExtraTab();
    const button = getHotkeyButton();
    startBinding();

    act(() => {
      window.dispatchEvent(keyEvent({ key: "Control", code: "ControlLeft", ctrlKey: true }));
    });
    expect(button.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      window.dispatchEvent(keyEvent({ key: "Escape", code: "Escape" }));
    });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(onSettingsChange).not.toHaveBeenCalled();
  });

  it("shows the stored combination on the button", () => {
    renderExtraTab({
      ...DEFAULT_SETTINGS,
      hotkey: "K",
      hotkeyCode: "KeyK",
      hotkeyModifiers: "ctrl",
    });
    expect(getHotkeyButton().textContent).toBe("Ctrl+K");
  });

  it("cancels binding when the section is left", () => {
    renderExtraTab();
    startBinding();
    expect(getHotkeyButton().getAttribute("aria-pressed")).toBe("true");

    clickTab("Основные");
    clickTab("Прочее");

    expect(getHotkeyButton().getAttribute("aria-pressed")).toBe("false");
  });

  it("preserves a newly bound hotkey when delayed AI autosave fires before rerender", async () => {
    vi.useFakeTimers();
    const initialSettings: Settings = {
      ...DEFAULT_SETTINGS,
      ai: {
        ...DEFAULT_SETTINGS.ai,
        accessMode: "custom",
        provider: "google",
        apiKey: "",
        model: "gemini-2.5-flash",
        connectionVerified: false,
        verifiedAt: null,
      },
    };
    const appliedPatches: Array<(current: Settings) => Settings> = [];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => {
      root?.render(
        createElement(
          I18nProvider,
          { language: "ru" },
          createElement(MainScreen, {
            settings: initialSettings,
            updateState: DEFAULT_UPDATE_STATE,
            isCheckingUpdates: false,
            onSettingsChange: vi.fn(),
            onSettingsPatch: (patch) => {
              appliedPatches.push((current) => ({ ...current, ...patch }));
            },
            onCheckUpdates: () => {},
            onResetSettings: () => {},
            onLogout: () => {},
          }),
        ),
      );
    });

    const originalSendMessage = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = ((
      message: { type?: string },
      callback?: (response: unknown) => void,
    ) => {
      if (message?.type === "REDUXSHARE_TEST_AI_CONNECTION") {
        callback?.({ ok: true, answer: "OK" });
      }
    }) as typeof chrome.runtime.sendMessage;

    try {
      clickTab("ИИ");
      const apiKeyInput = container!.querySelector<HTMLInputElement>(".ai-input[type='password']");
      expect(apiKeyInput).toBeInstanceOf(HTMLInputElement);

      act(() => {
        const valueSetter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set;
        valueSetter?.call(apiKeyInput, "sk-test-key");
        apiKeyInput!.dispatchEvent(new Event("input", { bubbles: true }));
      });

      const testButton = Array.from(container!.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent === "Проверить",
      );
      expect(testButton).toBeInstanceOf(HTMLButtonElement);

      await act(async () => {
        testButton!.click();
        await Promise.resolve();
      });

      clickTab("Прочее");
      startBinding();

      act(() => {
        window.dispatchEvent(keyEvent({ key: "K", code: "KeyK", ctrlKey: true }));
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });

      expect(appliedPatches).toHaveLength(2);
      let current = initialSettings;
      for (const apply of appliedPatches) {
        current = apply(current);
      }

      expect({
        hotkey: current.hotkey,
        hotkeyCode: current.hotkeyCode,
        hotkeyModifiers: current.hotkeyModifiers,
      }).toEqual({
        hotkey: "K",
        hotkeyCode: "KeyK",
        hotkeyModifiers: "ctrl",
      });
      expect(current.ai.apiKey).toBe("sk-test-key");
      expect(current.ai.connectionVerified).toBe(true);
    } finally {
      chrome.runtime.sendMessage = originalSendMessage;
      vi.useRealTimers();
    }
  });
});

describe("R-widget hotkey listener", () => {
  function pageState(hotkeyModifiers: string) {
    return {
      settings: {
        extensionEnabled: true,
        language: "ru",
        themeId: "standard",
        hotkey: "R",
        hotkeyCode: "KeyR",
        hotkeyModifiers,
      },
      authSession: null,
    };
  }

  function getFirstWidgetHost() {
    const host = document.querySelector<HTMLElement>('[data-reduxshare-answer-widget="true"]');
    expect(host).toBeInstanceOf(HTMLElement);
    return host as HTMLElement;
  }

  it("toggles the widgets only on the stored combination", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("multichoice", "attempt");
    document
      .querySelectorAll('[data-reduxshare-answer-widget="true"]')
      .forEach((node) => node.remove());
    const state = pageState("ctrl+shift");
    api.setStoredState(state);
    setCurrentStoredState(state);
    syncLanguage(state);
    syncContentUi();
    syncAnswerWidgetHotkey(state);
    api.mountAnswerWidgets();

    expect(getFirstWidgetHost().hidden).toBe(false);

    document.dispatchEvent(keyEvent({ key: "r", code: "KeyR" }));
    expect(getFirstWidgetHost().hidden).toBe(false);

    document.dispatchEvent(keyEvent({ key: "R", code: "KeyR", ctrlKey: true, shiftKey: true }));
    expect(getFirstWidgetHost().hidden).toBe(true);

    document.dispatchEvent(keyEvent({ key: "R", code: "KeyR", ctrlKey: true, shiftKey: true }));
    expect(getFirstWidgetHost().hidden).toBe(false);
  });

  it("picks up a changed combination from storage", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("multichoice", "attempt");
    document
      .querySelectorAll('[data-reduxshare-answer-widget="true"]')
      .forEach((node) => node.remove());
    const state = pageState("");
    api.setStoredState(state);
    setCurrentStoredState(state);
    syncLanguage(state);
    syncContentUi();
    syncAnswerWidgetHotkey(state);
    api.mountAnswerWidgets();
    api.watchStoredSettingsChanges();

    document.dispatchEvent(keyEvent({ key: "r", code: "KeyR" }));
    expect(getFirstWidgetHost().hidden).toBe(true);

    const nextState = pageState("alt");
    await chrome.storage.local.set({ reduxshare: nextState });

    document.dispatchEvent(keyEvent({ key: "r", code: "KeyR" }));
    expect(getFirstWidgetHost().hidden).toBe(true);

    document.dispatchEvent(keyEvent({ key: "r", code: "KeyR", altKey: true }));
    expect(getFirstWidgetHost().hidden).toBe(false);
  });
});
