import { afterEach, describe, expect, it, vi } from "vitest";
import { getQuizAttemptTestApi } from "./helpers/quizAttemptApi";
import {
  answerSlot,
  exactAnswerData,
  exactSuggestion,
  slottedAnswerData,
  sourceAnswerData,
  unknownSubmission,
} from "./helpers/sourceData";
import { setCurrentStoredState } from "../src/state";
import { syncLanguage, syncContentUi } from "../src/logic/runtime";
import { convertLatexTokensToSymbols, flattenSuperscripts } from "../src/shared/latexSymbols";
import type { AnswerData } from "../src/model";

const TEST_MODE_STUB = "__REDUXSHARE_TEST_MODE__";
const QUESTION_ID = "900";
const TEXT_QUESTION_ID = "901";
const DDWTOS_QUESTION_ID = "902";
const DDMARKER_QUESTION_ID = "903";

const idleAiState = {
  status: "idle",
  answer: null,
  confidence: null,
  actions: [],
  error: null,
} as const;

function baseStoredState() {
  return {
    settings: {
      extensionEnabled: true,
      language: "ru",
      autoSelect: true,
      autoSelectAvgSeconds: 4,
      humanTyping: false,
      humanPrecursors: false,
    },
    authSession: null,
  };
}

function renderChoiceQuestion(superscript = false) {
  const correctLabel = superscript ? "x<sup>2</sup>" : "&gt;";

  document.body.innerHTML = `
    <div id="question-900-1" class="que multichoice deferredfeedback" data-questionid="${QUESTION_ID}">
      <div class="content">
        <div class="formulation clearfix">
          <div class="qtext">Choose the sign</div>
          <fieldset class="ablock">
            <div class="answer">
              <div class="r0">
                <input
                  type="radio"
                  name="q900:1_choice0"
                  value="1"
                  id="q900:1_choice0"
                  aria-labelledby="q900:1_choice0_label"
                />
                <div id="q900:1_choice0_label" data-region="answer-label"><p>${correctLabel}</p></div>
              </div>
              <div class="r1">
                <input
                  type="radio"
                  name="q900:1_choice1"
                  value="1"
                  id="q900:1_choice1"
                  aria-labelledby="q900:1_choice1_label"
                />
                <div id="q900:1_choice1_label" data-region="answer-label"><p>&lt;</p></div>
              </div>
            </div>
          </fieldset>
        </div>
      </div>
    </div>`;

  return document.querySelector(".que") as Element;
}

function renderTextQuestion() {
  document.body.innerHTML = `
    <div id="question-901-1" class="que shortanswer deferredfeedback" data-questionid="${TEXT_QUESTION_ID}">
      <div class="content">
        <div class="formulation clearfix">
          <div class="qtext">Write the sign</div>
          <fieldset class="ablock">
            <div class="answer">
              <input type="text" name="q901:1_response" id="q901:1_response" />
            </div>
          </fieldset>
        </div>
      </div>
    </div>`;

  return document.querySelector(".que") as Element;
}

function getInput(id: string) {
  const input = document.getElementById(id);
  expect(input).toBeInstanceOf(HTMLInputElement);
  return input as HTMLInputElement;
}

function renderDdwtosQuestion() {
  document.body.innerHTML = `
    <div id="question-902-1" class="que ddwtos deferredfeedback" data-questionid="${DDWTOS_QUESTION_ID}">
      <div class="content">
        <div class="formulation clearfix">
          <div class="qtext">
            <span class="place1 drop active group1">&nbsp;<span class="accesshide">Blank 1</span></span>
          </div>
          <div class="answercontainer">
            <div class="draggrouphomes1">
              <span class="draghome choice1 group1 dragplaceholder">\\(x \\geq 5\\)</span>
              <span class="draghome user-select-none choice1 group1 unplaced">\\(x \\geq 5\\)</span>
              <span class="draghome choice2 group1 dragplaceholder">\\(x \\leq 5\\)</span>
              <span class="draghome user-select-none choice2 group1 unplaced">\\(x \\leq 5\\)</span>
            </div>
          </div>
          <input type="hidden" id="q902_1_p1" class="placeinput place1 group1" name="q902:1_p1" value="0" />
        </div>
      </div>
    </div>`;

  return document.querySelector(".que") as Element;
}

function getPortalRoot() {
  const portal = document.querySelector('[data-reduxshare-answer-menu-portal="true"]');
  expect(portal).toBeInstanceOf(HTMLElement);
  expect(portal?.shadowRoot).toBeTruthy();
  return portal!.shadowRoot!;
}

function renderMarkup(markup: string) {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = markup;
  return root;
}

