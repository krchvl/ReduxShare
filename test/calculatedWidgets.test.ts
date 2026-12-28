import { describe, expect, it } from "vitest";
import type { AnswerData } from "../src/model";
import { getQuizAttemptTestApi } from "./helpers/quizAttemptApi";
import { loadQuestionFixture } from "./helpers/fixtures";
import { exactAnswerData, unknownAnswerData } from "./helpers/sourceData";

const CALCULATED_ID = "3699";
const CALCULATED_SIMPLE_ID = "3700";
const CALCULATED_MULTI_ID = "3699";

const NUMERICAL_MARKUP_VARIANTS = {
  plain: `
      <div class="qtext"><p>Найдите площадь прямоугольника со сторонами 3 и 6.7.</p></div>
      <div class="ablock d-flex flex-wrap align-items-center">
        <label for="q129:11_answer">Answer:</label
        ><span class="answer"
          ><input type="text" name="q129:11_answer" id="q129:11_answer" size="30" class="form-control d-inline"
        /></span>
      </div>`,
  "units select": `
      <div class="qtext"><p>Вычислите скорость.</p></div>
      <div class="ablock d-flex flex-wrap align-items-center">
        <label for="q129:11_answer">Answer:</label
        ><span class="answer"
          ><input type="text" name="q129:11_answer" id="q129:11_answer" size="30" class="form-control d-inline" />
          <label class="visually-hidden" for="menuq129:11_unit">Select unit</label>
          <select id="menuq129:11_unit" class="select d-inline-block" name="q129:11_unit">
            <option value="">Choose...</option>
            <option value="m/s">m/s</option>
            <option value="km/h">km/h</option>
          </select></span
        >
      </div>`,
  "units radio": `
      <div class="qtext"><p>Вычислите скорость.</p></div>
      <div class="ablock d-flex flex-wrap align-items-center">
        <label for="q129:11_answer">Answer:</label
        ><span class="answer"
          ><input type="text" name="q129:11_answer" id="q129:11_answer" size="30" class="form-control d-inline" />
          <span class="unitchoices">
            <label for="q129:11_unit_1" class="unitchoice"
              ><input type="radio" id="q129:11_unit_1" value="m/s" name="q129:11_unit" />m/s</label
            >
            <label for="q129:11_unit_2" class="unitchoice"
              ><input type="radio" id="q129:11_unit_2" value="km/h" name="q129:11_unit" />km/h</label
            >
          </span></span
        >
      </div>`,
  "answer inside question text": `
      <div class="qtext">
        <p>
          Площадь равна
          <label for="q129:11_answer" class="visually-hidden">Answer</label
          ><input type="text" name="q129:11_answer" id="q129:11_answer" size="7" class="form-control d-inline" />
        </p>
      </div>`,
} as const;

