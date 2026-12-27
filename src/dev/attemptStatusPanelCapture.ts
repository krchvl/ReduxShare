import { getContentTranslator } from "../i18n/contentI18n";
import { DEFAULT_SETTINGS } from "../types";
import {
  renderAttemptStatusPanel,
  setAttemptStatusPanelTourMode,
  updateAttemptStatusPanelProgress,
} from "../content/quizAttempt/attemptStatusPanel";
import {
  setCurrentQuizAttemptContext,
  setCurrentStoredState,
  setCurrentT,
  setStealthModeEnabled,
} from "../state";

const totalQuestions = 10;
const navigation = document.createElement("nav");
navigation.id = "mod_quiz_navblock";
navigation.style.display = "none";
for (let index = 0; index < totalQuestions; index += 1) {
  const questionNumber = index + 1;
  const button = document.createElement("a");
  button.className = index === 0 ? "qnbutton thispage" : "qnbutton";
  button.title = `Question ${questionNumber} - Not yet answered`;
  button.textContent = String(questionNumber);
  navigation.append(button);
}
document.body.append(navigation);
const timer = document.createElement("span");
timer.id = "quiz-time-left";
timer.textContent = "24:18";
timer.style.display = "none";
document.body.append(timer);

Object.assign(window, {
  chrome: {
    runtime: { getURL: (path: string) => `/${path}` },
    storage: { local: { get: async () => ({}), set: async () => undefined } },
  },
});

setCurrentT(getContentTranslator("ru"));
setCurrentStoredState({
  settings: { ...DEFAULT_SETTINGS, language: "ru", colorScheme: "dark" },
  userProfile: { username: "vladislav" },
});
setCurrentQuizAttemptContext({
  domain: "school.moodledemo.net",
  pageUrl: "https://school.moodledemo.net/mod/quiz/attempt.php",
  detectedAt: new Date().toISOString(),
  courseId: 1,
  contextInstanceId: 1,
  attemptId: "1",
  moodleUserId: "1",
  questionCount: totalQuestions,
  questions: [],
});
setStealthModeEnabled(false);
setAttemptStatusPanelTourMode(true);
renderAttemptStatusPanel();

const host = document.getElementById("reduxshare-attempt-status-panel") as HTMLDivElement;
const shadowRoot = host.shadowRoot;
if (!shadowRoot) throw new Error("Production attempt status panel did not render");

window.captureAttemptStatusPanel = (answeredQuestions: number) => {
  navigation.querySelectorAll<HTMLElement>(".qnbutton").forEach((button, index) => {
    const answered = index < answeredQuestions;
    button.classList.toggle("answersaved", answered);
    button.title = `Question ${index + 1} - ${answered ? "Answer saved" : "Not yet answered"}`;
  });
  updateAttemptStatusPanelProgress();
};

declare global {
  interface Window {
    captureAttemptStatusPanel: (answeredQuestions: number) => void;
  }
}

document.documentElement.dataset.captureReady = "true";