function labelTexts(root: ShadowRoot, menuKey: string) {
  return Array.from(
    root.querySelectorAll(`[data-answer-menu="${menuKey}"] .flyout-label`),
    (label) => label.textContent ?? "",
  );
}

async function setupPage(state: unknown) {
  const api = await getQuizAttemptTestApi();
  api.setStoredState(state);
  setCurrentStoredState(state);
  syncLanguage(state);
  syncContentUi();
  return api;
}

describe("LaTeX answer symbols", () => {
  afterEach(() => {
    vi.stubGlobal(TEST_MODE_STUB, true);
    vi.useRealTimers();
  });

  it("converts Moodle TeX tokens into plain symbols", () => {
    expect(convertLatexTokensToSymbols("\\gt")).toBe(">");
    expect(convertLatexTokensToSymbols("\\lt")).toBe("<");
    expect(convertLatexTokensToSymbols("x \\gt 5")).toBe("x > 5");
    expect(convertLatexTokensToSymbols("x \\geq 5")).toBe("x ≥ 5");
    expect(convertLatexTokensToSymbols("x \\leq 5")).toBe("x ≤ 5");
    expect(convertLatexTokensToSymbols("a \\neq b")).toBe("a ≠ b");
    expect(convertLatexTokensToSymbols("a \\times b")).toBe("a × b");
    expect(convertLatexTokensToSymbols("a \\pm b")).toBe("a ± b");
    expect(convertLatexTokensToSymbols("a \\circ b")).toBe("a ∘ b");
    expect(convertLatexTokensToSymbols("\\to")).toBe("→");
    expect(convertLatexTokensToSymbols("\\alpha")).toBe("α");
    expect(convertLatexTokensToSymbols("\\pi")).toBe("π");
  });

  it("unwraps TeX delimiters and structural commands", () => {
    expect(convertLatexTokensToSymbols("\\(x \\gt 5\\)")).toBe("x > 5");
    expect(convertLatexTokensToSymbols("\\[x \\gt 5\\]")).toBe("x > 5");
    expect(convertLatexTokensToSymbols("\\left(x \\gt 5\\right)")).toBe("(x > 5)");
    expect(convertLatexTokensToSymbols("\\frac{1}{2}")).toBe("1/2");
    expect(convertLatexTokensToSymbols("\\sqrt{2}")).toBe("√2");
    expect(convertLatexTokensToSymbols("\\text{answer}")).toBe("answer");
    expect(convertLatexTokensToSymbols("\\mathbb{R}")).toBe("ℝ");
  });

  it("converts nested fractions and roots with an index", () => {
    expect(convertLatexTokensToSymbols("\\frac{\\frac{1}{2}}{3}")).toBe("1/2/3");
    expect(convertLatexTokensToSymbols("\\frac{\\sqrt{2}}{3}")).toBe("√2/3");
    expect(convertLatexTokensToSymbols("\\sqrt[3]{8}")).toBe("∛8");
    expect(convertLatexTokensToSymbols("\\sqrt[4]{16}")).toBe("∜16");
    expect(convertLatexTokensToSymbols("\\sqrt[n]{x}")).toBe("ⁿ√x");
  });

  it("converts superscripts and escapes braces without extra spacing", () => {
    expect(convertLatexTokensToSymbols("x^{2}")).toBe("x²");
    expect(convertLatexTokensToSymbols("x^2")).toBe("x²");
    expect(convertLatexTokensToSymbols("\\{x\\}")).toBe("{x}");
    expect(convertLatexTokensToSymbols("a\\!b")).toBe("ab");
    expect(convertLatexTokensToSymbols("a\\,b")).toBe("a b");
  });

  it("flattens superscripts for option label matching", () => {
    expect(flattenSuperscripts("x²")).toBe("x2");
    expect(flattenSuperscripts("xⁿ")).toBe("xn");
    expect(flattenSuperscripts("plain")).toBe("plain");
  });

  it("keeps unknown commands and plain text untouched", () => {
    expect(convertLatexTokensToSymbols("plain answer")).toBe("plain answer");
    expect(convertLatexTokensToSymbols("\\unknowncommand")).toBe("\\unknowncommand");
    expect(convertLatexTokensToSymbols("50\\%")).toBe("50%");
  });

  it("converts further relation, arrow and letter commands", () => {
    expect(convertLatexTokensToSymbols("\\geqslant 5")).toBe("≥ 5");
    expect(convertLatexTokensToSymbols("\\leqslant 5")).toBe("≤ 5");
    expect(convertLatexTokensToSymbols("a \\ne b")).toBe("a ≠ b");
    expect(convertLatexTokensToSymbols("a \\equiv b")).toBe("a ≡ b");
    expect(convertLatexTokensToSymbols("a \\doteq b")).toBe("a ≐ b");
    expect(convertLatexTokensToSymbols("a \\ll b \\gg c")).toBe("a ≪ b ≫ c");
    expect(convertLatexTokensToSymbols("a \\nless b \\ngtr c")).toBe("a ≮ b ≯ c");
    expect(convertLatexTokensToSymbols("a \\nleq b \\ngeq c")).toBe("a ≰ b ≱ c");
    expect(convertLatexTokensToSymbols("a \\mid b")).toBe("a ∣ b");
    expect(convertLatexTokensToSymbols("a \\parallel b \\perp c")).toBe("a ∥ b ⊥ c");
    expect(convertLatexTokensToSymbols("a \\longrightarrow b")).toBe("a ⟶ b");
    expect(convertLatexTokensToSymbols("a \\Longrightarrow b")).toBe("a ⟹ b");
    expect(convertLatexTokensToSymbols("a \\Longleftrightarrow b")).toBe("a ⟺ b");
    expect(convertLatexTokensToSymbols("a \\rightleftharpoons b")).toBe("a ⇌ b");
    expect(convertLatexTokensToSymbols("A \\setminus B")).toBe("A ∖ B");
    expect(convertLatexTokensToSymbols("x \\in \\ell")).toBe("x ∈ ℓ");
  });

  it("treats fraction aliases and font wrappers like their base commands", () => {
    expect(convertLatexTokensToSymbols("\\dfrac{1}{2}")).toBe("1/2");
    expect(convertLatexTokensToSymbols("\\tfrac{3}{4}")).toBe("3/4");
    expect(convertLatexTokensToSymbols("\\cfrac[l]{1}{2}")).toBe("1/2");
    expect(convertLatexTokensToSymbols("\\cfrac[r]{a}{b}")).toBe("a/b");
    expect(convertLatexTokensToSymbols("\\mathbf{x \\lt y}")).toBe("x < y");
    expect(convertLatexTokensToSymbols("\\mathsf{x \\gt 1}")).toBe("x > 1");
    expect(convertLatexTokensToSymbols("\\mathtt{code \\lt 2}")).toBe("code < 2");
    expect(convertLatexTokensToSymbols("\\boldsymbol{\\alpha}")).toBe("α");
    expect(convertLatexTokensToSymbols("\\texttt{answer}")).toBe("answer");
  });

  it("bounds input length and nesting depth without overflowing the stack", () => {
    const oversized = "\\frac{1}{2}".repeat(300);
    expect(convertLatexTokensToSymbols(oversized)).toBe(oversized);

    const deeplyNestedText = `${"\\text{".repeat(250)}x${"}".repeat(250)}`;
    expect(() => convertLatexTokensToSymbols(deeplyNestedText)).not.toThrow();

    const deeplyNestedFrac = `${"\\frac{".repeat(150)}1${"}{2}".repeat(150)}`;
    expect(() => convertLatexTokensToSymbols(deeplyNestedFrac)).not.toThrow();
  });

  it("renders an escaped space and paired display math delimiters as plain text", () => {
    expect(convertLatexTokensToSymbols("a\\ b")).toBe("a b");
    expect(convertLatexTokensToSymbols("$$x \\geq 5$$")).toBe("x ≥ 5");
    expect(convertLatexTokensToSymbols("$$5$$ and $$6$$")).toBe("5 and 6");
    expect(convertLatexTokensToSymbols("cost $$5")).toBe("cost $$5");
    expect(convertLatexTokensToSymbols("$5 and $6")).toBe("$5 and $6");
  });

  it("applies a LaTeX exact answer to the matching choice option", async () => {
    const state = baseStoredState();
    const api = await setupPage(state);
    const questionNode = renderChoiceQuestion();
    api.setSourceAnswerData(QUESTION_ID, "external", exactAnswerData("\\gt"));

    expect(api.scheduleAutoSelectAnswer(QUESTION_ID, questionNode, state, true)).toBe(true);

    expect(getInput("q900:1_choice0").checked).toBe(true);
    expect(getInput("q900:1_choice1").checked).toBe(false);
  });

  it("matches a superscript answer against a superscript option", async () => {
    const state = baseStoredState();
    const api = await setupPage(state);
    const questionNode = renderChoiceQuestion(true);
    api.setSourceAnswerData(QUESTION_ID, "external", exactAnswerData("x^{2}"));

    expect(api.scheduleAutoSelectAnswer(QUESTION_ID, questionNode, state, true)).toBe(true);

    expect(getInput("q900:1_choice0").checked).toBe(true);
    expect(getInput("q900:1_choice1").checked).toBe(false);
  });

  it("writes the converted sign into a text answer", async () => {
    const state = baseStoredState();
    const api = await setupPage(state);
    const questionNode = renderTextQuestion();
    api.setSourceAnswerData(TEXT_QUESTION_ID, "external", exactAnswerData("\\gt"));

    expect(api.scheduleAutoSelectAnswer(TEXT_QUESTION_ID, questionNode, state, true)).toBe(true);

    expect(getInput("q901:1_response").value).toBe(">");
  });

  it("keeps TeX markup when typing free text such as an essay example", async () => {
    const api = await getQuizAttemptTestApi();
    const textarea = document.createElement("textarea");
    document.body.append(textarea);

    await api.typeTextHumanLike(textarea, "the value \\alpha stays");

    expect(textarea.value).toBe("the value \\alpha stays");
    textarea.remove();
  });

  it("applies a LaTeX answer from the R-menu flyout", async () => {
    const state = baseStoredState();
    const api = await setupPage(state);
    renderChoiceQuestion();
    const answerData = sourceAnswerData({ external: exactAnswerData("\\gt") });
    const host = api.createAnswerWidgetHost(
      QUESTION_ID,
      api.createEmptyVariantCounts(),
      answerData,
      null,
      true,
    );
    host.setAttribute("data-reduxshare-choice-input-id", "q900:1_choice0");
    document.getElementById("q900:1_choice0_label")!.append(host);

    const trigger = host.shadowRoot?.querySelector<HTMLButtonElement>(".trigger");
    expect(trigger).toBeInstanceOf(HTMLButtonElement);
    trigger!.click();

    const option = getPortalRoot().querySelector<HTMLElement>(
      '[data-answer-menu="external-exact"] .flyout-option[data-answer-label]',
    );
    expect(option).toBeTruthy();
    expect(option!.dataset.answerLabel).toBe("\\gt");

    option!.click();

    expect(getInput("q900:1_choice0").checked).toBe(true);
    expect(getInput("q900:1_choice1").checked).toBe(false);
  });

  it("shows symbols instead of TeX tokens in the R-menu for both sources", async () => {
    const api = await getQuizAttemptTestApi();
    const externalData: AnswerData = {
      anchors: [],
      suggestions: [exactSuggestion("\\(x \\geq 5\\)")],
      submissions: [unknownSubmission("x \\lt 5", 3)],
      slots: [],
    };
    const internalData: AnswerData = {
      anchors: [],
      suggestions: [exactSuggestion("\\dfrac{1}{2}")],
      submissions: [unknownSubmission("\\alpha", 2)],
      slots: [],
    };
    const root = renderMarkup(
      api.getAnswerMenuMarkup(
        sourceAnswerData({ external: externalData, reduxshare: internalData }),
        false,
        idleAiState,
      ),
    );

    expect(labelTexts(root, "external-exact")).toEqual(["x ≥ 5"]);
    expect(labelTexts(root, "external-stats")).toEqual(["x < 5"]);
    expect(labelTexts(root, "reduxshare-exact")).toEqual(["1/2"]);
    expect(labelTexts(root, "reduxshare-stats")).toEqual(["α"]);
    expect(root.textContent).not.toContain("\\");
  });

  it("shows the symbol in the flyout row and its hovercard while the action key stays raw", async () => {
    const state = baseStoredState();
    const api = await setupPage(state);
    renderChoiceQuestion();
    const answerData = sourceAnswerData({
      external: {
        anchors: [],
        suggestions: [{ ...exactSuggestion("\\gt"), contributor: "alice" }],
        submissions: [],
        slots: [],
      },
    });
    const host = api.createAnswerWidgetHost(
      QUESTION_ID,
      api.createEmptyVariantCounts(),
      answerData,
      null,
      true,
    );
    host.setAttribute("data-reduxshare-choice-input-id", "q900:1_choice0");
    document.getElementById("q900:1_choice0_label")!.append(host);

    const trigger = host.shadowRoot?.querySelector<HTMLButtonElement>(".trigger");
    expect(trigger).toBeInstanceOf(HTMLButtonElement);
    trigger!.click();

    const shadowRoot = getPortalRoot();
    expect(labelTexts(shadowRoot, "external-exact")).toEqual([">"]);

    const option = shadowRoot.querySelector<HTMLElement>(
      '[data-answer-menu="external-exact"] .flyout-option[data-answer-label]',
    );
    expect(option).toBeInstanceOf(HTMLElement);
    expect(option!.dataset.answerLabel).toBe("\\gt");

    option!.dispatchEvent(new MouseEvent("mouseenter", { clientX: 40, clientY: 40 }));

    const hovercard = shadowRoot.querySelector<HTMLElement>(".flyout-hovercard");
    expect(hovercard?.hidden).toBe(false);
    expect(hovercard?.querySelector(".flyout-hovercard__title")?.textContent).toBe(">");
    expect(hovercard?.textContent).toContain("alice");
    expect(hovercard?.textContent).not.toContain("\\gt");

    option!.click();

    expect(getInput("q900:1_choice0").checked).toBe(true);
    expect(getInput("q900:1_choice1").checked).toBe(false);
  });

  it("types the converted sign into a text answer with humanized typing on", async () => {
    vi.useFakeTimers();
    const baseState = baseStoredState();
    const typingState = {
      ...baseState,
      settings: { ...baseState.settings, humanTyping: true },
    };
    const api = await getQuizAttemptTestApi();
    api.setStoredState(typingState);
    setCurrentStoredState(typingState);
    syncLanguage(typingState);
    syncContentUi();
    const questionNode = renderTextQuestion();
    document
      .querySelectorAll('[data-reduxshare-answer-widget="true"]')
      .forEach((node) => node.remove());
    api.setSourceAnswerData(TEXT_QUESTION_ID, "external", exactAnswerData("\\(x \\geq 5\\)"));

    vi.stubGlobal(TEST_MODE_STUB, false);

    expect(api.scheduleAutoSelectAnswer(TEXT_QUESTION_ID, questionNode, typingState, false)).toBe(
      true,
    );

    const input = getInput("q901:1_response");
    expect(input.value).toBe("");

    const tickMs = 25;
    const maxTicks = Math.ceil(65000 / tickMs);

    for (let tick = 0; tick < maxTicks && input.value.length === 0; tick += 1) {
      await vi.advanceTimersByTimeAsync(tickMs);
    }

    expect(input.value.length).toBeGreaterThan(0);
    expect(input.value.length).toBeLessThan("x ≥ 5".length);

    for (let tick = 0; tick < maxTicks && input.value !== "x ≥ 5"; tick += 1) {
      await vi.advanceTimersByTimeAsync(tickMs);
    }

    expect(input.value).toBe("x ≥ 5");
  });

  it("converts TeX inside an existing ddmarker template markertext", async () => {
    const state = baseStoredState();
    const api = await setupPage(state);
    document.body.innerHTML = `
      <div id="question-903-1" class="que ddmarker deferredfeedback" data-questionid="${DDMARKER_QUESTION_ID}">
        <div class="content">
          <div class="formulation clearfix">
            <div class="qtext">
              <div class="ddarea"><div class="droparea"></div></div>
            </div>
            <div class="dd-original">
              <span class="marker choice1"><span class="markertext">\\(x \\geq 5\\)</span></span>
            </div>
            <input type="hidden" id="q903_1_c1" class="choices choice1" name="q903:1_c1" value="" />
          </div>
        </div>
      </div>`;
    const questionNode = document.querySelector(".que") as Element;
    api.setSourceAnswerData(
      DDMARKER_QUESTION_ID,
      "external",
      slottedAnswerData([answerSlot(1, { suggestions: [exactSuggestion("100,200")] })]),
    );

    expect(api.scheduleAutoSelectAnswer(DDMARKER_QUESTION_ID, questionNode, state, true)).toBe(
      true,
    );

    const placedMarkerText = questionNode.querySelector<HTMLElement>(
      '.droparea [data-reduxshare-ddmarker-marker="true"][data-reduxshare-ddmarker-choice="1"] .markertext',
    );
    expect(placedMarkerText?.textContent).toBe("x ≥ 5");
  });

  it("writes the symbol into the drop zone label of a drag-and-drop text question", async () => {
    const state = baseStoredState();
    const api = await setupPage(state);
    const questionNode = renderDdwtosQuestion();
    api.setSourceAnswerData(
      DDWTOS_QUESTION_ID,
      "external",
      slottedAnswerData([answerSlot(1, { suggestions: [exactSuggestion("x \\geq 5")] })]),
    );

    expect(api.scheduleAutoSelectAnswer(DDWTOS_QUESTION_ID, questionNode, state, true)).toBe(true);

    const drop = questionNode.querySelector<HTMLElement>(".drop.place1")!;
    expect(drop.querySelector("[data-reduxshare-ddwtos-label]")?.textContent).toBe("x ≥ 5");
    expect(drop.textContent).not.toContain("\\");
  });
});
