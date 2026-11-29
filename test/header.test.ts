import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Header } from "../src/components/Header";
import { I18nProvider } from "../src/i18n/react";
import { DEFAULT_UPDATE_STATE, type LanguageSetting, type UpdateState } from "../src/types";

let root: Root | null = null;

function renderHeader(updateState: UpdateState, language: LanguageSetting = "ru") {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(createElement(I18nProvider, { language }, createElement(Header, { updateState })));
  });

  return container;
}

describe("Header", () => {
  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
  });

  it("renders the current version", () => {
    const container = renderHeader({ ...DEFAULT_UPDATE_STATE, currentVersion: "1.5.0" });

    expect(container.querySelector(".beta-badge")?.textContent).toBe("1.5.0");
  });

  it("never shows the update badge, even when an update is available", () => {
    const updateState: UpdateState = {
      ...DEFAULT_UPDATE_STATE,
      status: "available",
      latestVersion: "1.6.0",
      releaseUrl: "https://github.com/krchvl/ReduxShare/releases/latest",
    };
    const container = renderHeader(updateState);

    expect(container.querySelector(".update-badge")).toBeNull();
    expect(container.textContent).not.toContain("Новое обновление");
    expect(container.textContent).not.toContain("New update");
  });
});