function renderCalculatedQuestion(questionType: string, body: string) {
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

function clickMenuOption(root: ShadowRoot, selector: string) {
  const option = root.querySelector<HTMLElement>(selector);
  expect(option).toBeInstanceOf(HTMLElement);
  option!.click();
}

describe("calculated question R widgets", () => {
  it.each([
    ["calculated", CALCULATED_ID, "q129:11_answer"],
    ["calculatedsimple", CALCULATED_SIMPLE_ID, "q137:13_answer"],
  ] as const)(
    "mounts one inline R widget next to the answer field for %s",
    async (type, questionId, inputId) => {
      const api = await getQuizAttemptTestApi();
      loadQuestionFixture(type, "attempt");
      const questionNode = getQuestionNode();
      document.querySelectorAll('[data-reduxshare-answer-widget="true"]').forEach((node) => {
        if (!node.shadowRoot) {
          node.remove();
        }
      });

      expect(api.collectQuestionSummaries()).toEqual([
        expect.objectContaining({ questionId, questionType: type }),
      ]);

      api.mountAnswerWidgets();

      const input = document.getElementById(inputId);
      expect(input).toBeInstanceOf(HTMLInputElement);
      const hosts = getLiveWidgetHosts(questionNode);
      expect(hosts).toHaveLength(1);
      expect(hosts[0].parentElement).toBe(input!.parentElement);
      expect(hosts[0].parentElement?.getAttribute("data-reduxshare-text-control")).toBe("true");
      expect(hosts[0].getAttribute("data-reduxshare-inline-widget")).toBe("true");
      expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe(inputId);
      expect(hosts[0].hidden).toBe(false);
      const trigger = hosts[0].shadowRoot!.querySelector<HTMLButtonElement>(".trigger");
      expect(trigger).toBeInstanceOf(HTMLButtonElement);
      expect(trigger!.textContent).toBe("R");
    },
  );

  it.each(Object.entries(NUMERICAL_MARKUP_VARIANTS))(
    "mounts the R widget for calculated with %s markup",
    async (_name, body) => {
      const api = await getQuizAttemptTestApi();
      renderCalculatedQuestion("calculated", body);
      const questionNode = getQuestionNode();

      api.mountAnswerWidgets();

      const input = document.getElementById("q129:11_answer");
      expect(input).toBeInstanceOf(HTMLInputElement);
      const hosts = getLiveWidgetHosts(questionNode);
      expect(hosts).toHaveLength(1);
      expect(hosts[0].parentElement).toBe(input!.parentElement);
      expect(hosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:11_answer");
    },
  );

  it("applies an exact calculated answer from the R menu into the answer field", async () => {
    const api = await getQuizAttemptTestApi();
    renderCalculatedQuestion("calculated", NUMERICAL_MARKUP_VARIANTS.plain);
    api.setSourceAnswerData(CALCULATED_ID, "reduxshare", exactAnswerData("20.1"));
    api.setSourceAnswerData(CALCULATED_ID, "external", unknownAnswerData("7.5", 3));

    api.mountAnswerWidgets();

    const trigger =
      getLiveWidgetHosts()[0].shadowRoot!.querySelector<HTMLButtonElement>(".trigger");
    expect(trigger).toBeInstanceOf(HTMLButtonElement);
    trigger!.click();

    const root = getPortalRoot();
    const externalTab = root.querySelector<HTMLButtonElement>('[data-menu-tab="external"]');
    expect(externalTab?.dataset.active).toBe("true");
    expect(
      root.querySelector('[data-answer-menu="external-exact"] [data-answer-label="20.1"]'),
    ).toBeNull();

    const internalTab = root.querySelector<HTMLButtonElement>('[data-menu-tab="internal"]');
    expect(internalTab).toBeInstanceOf(HTMLButtonElement);
    internalTab!.click();
    expect(internalTab!.dataset.active).toBe("true");

    clickMenuOption(root, '[data-answer-menu="reduxshare-exact"] [data-answer-label="20.1"]');

    expect((document.getElementById("q129:11_answer") as HTMLInputElement).value).toBe("20.1");
  });

  it("mounts one R widget for calculatedmulti and applies the chosen option", async () => {
    const api = await getQuizAttemptTestApi();
    loadQuestionFixture("calculatedmulti", "attempt");
    const questionNode = getQuestionNode();
    document.querySelectorAll('[data-reduxshare-answer-widget="true"]').forEach((node) => {
      if (!node.shadowRoot) {
        node.remove();
      }
    });
    api.setSourceAnswerData(CALCULATED_MULTI_ID, "external", exactAnswerData("9.5 * 8.1"));

    api.mountAnswerWidgets();

    const hosts = getLiveWidgetHosts(questionNode);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].parentElement).toBe(questionNode.querySelector(".answer"));
    expect(hosts[0].hasAttribute("data-reduxshare-inline-widget")).toBe(false);

    hosts[0].shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
    const root = getPortalRoot();
    clickMenuOption(root, '[data-answer-menu="external-exact"] [data-answer-label="9.5 * 8.1"]');

    expect((document.getElementById("q135:12_answer0") as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById("q135:12_answer1") as HTMLInputElement).checked).toBe(false);
  });

  it("keeps mounting R widgets for the other questions when one question fails", async () => {
    const api = await getQuizAttemptTestApi();
    renderCalculatedQuestion("calculated", NUMERICAL_MARKUP_VARIANTS.plain);
    const brokenQuestion = document.querySelector<HTMLElement>(".que")!;
    const healthyQuestion = brokenQuestion.cloneNode(true) as HTMLElement;
    healthyQuestion.id = "question-129-12";
    healthyQuestion.classList.replace("calculated", "shortanswer");
    healthyQuestion.querySelectorAll<HTMLElement>("[id], [name], [for]").forEach((node) => {
      for (const attribute of ["id", "name", "for"]) {
        const value = node.getAttribute(attribute);
        if (value) {
          node.setAttribute(attribute, value.replace("129:11", "129:12"));
        }
      }
    });
    const healthyPostData =
      healthyQuestion.querySelector<HTMLInputElement>(".questionflagpostdata")!;
    healthyPostData.value = healthyPostData.value.replace("qid=3699", "qid=3700");
    brokenQuestion.after(healthyQuestion);
    api.setSourceAnswerData(CALCULATED_ID, "reduxshare", {
      anchors: [],
      suggestions: [],
      submissions: [],
      slots: null,
    } as unknown as AnswerData);

    api.mountAnswerWidgets();

    expect(getLiveWidgetHosts(brokenQuestion)).toHaveLength(0);
    const healthyHosts = getLiveWidgetHosts(healthyQuestion);
    expect(healthyHosts).toHaveLength(1);
    expect(healthyHosts[0].getAttribute("data-reduxshare-text-input-id")).toBe("q129:12_answer");
  });
});
