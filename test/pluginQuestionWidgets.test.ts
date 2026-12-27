import { describe, expect, it } from "vitest";
import type { AiAnswerState } from "../src/model";
import { getQuizAttemptTestApi } from "./helpers/quizAttemptApi";
import { loadQuestionFixture } from "./helpers/fixtures";
import { exactAnswerData } from "./helpers/sourceData";

const CUSTOM_ID = "3699";

function renderCustomQuestion(body: string, questionType = "customqtype") {
  document.body.innerHTML = `
    <div id="question-129-11" class="que ${questionType} deferredfeedback notyetanswered">
      <div class="info">
        <input
          type="hidden"
          value="qaid=874&amp;qubaid=129&amp;qid=3699&amp;slot=11&amp;checksum=abc&amp;sesskey=abc&amp;newstate="
          class="questionflagpostdata"
        />
      </div>
      <div class="content">
        <div class="formulation clearfix">
          <input type="hidden" name="q129:11_:sequencecheck" value="1" />
          ${body}
        </div>
      </div>
    </div>`;
}

const SINGLE_FIELD_BODY = `
          <div class="qtext"><p>Вычислите значение выражения при a = 3 и b = 4.</p></div>
          <div class="ablock">
            <label for="q129:11_answer">Answer</label>
            <span class="answer"
              ><input type="text" name="q129:11_answer" id="q129:11_answer" size="30"
            /></span>
          </div>`;

function getQuestionNode() {
  const questionNode = document.querySelector(".que");
  expect(questionNode).toBeInstanceOf(HTMLElement);
  return questionNode as HTMLElement;
}

function getLiveWidgetHosts(scope: ParentNode = document) {
  return Array.from(
    scope.querySelectorAll<HTMLElement>('[data-reduxshare-answer-widget="true"]'),
  ).filter((host) => host.shadowRoot);
}

function getPortalRoot() {
  const portal = document.querySelector('[data-reduxshare-answer-menu-portal="true"]');
  expect(portal).toBeInstanceOf(HTMLElement);
  expect(portal?.shadowRoot).toBeTruthy();
  return portal!.shadowRoot!;
}

function openWidgetMenu(host: HTMLElement) {
  const trigger = host.shadowRoot!.querySelector<HTMLButtonElement>(".trigger");
  expect(trigger).toBeInstanceOf(HTMLButtonElement);
  trigger!.click();
  return getPortalRoot();
}

function getInput(id: string) {
  const input = document.getElementById(id);
  expect(input).toBeInstanceOf(HTMLInputElement);
  return input as HTMLInputElement;
}

describe("plugin question type R widgets", () => {
  it("mounts the R widget for an unknown question type with a text answer field", async () => {
    const api = await getQuizAttemptTestApi();
    renderCustomQuestion(SINGLE_FIELD_BODY);
    const questionNode = getQuestionNode();

    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].parentElement).toBe(getInput("q129:11_answer").parentElement);
    expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_answer");

    const root = openWidgetMenu(hosts[0]);
    expect(root.querySelector('[data-menu-tab="ai"]')).toBeInstanceOf(HTMLButtonElement);
  });

  it("does not mount the R widget for an unknown question type without editable controls", async () => {
    const api = await getQuizAttemptTestApi();
    renderCustomQuestion('<div class="qtext"><p>Read the task below.</p></div>');

    api.mountAnswerWidgets();

    expect(getLiveWidgetHosts()).toHaveLength(0);
  });

  it("applies an exact answer from the R menu to the field of an unknown question type", async () => {
    const api = await getQuizAttemptTestApi();
    renderCustomQuestion(SINGLE_FIELD_BODY);
    api.setSourceAnswerData(CUSTOM_ID, "external", exactAnswerData("25"));
    api.mountAnswerWidgets();

    const root = openWidgetMenu(getLiveWidgetHosts()[0]);
    const option = root.querySelector<HTMLElement>(
      '[data-answer-menu="external-exact"] [data-answer-label="25"]',
    );
    expect(option).toBeInstanceOf(HTMLElement);
    option!.click();

    expect(getInput("q129:11_answer").value).toBe("25");
  });

  it("applies AI answers to every text field of an unknown multi-field question type", async () => {
    const api = await getQuizAttemptTestApi();
    renderCustomQuestion(`
          <div class="qtext"><p>Введите координаты точки.</p></div>
          <div class="ablock">
            <span class="answer"
              ><label for="q129:11_x">x</label>
              <input type="text" name="q129:11_x" id="q129:11_x" size="10"
            /></span>
            <span class="answer"
              ><label for="q129:11_y">y</label>
              <input type="text" name="q129:11_y" id="q129:11_y" size="10"
            /></span>
          </div>`);
    const questionNode = getQuestionNode();

    api.mountAnswerWidgets();

    expect(getLiveWidgetHosts(questionNode)).toHaveLength(2);

    const state: AiAnswerState = {
      status: "success",
      answer: null,
      confidence: 0.9,
      actions: [{ label: "3" }, { label: "-4" }],
      error: null,
    };
    expect(api.applyAiAnswerForQuestion(questionNode, state)).toBe(true);
    expect(getInput("q129:11_x").value).toBe("3");
    expect(getInput("q129:11_y").value).toBe("-4");
  });

  it("still applies AI answers to essay questions through the essay flow", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("essay", "attempt");
    const questionNode = getQuestionNode();

    expect(
      api.applyAiAnswerForQuestion(questionNode, {
        status: "success",
        answer: "Эссе про критическое мышление",
        confidence: 0.9,
        actions: [],
        error: null,
      }),
    ).toBe(true);
    expect(questionNode.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe(
      "Эссе про критическое мышление",
    );
  });
});

