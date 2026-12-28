import { describe, expect, it, vi } from "vitest";
import { loadQuestionFixture } from "./helpers/fixtures";

vi.stubGlobal("__REDUXSHARE_TEST_MODE__", false);

vi.mock("../src/content/quizAttempt/quizUrl", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isQuizAttemptUrl: (url: Location) => url.pathname.endsWith("/mod/quiz/attempt.php"),
}));

const runtimeSendMessage = chrome.runtime.sendMessage as unknown as ReturnType<typeof vi.fn>;

function getLiveWidgetHosts(scope: ParentNode = document) {
  return Array.from(
    scope.querySelectorAll<HTMLElement>('[data-reduxshare-answer-widget="true"]'),
  ).filter((host) => host.shadowRoot);
}

describe("quiz attempt page boot", () => {
  it("mounts calculated R widgets even when the attempt context cannot be saved", async () => {
    window.history.pushState({}, "", "/mod/quiz/attempt.php?attempt=93&cmid=1150");
    const questionNode = loadQuestionFixture("calculated", "attempt");
    document.querySelectorAll('[data-reduxshare-answer-widget="true"]').forEach((node) => {
      if (!(node as HTMLElement).shadowRoot) {
        node.remove();
      }
    });
    await chrome.storage.local.set({
      reduxshare: { settings: { extensionEnabled: true, language: "ru" }, authSession: null },
    });
    runtimeSendMessage.mockImplementation(
      (message: { type?: string }, callback?: (response: unknown) => void) => {
        if (message?.type === "REDUXSHARE_PATCH_STORED_STATE") {
          callback?.({ ok: false, error: "Storage is unavailable" });
          return;
        }

        callback?.({ ok: true, reduxshareResults: [], externalResults: [] });
      },
    );

    if (document.readyState !== "complete") {
      window.setTimeout(() => window.dispatchEvent(new Event("load")), 0);
    }

    await import("../src/content/quizAttempt");

    await vi.waitFor(() => {
      expect(getLiveWidgetHosts()).toHaveLength(1);
    });

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].parentElement).toBe(document.getElementById("q129:11_answer")!.parentElement);
    expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_answer");
  });
});
