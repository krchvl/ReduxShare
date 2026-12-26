import { describe, expect, it, vi } from "vitest";
import { APP_STORAGE_KEY } from "../src/shared/storageKeys";
import { PATCH_STORED_STATE_MESSAGE } from "../src/shared/messages";
import { loadStoredState, patchStoredState } from "../src/lib/storage";
import {
  DEFAULT_SETTINGS,
  DEFAULT_UPDATE_STATE,
  type AuthSession,
  type UpdateState,
} from "../src/types";
import type * as UpdatesLib from "../src/lib/updates";

vi.mock("../src/lib/updates", async (importOriginal) => {
  const actual = await importOriginal<typeof UpdatesLib>();
  return {
    ...actual,
    requestUpdateCheck: vi.fn(async () => ({ ok: true, updateState: DEFAULT_UPDATE_STATE })),
  };
});

const authSession: AuthSession = {
  accessToken: "token-1",
  refreshToken: "refresh-1",
  expiresAt: null,
  user: { id: "user-1", email: "user@example.com" },
};

const updateState: UpdateState = { ...DEFAULT_UPDATE_STATE, status: "checking" };

describe("stored state patch serialization", () => {
  it("keeps every patch from a concurrent read-modify-write burst", async () => {
    await chrome.storage.local.set({ [APP_STORAGE_KEY]: {} });

    await Promise.all([patchStoredState({ authSession }), patchStoredState({ updateState })]);

    const state = await loadStoredState();
    expect(state.authSession).toEqual(authSession);
    expect(state.updateState).toEqual(updateState);
  });

  it("keeps patching after a failed write", async () => {
    await chrome.storage.local.set({ [APP_STORAGE_KEY]: {} });
    vi.mocked(chrome.storage.local.set).mockRejectedValueOnce(new Error("write failed"));

    await expect(patchStoredState({ authSession })).rejects.toThrow("write failed");
    await patchStoredState({ updateState });

    const state = await loadStoredState();
    expect(state.updateState).toEqual(updateState);
  });

  it("merges partial settings patches without dropping existing preferences", async () => {
    await chrome.storage.local.set({
      [APP_STORAGE_KEY]: {
        settings: {
          ...DEFAULT_SETTINGS,
          language: "en",
          autoSelect: true,
          hotkey: "R",
          hotkeyCode: "KeyR",
          hotkeyModifiers: "",
        },
      },
    });

    await patchStoredState({
      settings: {
        hotkey: "K",
        hotkeyCode: "KeyK",
        hotkeyModifiers: "ctrl+shift",
      },
    });

    const state = await loadStoredState();
    expect(state.settings).toEqual({
      ...DEFAULT_SETTINGS,
      language: "en",
      autoSelect: true,
      hotkey: "K",
      hotkeyCode: "KeyK",
      hotkeyModifiers: "ctrl+shift",
    });
  });

  it("serializes concurrent settings and quiz context patches through background", async () => {
    await import("../src/background/external");
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls.at(-1)?.[0];
    expect(typeof listener).toBe("function");

    vi.mocked(chrome.runtime.sendMessage).mockImplementation(
      (message: unknown, callback?: (response: unknown) => void) => {
        listener?.(message, {}, (response: unknown) => callback?.(response));
      },
    );

    await chrome.storage.local.set({
      [APP_STORAGE_KEY]: {
        settings: {
          ...DEFAULT_SETTINGS,
          language: "en",
          autoSelect: true,
          hotkey: "R",
          hotkeyCode: "KeyR",
          hotkeyModifiers: "",
        },
      },
    });

    const attemptContext = {
      domain: "moodle.example.com",
      courseId: 42,
      quizId: 99,
      pageUrl: "https://moodle.example.com/mod/quiz/attempt.php?attempt=7",
    };

    await Promise.all([
      patchStoredState({
        settings: {
          hotkey: "K",
          hotkeyCode: "KeyK",
          hotkeyModifiers: "ctrl",
        },
      }),
      patchStoredState({
        latestQuizAttemptContext: attemptContext,
      }),
    ]);

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: PATCH_STORED_STATE_MESSAGE }),
      expect.any(Function),
    );

    const state = await loadStoredState();
    expect(state.settings).toEqual({
      ...DEFAULT_SETTINGS,
      language: "en",
      autoSelect: true,
      hotkey: "K",
      hotkeyCode: "KeyK",
      hotkeyModifiers: "ctrl",
    });
    expect(state.latestQuizAttemptContext).toEqual(attemptContext);
  });
});