describe("plugin question type fixtures", () => {
  it("mounts one inline R widget per STACK answer field and keeps the question text clean", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("stack", "attempt");
    const questionNode = getQuestionNode();

    expect(api.collectQuestionSummaries()).toEqual([
      {
        questionId: "3699",
        questionType: "stack",
        questionHash: expect.stringMatching(/^[0-9a-f]{8}$/),
        questionText:
          "Differentiate the function \\(f(x) = x^{3} + 2x\\) and evaluate \\(f'(1)\\). Also give the value of the function itself.",
        answerLabels: [],
      },
    ]);

    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(2);
    expect(hosts[0].parentElement).toBe(getInput("q129:11_ans1").parentElement);
    expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_ans1");
    expect(hosts[1].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_ans2");
  });

  it("applies AI answers to STACK inputs in DOM order", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("stack", "attempt");
    const questionNode = getQuestionNode();
    api.mountAnswerWidgets();

    expect(
      api.applyAiAnswerForQuestion(questionNode, {
        status: "success",
        answer: null,
        confidence: 0.9,
        actions: [{ label: "3*x^2+2" }, { label: "3" }],
        error: null,
      }),
    ).toBe(true);
    expect(getInput("q129:11_ans1").value).toBe("3*x^2+2");
    expect(getInput("q129:11_ans2").value).toBe("3");
  });

  it("writes a STACK menu answer into its field without converting calculator syntax", async () => {
    const api = await getQuizAttemptTestApi();
    renderCustomQuestion(
      `
          <p>Differentiate the function.</p>
          <input
            type="text"
            name="q129:11_ans1"
            id="q129:11_ans1"
            class="algebraic"
            data-stack-input-type="algebraic"
            value=""
          />`,
      "stack",
    );
    const questionNode = getQuestionNode();
    api.setSourceAnswerData(CUSTOM_ID, "external", exactAnswerData("3*x^2+2"));
    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(1);
    const root = openWidgetMenu(hosts[0]);
    const option = root.querySelector<HTMLElement>(
      '[data-answer-menu="external-exact"] [data-answer-label]',
    );
    expect(option).toBeInstanceOf(HTMLElement);
    expect(option!.dataset.answerLabel).toBe("3*x^2+2");
    option!.click();

    expect(getInput("q129:11_ans1").value).toBe("3*x^2+2");
  });

  it("mounts one inline R widget per Formulas part and keeps labels out of the question text", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("formulas", "attempt");
    const questionNode = getQuestionNode();

    expect(api.collectQuestionSummaries()).toEqual([
      {
        questionId: "3699",
        questionType: "formulas",
        questionHash: expect.stringMatching(/^[0-9a-f]{8}$/),
        questionText:
          "Calculate the area and the perimeter of a rectangle with sides 5 cm and 8 cm. Area: Perimeter:",
        answerLabels: [],
      },
    ]);

    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(2);
    expect(hosts[0].parentElement).toBe(getInput("q129:11_0_0").parentElement);
    expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_0_0");
    expect(hosts[1].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_1_0");
  });

  it("mounts the var numeric R widget inside the answer block", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("varnumeric", "attempt");
    const questionNode = getQuestionNode();

    expect(api.collectQuestionSummaries()[0]).toEqual(
      expect.objectContaining({
        questionType: "varnumeric",
        questionText: "Compute the speed of the object in m/s.",
      }),
    );

    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].parentElement).toBe(getInput("q129:11_answer").parentElement);
    expect(hosts[0].parentElement?.classList.contains("answer")).toBe(true);
    expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_answer");
  });

  it("mounts the algebra R widget and ignores the preview button", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("algebra", "attempt");
    const questionNode = getQuestionNode();

    expect(api.collectQuestionSummaries()[0]).toEqual(
      expect.objectContaining({
        questionType: "algebra",
        questionText: "Expand the expression \\((x + 2)^2\\).",
      }),
    );

    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].parentElement).toBe(getInput("q129:11_answer").parentElement);
    expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_answer");
  });

  it("mounts the R widget for a STACK radio question and applies the chosen option", async () => {
    const api = await getQuizAttemptTestApi();
    renderCustomQuestion(
      `
          <p>Which of the following is a prime number?</p>
          <div class="answer">
            <div class="option">
              <input
                type="radio"
                name="q129:11_ans1"
                id="q129:11_ans1_0"
                value="0"
                data-stack-input-type="radio"
              /><label for="q129:11_ans1_0" id="q129:11_ans1_0_label">9</label>
            </div>
            <div class="option">
              <input
                type="radio"
                name="q129:11_ans1"
                id="q129:11_ans1_1"
                value="1"
                data-stack-input-type="radio"
              /><label for="q129:11_ans1_1" id="q129:11_ans1_1_label">11</label>
            </div>
          </div>`,
      "stack",
    );
    const questionNode = getQuestionNode();
    api.setSourceAnswerData(CUSTOM_ID, "external", exactAnswerData("11"));
    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].parentElement).toBe(questionNode.querySelector(".answer"));
    expect(hosts[0].hasAttribute("data-reduxshare-inline-widget")).toBe(false);

    const root = openWidgetMenu(hosts[0]);
    const option = root.querySelector<HTMLElement>(
      '[data-answer-menu="external-exact"] [data-answer-label="11"]',
    );
    expect(option).toBeInstanceOf(HTMLElement);
    option!.click();

    expect(getInput("q129:11_ans1_1").checked).toBe(true);
    expect(getInput("q129:11_ans1_0").checked).toBe(false);
  });
});
