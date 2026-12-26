import type { Settings, StoredState, UserProfile } from "../types";
import { PATCH_STORED_STATE_MESSAGE } from "../shared/messages";
import { APP_STORAGE_KEY } from "../shared/storageKeys";

const UNKNOWN_MESSAGE_ERROR = "Unknown message type";

const hasChromeStorage = () =>
  typeof chrome !== "undefined" &&
  Boolean(chrome.storage?.local?.get) &&
  Boolean(chrome.storage?.local?.set);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function loadStoredState(): Promise<Partial<StoredState>> {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get(APP_STORAGE_KEY);
    return (result[APP_STORAGE_KEY] as Partial<StoredState> | undefined) ?? {};
  }

  const rawState = window.localStorage.getItem(APP_STORAGE_KEY);

  if (!rawState) {
    return {};
  }

  try {
    return JSON.parse(rawState) as Partial<StoredState>;
  } catch {
    window.localStorage.removeItem(APP_STORAGE_KEY);
    return {};
  }
}

export type StoredStatePatch = Omit<Partial<StoredState>, "settings" | "userProfile"> & {
  settings?: Partial<Settings>;
  userProfile?: Partial<UserProfile> | null;
  moodleDomain?: string | null;
};

function mergeUserProfile(
  nextProfile: Partial<UserProfile> | null | undefined,
  currentProfile: Partial<UserProfile> | null | undefined,
  moodleDomain?: string | null,
): Partial<UserProfile> | null | undefined {
  if (!nextProfile || !currentProfile || nextProfile.id !== currentProfile.id) {
    return nextProfile;
  }

  return {
    ...nextProfile,
    moodleDomain: moodleDomain ?? nextProfile.moodleDomain ?? currentProfile.moodleDomain,
    solvedTestsCount: Math.max(
      nextProfile.solvedTestsCount ?? 0,
      currentProfile.solvedTestsCount ?? 0,
    ),
    solvedTasksCount: Math.max(
      nextProfile.solvedTasksCount ?? 0,
      currentProfile.solvedTasksCount ?? 0,
    ),
    importedQuestionsCount: Math.max(
      nextProfile.importedQuestionsCount ?? 0,
      currentProfile.importedQuestionsCount ?? 0,
    ),
    attemptCorrectCount: Math.max(
      nextProfile.attemptCorrectCount ?? 0,
      currentProfile.attemptCorrectCount ?? 0,
    ),
    attemptIncorrectCount: Math.max(
      nextProfile.attemptIncorrectCount ?? 0,
      currentProfile.attemptIncorrectCount ?? 0,
    ),
  };
}

let storedStateMutationQueue: Promise<void> = Promise.resolve();

function enqueueStoredStateMutation(run: () => Promise<void>): Promise<void> {
  const operation = storedStateMutationQueue.then(run, run);
  storedStateMutationQueue = operation.catch(() => {});
  return operation;
}

export function patchStoredStateLocally(patch: StoredStatePatch): Promise<void> {
  return enqueueStoredStateMutation(async () => {
    const currentState = await loadStoredState();
    const currentSettings = isRecord(currentState.settings) ? currentState.settings : {};
    const nextState = {
      ...currentState,
      ...patch,
      settings: patch.settings
        ? {
            ...currentSettings,
            ...patch.settings,
          }
        : currentState.settings,
      userProfile: mergeUserProfile(
        patch.userProfile ?? currentState.userProfile,
        currentState.userProfile,
        patch.moodleDomain,
      ),
      latestQuizAttemptContext:
        patch.latestQuizAttemptContext ?? currentState.latestQuizAttemptContext ?? null,
      updateState: patch.updateState ?? currentState.updateState ?? null,
    };

    if (hasChromeStorage()) {
      await chrome.storage.local.set({
        [APP_STORAGE_KEY]: nextState,
      });
      return;
    }

    window.localStorage.setItem(APP_STORAGE_KEY, JSON.stringify(nextState));
  });
}

function parseBackgroundPatchResponse(response: unknown): { handled: boolean; error?: string } {
  if (!isRecord(response)) {
    return { handled: false };
  }

  if (response.ok === true) {
    return { handled: true };
  }

  if (typeof response.error === "string" && response.error === UNKNOWN_MESSAGE_ERROR) {
    return { handled: false };
  }

  if (typeof response.error === "string" && response.error.length > 0) {
    return { handled: true, error: response.error };
  }

  return { handled: false };
}

function sendStoredStatePatchToBackground(
  patch: StoredStatePatch,
): Promise<{ handled: boolean; error?: string }> {
  if (
    typeof chrome === "undefined" ||
    !chrome.runtime?.id ||
    typeof chrome.runtime.sendMessage !== "function"
  ) {
    return Promise.resolve({ handled: false });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { handled: boolean; error?: string }) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    try {
      const returnValue: unknown = chrome.runtime.sendMessage(
        { type: PATCH_STORED_STATE_MESSAGE, patch },
        (response: unknown) => {
          const lastError = chrome.runtime.lastError;

          if (lastError) {
            finish({ handled: false });
            return;
          }

          finish(parseBackgroundPatchResponse(response));
        },
      );

      if (returnValue && typeof (returnValue as Promise<unknown>).then === "function") {
        (returnValue as Promise<unknown>).then(
          (response) => finish(parseBackgroundPatchResponse(response)),
          () => finish({ handled: false }),
        );
      }
    } catch {
      finish({ handled: false });
    }
  });
}

export async function patchStoredState(patch: StoredStatePatch): Promise<void> {
  const backgroundResult = await sendStoredStatePatchToBackground(patch);

  if (backgroundResult.handled) {
    if (backgroundResult.error) {
      throw new Error(backgroundResult.error);
    }

    return;
  }

  await patchStoredStateLocally(patch);
}

type StoredStateSaveInput = Omit<StoredState, "updateState"> &
  Pick<Partial<StoredState>, "updateState">;

export async function saveStoredState(state: StoredStateSaveInput): Promise<void> {
  await patchStoredState(state);
}
