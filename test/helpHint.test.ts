import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { HelpHint } from "../src/components/HelpHint";
import { HELP_HINT_IDS, HELP_MEDIA, HELP_POSTERS } from "../src/components/helpMedia";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = null;
  }

  container?.remove();
  container = null;
  document.body.innerHTML = "";
});

describe("settings help hints", () => {
  it("provides a looping video and reduced-motion poster for every hint", () => {
    expect(Object.keys(HELP_MEDIA).sort()).toEqual([...HELP_HINT_IDS].sort());
    expect(Object.keys(HELP_POSTERS).sort()).toEqual([...HELP_HINT_IDS].sort());

    for (const id of HELP_HINT_IDS) {
      expect(HELP_MEDIA[id]).toMatch(/\.webm$/);
      expect(HELP_POSTERS[id]).toMatch(/\.webp$/);
    }
  });

  it("opens the media popover when its trigger receives keyboard focus", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => {
      root!.render(
        createElement(HelpHint, {
          text: "Keyboard hint text",
          media: HELP_MEDIA.hotkey,
          poster: HELP_POSTERS.hotkey,
          label: "Hotkey help",
        }),
      );
    });

    act(() => container!.querySelector("button")!.focus());

    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain(
      "Keyboard hint text",
    );
    const video = document.body.querySelector("video");
    expect(video?.autoplay).toBe(true);
    expect(video?.loop).toBe(true);
    expect(video?.muted).toBe(true);
    expect(video?.hasAttribute("playsinline")).toBe(true);
    expect(video?.querySelector("source")?.getAttribute("src")).toBe(HELP_MEDIA.hotkey);
    expect(video?.getAttribute("poster")).toBe(HELP_POSTERS.hotkey);
    expect(document.body.querySelector(".help-hint__poster")?.getAttribute("src")).toBe(
      HELP_POSTERS.hotkey,
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("opens the media popover when the trigger is hovered", () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    act(() => {
      root!.render(
        createElement(HelpHint, {
          text: "Hover hint text",
          media: HELP_MEDIA.human,
          poster: HELP_POSTERS.human,
          label: "Humanization help",
        }),
      );
    });

    act(() => {
      container!
        .querySelector("button")!
        .dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: 64, clientY: 48 }));
    });

    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain(
      "Hover hint text",
    );
    expect(document.body.querySelector("video source")?.getAttribute("src")).toBe(HELP_MEDIA.human);
  });

  it("keeps the popover inside a narrow and short viewport", () => {
    const previousWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const previousHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");
    const previousOffsetHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "offsetHeight",
    );
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 210 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 180 });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() {
        return this.classList.contains("help-hint__popover") ? 340 : 0;
      },
    });
    try {
      container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);

      act(() => {
        root!.render(createElement(HelpHint, { text: "Viewport hint", label: "Viewport help" }));
      });

      const trigger = container.querySelector("button")!;
      trigger.getBoundingClientRect = () =>
        ({ left: 190, right: 210, top: 165, bottom: 185, width: 20, height: 20 }) as DOMRect;
      act(() => trigger.focus());

      const popover = document.body.querySelector<HTMLElement>('[role="tooltip"]')!;
      expect(popover.style.width).toBe("186px");
      expect(popover.style.left).toBe("12px");
      expect(popover.style.top).toBe("12px");
      expect(popover.style.maxHeight).toBe("156px");
      expect(popover.style.overflowY).toBe("auto");
    } finally {
      if (previousWidth) Object.defineProperty(window, "innerWidth", previousWidth);
      if (previousHeight) Object.defineProperty(window, "innerHeight", previousHeight);
      if (previousOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", previousOffsetHeight);
      }
    }
  });
});
