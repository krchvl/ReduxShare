import {
  AI_DISABLED_QUESTION_TYPES,
  type GenerateAiAnswerPayload,
  isFetchAiModelsMessage,
  isFetchAiUsageMessage,
  isGenerateAiAnswerMessage,
  isTestAiConnectionMessage,
  type AiModelsResponse,
  type AiResponse,
  type AiUsageResponse,
} from "../lib/ai";
import {
  fetchAiModelOptions,
  fetchOfficialAiUsage,
  generateAiAnswer,
  hasUsableAiSettings,
  testAiConnection,
} from "../lib/aiProvider";
import {
  fetchReduxShareQuizPreviewTasks,
  fetchReduxShareTasks,
  saveReduxShareReviewAnswers,
  saveUserAnswerSelection,
  voteTaskAnswer,
  type QuizPreviewTaskResult,
  type SaveReduxShareReviewPayload,
  type SaveUserAnswerPayload,
} from "../lib/quizTasks";
import {
  fetchEssayExamples,
  saveEssayExample,
  voteEssayExample,
  type FetchEssayExamplesPayload,
  type SaveEssayExamplePayload,
  type VoteEssayExamplePayload,
} from "../lib/essayExamples";
import {
  flushPendingReviewSaves,
  flushPendingReviewSavesWithStoredState,
  handleSharedAlarmForPendingSaves,
  queuePendingReviewSave,
  queuePendingSelectionSave,
  schedulePendingFlushAlarm,
  updatePendingFlushAlarmAfterFlush,
  type PendingSaveFlushDeps,
  type PendingSaveFlushResult,
} from "./reviewSaveQueue";
import {
  EXTERNAL_TYPE_PROBE_ORDER,
  fetchQuestionVariants,
  hasExternalAnswerRows,
  fetchExternalAnswer,
  probeExternalQuestionType,
  type ExternalQuestionRequest,
  type ExternalVariantResult,
  type ExternalVariantsPayload,
} from "../lib/externalProvider";
import { getRequestErrorMessage, getTranslator, type TranslationKey } from "../i18n";
import { resolveLanguage } from "../shared/i18nCore";
import { handleRuntimeInstalled } from "./onboardingInstall";
import {
  UPDATE_ALARM_NAME,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_RETRY_INTERVAL_MS,
  compareVersions,
  fetchLatestUpdateInfo,
  getCurrentExtensionVersion,
  isUpdateCheckDue,
  normalizeUpdateState,
  type CheckUpdateMessage,
  type CheckUpdatePayload,
  type GetUpdateStateMessage,
  type UpdateCheckResponse,
} from "../lib/updates";
import {
  fetchOwnUserProfile,
  fetchUserAttemptHistory,
  fetchUserLeaderboard,
  recordUserQuizProgress,
  touchUserProfile,
  type UserAttemptHistory,
  type UserLeaderboard,
} from "../lib/userProfiles";
import { login, register } from "../lib/auth";
import { APP_STORAGE_KEY, QUIZ_REVIEW_SAVE_DIAGNOSTICS_STORAGE_KEY } from "../shared/storageKeys";
import type { AuthSession, LoginCredentials, RegisterCredentials } from "../types";
import {
  CHECK_UPDATE_MESSAGE,
  FETCH_ATTEMPT_HISTORY_MESSAGE,
  FETCH_ESSAY_EXAMPLES_MESSAGE,
  FETCH_LEADERBOARD_MESSAGE,
  FETCH_OWN_PROFILE_MESSAGE,
  FETCH_QUIZ_ANSWERS_MESSAGE,
  FETCH_QUIZ_PREVIEW_MESSAGE,
  GET_UPDATE_STATE_MESSAGE,
  LOGIN_MESSAGE,
  PATCH_STORED_STATE_MESSAGE,
  PING_SERVER_MESSAGE,
  PRELOAD_QUIZ_QUESTIONS_MESSAGE,
  RECORD_QUIZ_PROGRESS_MESSAGE,
  REGISTER_MESSAGE,
  SAVE_ESSAY_EXAMPLE_MESSAGE,
  SAVE_REVIEW_ANSWERS_MESSAGE,
  SAVE_USER_ANSWER_MESSAGE,
  TOUCH_PROFILE_MESSAGE,
  VOTE_ANSWER_MESSAGE,
  VOTE_ESSAY_EXAMPLE_MESSAGE,
} from "../shared/messages";
import { logReduxShareInfo, logReduxShareWarning } from "../logic/runtime";
import {
  loadStoredState,
  patchStoredStateLocally as saveStoredStatePatch,
  type StoredStatePatch,
} from "../lib/storage";
import { isAuthSessionForProvider, isOfficialAiAvailable } from "../lib/envConfig";
import {
  ensureActivePocketBaseServer,
  initActivePocketBaseServerSync,
  measurePocketBasePing,
} from "../lib/pocketbase";
import { getQuizQuestionStubs, recordQuizQuestions } from "../lib/quizQuestionRegistry";
import type {
  AnswerData,
  AnswerVoteResponse,
  EssayExamplesResponse,
  EssayExampleSaveResponse,
  EssayExampleVoteResponse,
  QuizPreviewRequestPayload,
} from "../model";
import { createEmptyAnswerData, getAnswerData } from "../data/answerData";
import {
  normalizeAiSettings,
  type AiSettings,
  type StoredState,
  type UpdateState,
  type UserProfile,
} from "../types";

interface FetchQuizAnswersPayload extends ExternalVariantsPayload {
  domain: string;
  courseId: number | null;
  quizId: number | null;
  questions: ExternalQuestionRequest[];
}

interface FetchQuizAnswersMessage {
  type: typeof FETCH_QUIZ_ANSWERS_MESSAGE;
  payload: FetchQuizAnswersPayload;
}

interface RecordQuizProgressPayload {
  moodleDomain: string | null;
  solvedTestsDelta: number;
  solvedTasksDelta: number;
}

interface RecordQuizProgressMessage {
  type: typeof RECORD_QUIZ_PROGRESS_MESSAGE;
  payload: RecordQuizProgressPayload;
}

interface SaveReviewAnswersMessage {
  type: typeof SAVE_REVIEW_ANSWERS_MESSAGE;
  payload: SaveReduxShareReviewPayload;
}

interface SaveUserAnswerMessage {
  type: typeof SAVE_USER_ANSWER_MESSAGE;
  payload: SaveUserAnswerPayload;
}

interface FetchOwnProfileMessage {
  type: typeof FETCH_OWN_PROFILE_MESSAGE;
}

interface FetchOwnProfileResponse {
  ok: boolean;
  error?: string;
  userProfile?: UserProfile;
}

interface LoginMessage {
  type: typeof LOGIN_MESSAGE;
  payload: LoginCredentials;
}

interface LoginResponse {
  ok: boolean;
  error?: string;
  authSession?: AuthSession;
}

interface RegisterMessage {
  type: typeof REGISTER_MESSAGE;
  payload: RegisterCredentials;
}

interface RegisterResponse {
  ok: boolean;
  error?: string;
  authSession?: AuthSession | null;
  message?: string;
}

interface TouchProfilePayload {
  authSession: AuthSession;
  moodleDomain: string | null;
  seed: {
    email?: string | null;
    username?: string | null;
  };
}

interface TouchProfileMessage {
  type: typeof TOUCH_PROFILE_MESSAGE;
  payload: TouchProfilePayload;
}

interface TouchProfileResponse {
  ok: boolean;
  error?: string;
  authSession?: AuthSession;
  userProfile?: UserProfile;
}

interface PingServerMessage {
  type: typeof PING_SERVER_MESSAGE;
  payload: { url: string };
}

interface PingServerResponse {
  ok: boolean;
  error?: string;
  latencyMs?: number | null;
}

interface FetchLeaderboardMessage {
  type: typeof FETCH_LEADERBOARD_MESSAGE;
}

interface FetchLeaderboardResponse {
  ok: boolean;
  error?: string;
  leaderboard?: UserLeaderboard;
}

interface FetchAttemptHistoryMessage {
  type: typeof FETCH_ATTEMPT_HISTORY_MESSAGE;
}

interface FetchAttemptHistoryResponse {
  ok: boolean;
  error?: string;
  history?: UserAttemptHistory;
}

interface VoteAnswerPayload {
  taskId: string;
  value: 1 | -1;
}

interface VoteAnswerMessage {
  type: typeof VOTE_ANSWER_MESSAGE;
  payload: VoteAnswerPayload;
}

interface FetchEssayExamplesMessage {
  type: typeof FETCH_ESSAY_EXAMPLES_MESSAGE;
  payload: FetchEssayExamplesPayload;
}

interface SaveEssayExampleMessage {
  type: typeof SAVE_ESSAY_EXAMPLE_MESSAGE;
  payload: SaveEssayExamplePayload;
}

interface VoteEssayExampleMessage {
  type: typeof VOTE_ESSAY_EXAMPLE_MESSAGE;
  payload: VoteEssayExamplePayload;
}

interface FetchQuizPreviewMessage {
  type: typeof FETCH_QUIZ_PREVIEW_MESSAGE;
  payload: QuizPreviewRequestPayload;
}

interface PreloadQuizQuestionsPayload {
  domain: string;
  courseId: number | null;
  quizId: number | null;
  questions: Array<ExternalQuestionRequest & { questionText?: string | null }>;
}

interface PreloadQuizQuestionsMessage {
  type: typeof PRELOAD_QUIZ_QUESTIONS_MESSAGE;
  payload: PreloadQuizQuestionsPayload;
}

interface PatchStoredStateMessage {
  type: typeof PATCH_STORED_STATE_MESSAGE;
  patch: StoredStatePatch;
}

const ALLOWED_STORED_STATE_PATCH_KEYS = new Set([
  "authSession",
  "settings",
  "userProfile",
  "guestMode",
  "popupState",
  "updateState",
  "latestQuizAttemptContext",
  "moodleDomain",
]);

function isPatchStoredStateMessage(message: unknown): message is PatchStoredStateMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as { type?: unknown; patch?: unknown };

  if (candidate.type !== PATCH_STORED_STATE_MESSAGE) {
    return false;
  }

  if (!candidate.patch || typeof candidate.patch !== "object" || Array.isArray(candidate.patch)) {
    return false;
  }

  return Object.keys(candidate.patch).every((key) => ALLOWED_STORED_STATE_PATCH_KEYS.has(key));
}

interface QuizPreviewQuestionResult {
  questionId: string | null;
  questionType: string | null;
  questionHash: string | null;
  questionText: string | null;

  reduxshare: AnswerData;
  external: AnswerData;
}

interface QuizPreviewResponse {
  ok: boolean;
  error?: string;
  authRequired?: boolean;
  questions?: QuizPreviewQuestionResult[];
}

interface QuizVariantResult {
  questionId: string | null;
  questionType: string | null;
  questionHash: string | null;
  ok: boolean;
  status?: number;
  data?: unknown;
  answerCount?: number;
  error?: string;
}

interface QuizAnswersResponse {
  ok: boolean;
  error?: string;
  reduxshareResults?: QuizVariantResult[];
  externalResults?: QuizVariantResult[];
}

interface RecordQuizProgressResponse {
  ok: boolean;
  error?: string;
  userProfile?: UserProfile;
}

interface SaveReviewAnswersResponse {
  ok: boolean;
  error?: string;
  imported?: boolean;
  savedCount?: number;
  queued?: boolean;
}

function isFetchQuizAnswersMessage(message: unknown): message is FetchQuizAnswersMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<FetchQuizAnswersMessage>;

  return candidate.type === FETCH_QUIZ_ANSWERS_MESSAGE && typeof candidate.payload === "object";
}

function isRecordQuizProgressMessage(message: unknown): message is RecordQuizProgressMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<RecordQuizProgressMessage>;

  return candidate.type === RECORD_QUIZ_PROGRESS_MESSAGE && typeof candidate.payload === "object";
}

function isSaveReviewAnswersMessage(message: unknown): message is SaveReviewAnswersMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<SaveReviewAnswersMessage>;

  return candidate.type === SAVE_REVIEW_ANSWERS_MESSAGE && typeof candidate.payload === "object";
}

function isSaveUserAnswerMessage(message: unknown): message is SaveUserAnswerMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<SaveUserAnswerMessage>;

  return candidate.type === SAVE_USER_ANSWER_MESSAGE && typeof candidate.payload === "object";
}

function isFetchOwnProfileMessage(message: unknown): message is FetchOwnProfileMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  return (message as Partial<FetchOwnProfileMessage>).type === FETCH_OWN_PROFILE_MESSAGE;
}

function isLoginMessage(message: unknown): message is LoginMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<LoginMessage>;

  return (
    candidate.type === LOGIN_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null
  );
}

function isRegisterMessage(message: unknown): message is RegisterMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<RegisterMessage>;

  return (
    candidate.type === REGISTER_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null
  );
}

function isTouchProfileMessage(message: unknown): message is TouchProfileMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<TouchProfileMessage>;

  return (
    candidate.type === TOUCH_PROFILE_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null
  );
}

function isPingServerMessage(message: unknown): message is PingServerMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<PingServerMessage>;

  return (
    candidate.type === PING_SERVER_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null &&
    typeof candidate.payload.url === "string" &&
    candidate.payload.url.length > 0
  );
}

function isFetchLeaderboardMessage(message: unknown): message is FetchLeaderboardMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  return (message as Partial<FetchLeaderboardMessage>).type === FETCH_LEADERBOARD_MESSAGE;
}

function isFetchAttemptHistoryMessage(message: unknown): message is FetchAttemptHistoryMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  return (message as Partial<FetchAttemptHistoryMessage>).type === FETCH_ATTEMPT_HISTORY_MESSAGE;
}

function isVoteAnswerMessage(message: unknown): message is VoteAnswerMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<VoteAnswerMessage>;

  return (
    candidate.type === VOTE_ANSWER_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null &&
    typeof candidate.payload.taskId === "string" &&
    candidate.payload.taskId.length > 0 &&
    (candidate.payload.value === 1 || candidate.payload.value === -1)
  );
}

function isFetchEssayExamplesMessage(message: unknown): message is FetchEssayExamplesMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<FetchEssayExamplesMessage>;

  return (
    candidate.type === FETCH_ESSAY_EXAMPLES_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null &&
    Array.isArray(candidate.payload.questions)
  );
}

function isSaveEssayExampleMessage(message: unknown): message is SaveEssayExampleMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<SaveEssayExampleMessage>;

  return (
    candidate.type === SAVE_ESSAY_EXAMPLE_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null &&
    typeof candidate.payload.body === "string" &&
    candidate.payload.body.trim().length > 0
  );
}

function isVoteEssayExampleMessage(message: unknown): message is VoteEssayExampleMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<VoteEssayExampleMessage>;

  return (
    candidate.type === VOTE_ESSAY_EXAMPLE_MESSAGE &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null &&
    typeof candidate.payload.exampleId === "string" &&
    candidate.payload.exampleId.length > 0 &&
    (candidate.payload.value === 1 || candidate.payload.value === -1)
  );
}

function isFetchQuizPreviewMessage(message: unknown): message is FetchQuizPreviewMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<FetchQuizPreviewMessage>;

  return candidate.type === FETCH_QUIZ_PREVIEW_MESSAGE && typeof candidate.payload === "object";
}

function isPreloadQuizQuestionsMessage(message: unknown): message is PreloadQuizQuestionsMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<PreloadQuizQuestionsMessage>;

  return candidate.type === PRELOAD_QUIZ_QUESTIONS_MESSAGE && typeof candidate.payload === "object";
}

function isCheckUpdateMessage(message: unknown): message is CheckUpdateMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<CheckUpdateMessage>;

  return candidate.type === CHECK_UPDATE_MESSAGE;
}

function isGetUpdateStateMessage(message: unknown): message is GetUpdateStateMessage {
  if (!message || typeof message !== "object") {
    return false;
  }

  const candidate = message as Partial<GetUpdateStateMessage>;

  return candidate.type === GET_UPDATE_STATE_MESSAGE;
}

function sendErrorResponse<TResponse extends { ok: false; error?: string }>(
  error: unknown,
  sendResponse: (response: TResponse) => void,
  fallbackKey: TranslationKey = "errors.externalRequest",
) {
  let responseSent = false;

  void loadStoredState()
    .then((storedState) => {
      if (!responseSent) {
        responseSent = true;
        sendResponse({
          ok: false,
          error: getRequestErrorMessage(error, storedState.settings?.language, fallbackKey),
        } as TResponse);
      }
    })
    .catch(() => {
      if (!responseSent) {
        responseSent = true;
        sendResponse({
          ok: false,
          error: getRequestErrorMessage(error, undefined, fallbackKey),
        } as TResponse);
      }
    });
}

async function saveReviewSaveDiagnostics(stage: string, details: Record<string, unknown> = {}) {
  try {
    await chrome.storage.local.set({
      [QUIZ_REVIEW_SAVE_DIAGNOSTICS_STORAGE_KEY]: {
        stage,
        savedAt: new Date().toISOString(),
        details,
      },
    });
  } catch {}
}

const pendingSaveFlushDeps: PendingSaveFlushDeps = {
  loadStoredState: () => loadStoredState(),
  saveStoredStatePatch: (patch) => saveStoredStatePatch(patch),
  saveDiagnostics: saveReviewSaveDiagnostics,
};

function runPendingSaveFlush(
  flush: Promise<PendingSaveFlushResult | null>,
  trigger: "sw-start" | "storage-change",
) {
  void flush
    .then(async (result) => {
      if (result && result.flushedCount > 0) {
        await saveReviewSaveDiagnostics("background-pending-save-flush-result", {
          flushedPendingCount: result.flushedCount,
          remainingPendingCount: result.remainingCount,
          trigger,
        });
      }

      await updatePendingFlushAlarmAfterFlush();
    })
    .catch((error) => {
      void saveReviewSaveDiagnostics("background-pending-save-flush-error", {
        error: error instanceof Error ? error.message : String(error),
        trigger,
      });
      void schedulePendingFlushAlarm();
    });
}

function ensureUpdateAlarm() {
  if (!chrome.alarms?.get || !chrome.alarms?.create) {
    return;
  }

  chrome.alarms.get(UPDATE_ALARM_NAME, (alarm) => {
    if (alarm) {
      return;
    }

    void chrome.alarms.create(UPDATE_ALARM_NAME, {
      delayInMinutes: UPDATE_CHECK_INTERVAL_MS / 60_000,
      periodInMinutes: UPDATE_CHECK_INTERVAL_MS / 60_000,
    });
  });
}

let updateCheckPromise: Promise<UpdateState> | null = null;

async function performUpdateCheck(payload: CheckUpdatePayload = {}): Promise<UpdateState> {
  const storedState = await loadStoredState();
  const currentVersion = getCurrentExtensionVersion();
  const currentUpdateState = normalizeUpdateState(storedState.updateState, currentVersion);

  if (!payload.force && !isUpdateCheckDue(currentUpdateState)) {
    return currentUpdateState;
  }

  const checkingState = normalizeUpdateState(
    {
      ...currentUpdateState,
      status: "checking",
      error: null,
    },
    currentVersion,
  );
  await saveStoredStatePatch({ updateState: checkingState });

  try {
    const latestUpdate = await fetchLatestUpdateInfo(currentVersion);
    const checkedAt = new Date();
    const updateState = normalizeUpdateState(
      {
        status:
          compareVersions(latestUpdate.version, currentVersion) > 0 ? "available" : "up-to-date",
        source: latestUpdate.source,
        currentVersion,
        latestVersion: latestUpdate.version,
        checkedAt: checkedAt.toISOString(),
        nextCheckAt: new Date(checkedAt.getTime() + UPDATE_CHECK_INTERVAL_MS).toISOString(),
        releaseUrl: latestUpdate.releaseUrl,
        error: null,
      },
      currentVersion,
    );

    await saveStoredStatePatch({ updateState });
    return updateState;
  } catch (error) {
    const checkedAt = new Date();
    const updateState = normalizeUpdateState(
      {
        ...currentUpdateState,
        status: "error",
        currentVersion,
        checkedAt: checkedAt.toISOString(),
        nextCheckAt: new Date(checkedAt.getTime() + UPDATE_RETRY_INTERVAL_MS).toISOString(),
        error: getRequestErrorMessage(error, undefined, "errors.updateCheckFailed"),
      },
      currentVersion,
    );

    await saveStoredStatePatch({ updateState });
    return updateState;
  }
}

function checkForUpdates(payload: CheckUpdatePayload = {}) {
  if (!updateCheckPromise) {
    updateCheckPromise = performUpdateCheck(payload).finally(() => {
      updateCheckPromise = null;
    });
  }

  return updateCheckPromise;
}

async function handleGetUpdateState(): Promise<UpdateCheckResponse> {
  const storedState = await loadStoredState();

  return {
    ok: true,
    updateState: normalizeUpdateState(storedState.updateState),
  };
}

async function handleCheckUpdate(payload: CheckUpdatePayload = {}): Promise<UpdateCheckResponse> {
  ensureUpdateAlarm();

  return {
    ok: true,
    updateState: await checkForUpdates(payload),
  };
}

function getStoredAuthSession(storedState: Partial<StoredState>) {
  const authSession = storedState.authSession;

  if (!authSession?.user.id) {
    return null;
  }

  return isAuthSessionForProvider(authSession) ? authSession : null;
}

async function isSessionStillValid(originalSession: AuthSession | null): Promise<boolean> {
  if (!originalSession) {
    return true;
  }
  const currentStoredState = await loadStoredState();
  const currentSession = getStoredAuthSession(currentStoredState);
  return currentSession?.accessToken === originalSession.accessToken;
}

async function hasStoredAuthSessionChangedSince(accessToken: string | null): Promise<boolean> {
  const storedState = await loadStoredState();
  return (getStoredAuthSession(storedState)?.accessToken ?? null) !== accessToken;
}

async function isStoredAuthSessionForUser(userId: string): Promise<boolean> {
  const storedState = await loadStoredState();
  return getStoredAuthSession(storedState)?.user.id === userId;
}

async function handleFetchQuizAnswers(
  payload: FetchQuizAnswersPayload,
): Promise<QuizAnswersResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (payload.courseId === null || payload.quizId === null) {
    return {
      ok: false,
      error: t("errors.moodleIdsMissing"),
    };
  }

  await recordQuizQuestions(payload.domain, payload.courseId, payload.quizId, payload.questions);

  const externalResultsPromise = Promise.all(
    payload.questions.map((question) =>
      fetchQuestionVariants(payload, question, storedState.settings?.language),
    ),
  );

  const emptyReduxshareResults = payload.questions.map((question) => ({
    questionId: question.questionId,
    questionType: question.questionType,
    questionHash: question.questionHash,
    ok: true,
    data: null,
    answerCount: 0,
  }));

  if (!authSession) {
    const externalResults = await externalResultsPromise;
    return {
      ok: true,
      reduxshareResults: emptyReduxshareResults,
      externalResults,
    };
  }

  const reduxshareResponse = await fetchReduxShareTasks(
    authSession,
    payload,
    storedState.settings?.language,
  );
  await saveStoredStatePatch({ authSession: reduxshareResponse.authSession });

  const externalResults = await externalResultsPromise;

  return {
    ok: true,
    reduxshareResults: reduxshareResponse.results,
    externalResults,
  };
}

async function handleVoteAnswer(payload: VoteAnswerPayload): Promise<AnswerVoteResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const result = await voteTaskAnswer(authSession, payload);
  await saveStoredStatePatch({ authSession: result.authSession });

  return {
    ok: true,
    votesUp: result.votesUp,
    votesDown: result.votesDown,
    myVote: result.myVote,
  };
}

async function handleFetchEssayExamples(
  payload: FetchEssayExamplesPayload,
): Promise<EssayExamplesResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const result = await fetchEssayExamples(authSession, payload);
  await saveStoredStatePatch({ authSession: result.authSession });

  return {
    ok: true,
    results: result.results,
  };
}

async function handleSaveEssayExample(
  payload: SaveEssayExamplePayload,
): Promise<EssayExampleSaveResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const result = await saveEssayExample(authSession, payload);
  await saveStoredStatePatch({ authSession: result.authSession });

  return {
    ok: true,
    example: result.example,
  };
}

async function handleVoteEssayExample(
  payload: VoteEssayExamplePayload,
): Promise<EssayExampleVoteResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const result = await voteEssayExample(authSession, payload);
  await saveStoredStatePatch({ authSession: result.authSession });

  return {
    ok: true,
    votesUp: result.votesUp,
    votesDown: result.votesDown,
    myVote: result.myVote,
  };
}

async function handleFetchOwnProfile(): Promise<FetchOwnProfileResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const result = await fetchOwnUserProfile(authSession);
  await saveStoredStatePatch({
    authSession: result.authSession,
    userProfile: result.userProfile,
  });

  return {
    ok: true,
    userProfile: result.userProfile,
  };
}

async function handleFetchLeaderboard(): Promise<FetchLeaderboardResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const result = await fetchUserLeaderboard(authSession);
  await saveStoredStatePatch({ authSession: result.authSession });

  return {
    ok: true,
    leaderboard: result.leaderboard,
  };
}

async function handleFetchAttemptHistory(): Promise<FetchAttemptHistoryResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const result = await fetchUserAttemptHistory(authSession);
  await saveStoredStatePatch({ authSession: result.authSession });

  return {
    ok: true,
    history: result.history,
  };
}

async function handleLogin(payload: LoginCredentials): Promise<LoginResponse> {
  await ensureActivePocketBaseServer();
  const sessionBeforeRequest = getStoredAuthSession(await loadStoredState());
  const authSession = await login(payload);

  const sessionChangedSinceRequest = await hasStoredAuthSessionChangedSince(
    sessionBeforeRequest?.accessToken ?? null,
  );

  if (!sessionChangedSinceRequest) {
    await saveStoredStatePatch({ authSession });
  }

  return {
    ok: true,
    authSession,
  };
}

async function handleRegister(payload: RegisterCredentials): Promise<RegisterResponse> {
  await ensureActivePocketBaseServer();
  const sessionBeforeRequest = getStoredAuthSession(await loadStoredState());
  const result = await register(payload);

  if (result.authSession) {
    const sessionChangedSinceRequest = await hasStoredAuthSessionChangedSince(
      sessionBeforeRequest?.accessToken ?? null,
    );

    if (!sessionChangedSinceRequest) {
      await saveStoredStatePatch({ authSession: result.authSession });
    }

    return {
      ok: true,
      authSession: result.authSession,
    };
  }

  const storedState = await loadStoredState();

  return {
    ok: true,
    authSession: null,
    message: result.messageKey
      ? getTranslator(storedState.settings?.language)(result.messageKey)
      : undefined,
  };
}

async function handleTouchProfile(payload: TouchProfilePayload): Promise<TouchProfileResponse> {
  await ensureActivePocketBaseServer();

  try {
    const result = await touchUserProfile(payload.authSession, payload.moodleDomain, payload.seed);

    if (await isStoredAuthSessionForUser(payload.authSession.user.id)) {
      await saveStoredStatePatch({
        authSession: result.authSession,
        userProfile: result.userProfile,
      });
    }

    return {
      ok: true,
      authSession: result.authSession,
      userProfile: result.userProfile,
    };
  } catch (error) {
    logReduxShareWarning("ReduxShare: profile touch failed", {
      userId: payload.authSession.user.id,
      moodleDomain: payload.moodleDomain,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

async function handlePingServer(payload: { url: string }): Promise<PingServerResponse> {
  return {
    ok: true,
    latencyMs: await measurePocketBasePing(payload.url),
  };
}

async function handlePreloadQuizQuestions(
  payload: PreloadQuizQuestionsPayload,
): Promise<{ ok: boolean; found: number; total: number }> {
  const { domain, courseId, quizId, questions } = payload;

  logReduxShareInfo(`ReduxShare: handlePreloadQuizQuestions called:`, payload);

  if (courseId === null || quizId === null) {
    logReduxShareWarning(`ReduxShare: handlePreloadQuizQuestions: courseId or quizId is null`);
    return { ok: true, found: 0, total: questions.length };
  }

  const storedState = await loadStoredState();

  const existingStubs = await getQuizQuestionStubs(domain, courseId, quizId);
  const existingIds = new Set(existingStubs.map((stub) => stub.questionId));

  const newQuestions = questions.filter((q) => !existingIds.has(q.questionId ?? ""));

  if (newQuestions.length === 0) {
    logReduxShareInfo(`ReduxShare: handlePreloadQuizQuestions: all questions already cached`);
    return { ok: true, found: existingStubs.length, total: questions.length };
  }

  logReduxShareInfo(
    `ReduxShare: preloading ${newQuestions.length} quiz questions for ${domain}/${courseId}/${quizId}`,
  );

  let found = 0;

  for (const question of newQuestions) {
    const questionId = question.questionId?.trim();

    if (!questionId) {
      continue;
    }

    logReduxShareInfo(`ReduxShare: probing question ${questionId}`);

    for (const qtype of EXTERNAL_TYPE_PROBE_ORDER) {
      const probeRequest: ExternalQuestionRequest = {
        questionId,
        questionType: qtype,
        questionHash: question.questionHash?.trim() || null,
      };

      try {
        logReduxShareInfo(
          `ReduxShare: fetching external answer for question ${questionId} (${qtype})`,
        );
        const response = await fetchExternalAnswer(
          probeRequest,
          domain,
          courseId,
          quizId,
          storedState.settings?.language,
        );

        logReduxShareInfo(`ReduxShare: response for question ${questionId} (${qtype}):`, response);

        if (!response.ok) {
          logReduxShareInfo(
            `ReduxShare: request failed for question ${questionId} (${qtype}), continuing...`,
          );
          continue;
        }

        if (Array.isArray(response.data) && response.data.length === 0) {
          logReduxShareInfo(
            `ReduxShare: empty answer for question ${questionId} (${qtype}), continuing...`,
          );
          continue;
        }

        found++;
        logReduxShareInfo(
          `ReduxShare: preloaded question ${questionId} (${qtype}) from external source for ${domain}/${courseId}/${quizId}`,
        );
        break;
      } catch (error) {
        logReduxShareWarning(`ReduxShare: error probing question ${questionId} (${qtype}):`, error);
        continue;
      }
    }
  }

  if (found > 0) {
    logReduxShareInfo(`ReduxShare: recording ${found} probed questions to registry`);
    await recordQuizQuestions(domain, courseId, quizId, newQuestions);
  }

  return { ok: true, found, total: questions.length };
}

async function handleFetchQuizPreview(
  payload: QuizPreviewRequestPayload,
): Promise<QuizPreviewResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (payload.courseId === null || payload.quizId === null) {
    return {
      ok: false,
      error: t("errors.moodleIdsMissing"),
    };
  }

  if (!authSession) {
    return {
      ok: true,
      authRequired: true,
      questions: [],
    };
  }

  const previewResponse = await fetchReduxShareQuizPreviewTasks(authSession, payload);
  await saveStoredStatePatch({ authSession: previewResponse.authSession });

  const quizStubs = await getQuizQuestionStubs(payload.domain, payload.courseId, payload.quizId);
  const knownQuestionIds = new Set(previewResponse.results.map((result) => result.questionId));
  const stubResults: QuizPreviewTaskResult[] = quizStubs
    .filter((stub) => !knownQuestionIds.has(stub.questionId))
    .map((stub) => ({
      questionId: stub.questionId,
      questionType: stub.questionType,
      questionHash: stub.questionHash,
      questionText: stub.questionText ?? null,
      answerOptions: [],
      ok: false,
      data: null,
      answerCount: 0,
    }));
  const stubTextByQuestionId = new Map(
    quizStubs
      .filter((stub) => stub.questionText)
      .map((stub) => [stub.questionId, stub.questionText as string]),
  );

  const stubTypeByQuestionId = new Map(
    quizStubs
      .filter((stub) => stub.questionType)
      .map((stub) => [stub.questionId, stub.questionType as string]),
  );

  const previewEntries = [...previewResponse.results, ...stubResults];

  const externalRequests: ExternalQuestionRequest[] = previewEntries.map((result) => ({
    questionId: result.questionId,
    questionType: stubTypeByQuestionId.get(result.questionId ?? "") ?? result.questionType,
    questionHash: result.questionHash,
  }));

  const externalPayload: ExternalVariantsPayload = {
    domain: payload.domain,
    courseId: payload.courseId,
    quizId: payload.quizId,

    attemptId: "1",
    questions: externalRequests,
  };

  const externalResults = await Promise.all(
    externalRequests.map((question) =>
      fetchQuestionVariants(externalPayload, question, storedState.settings?.language),
    ),
  );

  const externalByQuestionId = new Map<string | null, ExternalVariantResult>();

  for (const result of externalResults) {
    externalByQuestionId.set(result.questionId, result);
  }

  const retryRequests: ExternalQuestionRequest[] = [];

  externalResults.forEach((result, index) => {
    if (result.ok || !result.questionId) {
      return;
    }

    const entry = previewEntries[index];
    const stubType = stubTypeByQuestionId.get(result.questionId);
    const databaseType = entry.questionType;

    if (!stubType || !databaseType || stubType === databaseType) {
      return;
    }

    retryRequests.push({
      questionId: result.questionId,
      questionType: databaseType,
      questionHash: result.questionHash,
    });
  });

  if (retryRequests.length > 0) {
    const retryResults = await Promise.all(
      retryRequests.map((question) =>
        fetchQuestionVariants(externalPayload, question, storedState.settings?.language),
      ),
    );

    for (const retryResult of retryResults) {
      if (retryResult.ok) {
        externalByQuestionId.set(retryResult.questionId, retryResult);
      }
    }
  }

  const discoveredTypes = new Map<string, string>();

  await Promise.all(
    externalRequests.map(async (question) => {
      if (!question.questionId) {
        return;
      }

      if (!payload.forceRefresh && stubTypeByQuestionId.has(question.questionId)) {
        return;
      }

      const currentResult = externalByQuestionId.get(question.questionId);

      if (currentResult && hasExternalAnswerRows(currentResult)) {
        return;
      }

      const hit = await probeExternalQuestionType(
        externalPayload,
        question,
        storedState.settings?.language,
      );

      if (!hit) {
        return;
      }

      externalByQuestionId.set(question.questionId, hit.result);
      discoveredTypes.set(question.questionId, hit.questionType);
    }),
  );

  if (discoveredTypes.size > 0) {
    await recordQuizQuestions(
      payload.domain,
      payload.courseId,
      payload.quizId,
      Array.from(discoveredTypes, ([questionId, questionType]) => ({
        questionId,
        questionType,
        questionHash: null,
      })),
    );
  }

  return {
    ok: true,
    questions: previewEntries.map((reduxshareResult) => {
      const externalResult =
        externalByQuestionId.get(reduxshareResult.questionId) ??
        ({
          questionId: reduxshareResult.questionId,
          questionType: reduxshareResult.questionType,
          questionHash: reduxshareResult.questionHash,
          ok: false,
          data: null,
        } satisfies ExternalVariantResult);

      return {
        questionId: reduxshareResult.questionId,
        questionType: reduxshareResult.questionType,
        questionHash: reduxshareResult.questionHash,
        questionText:
          reduxshareResult.questionText ||
          stubTextByQuestionId.get(reduxshareResult.questionId ?? "") ||
          null,
        answerOptions: reduxshareResult.answerOptions,
        reduxshare: reduxshareResult.ok ? getAnswerData(reduxshareResult) : createEmptyAnswerData(),
        external: externalResult.ok ? getAnswerData(externalResult) : createEmptyAnswerData(),
      };
    }),
  };
}

async function handleRecordQuizProgress(
  payload: RecordQuizProgressPayload,
): Promise<RecordQuizProgressResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const t = getTranslator(storedState.settings?.language);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.authRequired"),
    };
  }

  const { authSession: nextAuthSession, userProfile } = await recordUserQuizProgress(
    authSession,
    payload,
  );
  await saveStoredStatePatch({ authSession: nextAuthSession, userProfile });

  return {
    ok: true,
    userProfile,
  };
}

async function handleSaveReviewAnswers(
  payload: SaveReduxShareReviewPayload,
): Promise<SaveReviewAnswersResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);

  await recordQuizQuestions(
    payload.domain,
    payload.courseId,
    payload.quizId,
    payload.questions.map((question) => ({
      questionId: question.questionId,
      questionType: question.questionType,
      questionHash: question.questionHash,
      questionText: question.questionText ?? null,
    })),
  );

  if (!authSession) {
    const queueSize = await queuePendingReviewSave(payload);
    await saveReviewSaveDiagnostics("background-save-queued-auth-required", {
      courseId: payload.courseId,
      quizId: payload.quizId,
      attemptKey: payload.attemptKey,
      questionCount: payload.questions.length,
      queueSize,
    });
    return {
      ok: true,
      imported: false,
      savedCount: 0,
      queued: true,
    };
  }

  const flushResult = await flushPendingReviewSaves(authSession, pendingSaveFlushDeps);

  try {
    const result = await saveReduxShareReviewAnswers(flushResult.authSession, payload);
    await saveStoredStatePatch({ authSession: result.authSession });
    await saveReviewSaveDiagnostics("background-save-result", {
      courseId: payload.courseId,
      quizId: payload.quizId,
      attemptKey: payload.attemptKey,
      questionCount: payload.questions.length,
      imported: result.imported,
      savedCount: result.savedCount,
      flushedPendingCount: flushResult.flushedCount,
      remainingPendingCount: flushResult.remainingCount,
      questions: payload.questions.map((question) => ({
        questionId: question.questionId,
        questionType: question.questionType,
        questionHash: question.questionHash,
        answerCount: question.answers.length,
      })),
    });

    return {
      ok: true,
      imported: result.imported,
      savedCount: result.savedCount,
    };
  } catch (error) {
    const queueSize = await queuePendingReviewSave(payload);
    await saveReviewSaveDiagnostics("background-save-queued-retry", {
      courseId: payload.courseId,
      quizId: payload.quizId,
      attemptKey: payload.attemptKey,
      questionCount: payload.questions.length,
      queueSize,
      error: error instanceof Error ? error.message : String(error),
    });

    return {
      ok: true,
      imported: false,
      savedCount: 0,
      queued: true,
    };
  }
}

async function handleSaveUserAnswer(
  payload: SaveUserAnswerPayload,
): Promise<SaveReviewAnswersResponse> {
  const storedState = await loadStoredState();
  const authSession = getStoredAuthSession(storedState);
  const question = payload.question;
  const details = {
    courseId: payload.courseId,
    quizId: payload.quizId,
    attemptKey: payload.attemptKey,
    questionId: question?.questionId ?? null,
    answerCount: question?.answers?.length ?? 0,
  };

  if (!authSession) {
    const queueSize = await queuePendingSelectionSave(payload);
    await saveReviewSaveDiagnostics("background-selection-save-queued-auth-required", {
      ...details,
      queueSize,
    });
    return {
      ok: true,
      imported: false,
      savedCount: 0,
      queued: true,
    };
  }

  const flushResult = await flushPendingReviewSaves(authSession, pendingSaveFlushDeps);

  try {
    const result = await saveUserAnswerSelection(flushResult.authSession, payload);
    await saveStoredStatePatch({ authSession: result.authSession });
    await saveReviewSaveDiagnostics("background-selection-save-result", {
      ...details,
      savedCount: result.savedCount,
      flushedPendingCount: flushResult.flushedCount,
      remainingPendingCount: flushResult.remainingCount,
    });

    return {
      ok: true,
      imported: false,
      savedCount: result.savedCount,
    };
  } catch (error) {
    const queueSize = await queuePendingSelectionSave(payload);
    await saveReviewSaveDiagnostics("background-selection-save-queued-retry", {
      ...details,
      queueSize,
      error: error instanceof Error ? error.message : String(error),
    });

    return {
      ok: true,
      imported: false,
      savedCount: 0,
      queued: true,
    };
  }
}

async function handleTestAiConnection(payload: AiSettings): Promise<AiResponse> {
  const storedState = await loadStoredState();
  const t = getTranslator(storedState.settings?.language);
  const aiSettings = normalizeAiSettings({
    ...payload,
    connectionVerified: true,
    verifiedAt: new Date().toISOString(),
  });
  const authSession = getStoredAuthSession(storedState);

  if (aiSettings.accessMode === "official" && isOfficialAiAvailable()) {
    if (!authSession) {
      return {
        ok: false,
        error: t("errors.aiOfficialUnauthorized"),
      };
    }
  } else if (!aiSettings.apiKey) {
    return {
      ok: false,
      error: t("errors.aiApiKeyMissing"),
    };
  }

  try {
    const outcome = await testAiConnection(aiSettings, {
      authSession: authSession ?? null,
      officialModels: aiSettings.officialModels,
    });

    if (outcome.authSession && (await isSessionStillValid(authSession))) {
      await saveStoredStatePatch({ authSession: outcome.authSession });
    }

    return {
      ok: true,
      answer: outcome.text,
    };
  } catch (error) {
    return {
      ok: false,
      error: getRequestErrorMessage(
        error,
        storedState.settings?.language,
        "errors.aiConnectionFailed",
      ),
    };
  }
}

async function handleFetchAiModels(payload: AiSettings): Promise<AiModelsResponse> {
  const storedState = await loadStoredState();
  const aiSettings = normalizeAiSettings(payload);

  try {
    const models = await fetchAiModelOptions(aiSettings);

    return {
      ok: true,
      models,
    };
  } catch (error) {
    return {
      ok: false,
      error: getRequestErrorMessage(
        error,
        storedState.settings?.language,
        "errors.aiModelsFetchFailed",
      ),
    };
  }
}

async function handleGenerateAiAnswer(payload: GenerateAiAnswerPayload): Promise<AiResponse> {
  const storedState = await loadStoredState();
  const t = getTranslator(storedState.settings?.language);
  const aiSettings = normalizeAiSettings(storedState.settings?.ai);
  const authSession = getStoredAuthSession(storedState);

  if (payload.questionType && AI_DISABLED_QUESTION_TYPES.has(payload.questionType)) {
    return {
      ok: false,
      error: t("errors.aiQuestionTypeUnsupported"),
    };
  }

  if (aiSettings.accessMode === "official" && isOfficialAiAvailable() && !authSession) {
    return {
      ok: false,
      error: t("errors.aiOfficialUnauthorized"),
    };
  }

  if (!hasUsableAiSettings(aiSettings)) {
    return {
      ok: false,
      error: t("errors.aiSettingsMissing"),
    };
  }

  try {
    const resolvedLanguage = resolveLanguage(storedState.settings?.language);
    const payloadWithLanguage: GenerateAiAnswerPayload = {
      ...payload,
      language: payload.language ?? (resolvedLanguage === "en" ? "English" : "Russian"),
    };
    const aiAnswer = await generateAiAnswer(aiSettings, payloadWithLanguage, {
      authSession,
      officialModels: aiSettings.officialModels,
    });

    if (aiAnswer.authSession && (await isSessionStillValid(authSession))) {
      await saveStoredStatePatch({ authSession: aiAnswer.authSession });
    }

    return {
      ok: true,
      answer: aiAnswer.answer,
      confidence: aiAnswer.confidence,
      actions: aiAnswer.actions,
    };
  } catch (error) {
    return {
      ok: false,
      error: getRequestErrorMessage(
        error,
        storedState.settings?.language,
        "errors.aiRequestFailed",
      ),
    };
  }
}

async function handleFetchAiUsage(): Promise<AiUsageResponse> {
  const storedState = await loadStoredState();
  const t = getTranslator(storedState.settings?.language);
  const authSession = getStoredAuthSession(storedState);

  if (!authSession) {
    return {
      ok: false,
      error: t("errors.aiOfficialUnauthorized"),
    };
  }

  try {
    const { usage, authSession: nextAuthSession } = await fetchOfficialAiUsage(authSession);

    if (nextAuthSession && (await isSessionStillValid(authSession))) {
      await saveStoredStatePatch({ authSession: nextAuthSession });
    }

    return {
      ok: true,
      usage,
    };
  } catch (error) {
    return {
      ok: false,
      error: getRequestErrorMessage(
        error,
        storedState.settings?.language,
        "errors.aiRequestFailed",
      ),
    };
  }
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (isGetUpdateStateMessage(message)) {
    void handleGetUpdateState()
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.updateCheckFailed");
      });

    return true;
  }

  if (isCheckUpdateMessage(message)) {
    void handleCheckUpdate(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.updateCheckFailed");
      });

    return true;
  }

  if (isLoginMessage(message)) {
    void handleLogin(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.loginFailed");
      });

    return true;
  }

  if (isRegisterMessage(message)) {
    void handleRegister(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.registerFailed");
      });

    return true;
  }

  if (isTouchProfileMessage(message)) {
    void handleTouchProfile(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.profileSaveFailed");
      });

    return true;
  }

  if (isPingServerMessage(message)) {
    void handlePingServer(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  if (isTestAiConnectionMessage(message)) {
    void handleTestAiConnection(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.aiConnectionFailed");
      });

    return true;
  }

  if (isFetchAiModelsMessage(message)) {
    void handleFetchAiModels(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.aiModelsFetchFailed");
      });

    return true;
  }

  if (isGenerateAiAnswerMessage(message)) {
    void handleGenerateAiAnswer(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.aiRequestFailed");
      });

    return true;
  }

  if (isFetchAiUsageMessage(message)) {
    void handleFetchAiUsage()
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.aiRequestFailed");
      });

    return true;
  }

  if (isFetchQuizAnswersMessage(message)) {
    void handleFetchQuizAnswers(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  if (isFetchQuizPreviewMessage(message)) {
    void handleFetchQuizPreview(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  if (isPreloadQuizQuestionsMessage(message)) {
    void handlePreloadQuizQuestions(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  if (isRecordQuizProgressMessage(message)) {
    void handleRecordQuizProgress(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  if (isSaveReviewAnswersMessage(message)) {
    void handleSaveReviewAnswers(message.payload)
      .then(sendResponse)
      .catch((error) => {
        void saveReviewSaveDiagnostics("background-save-error", {
          error: error instanceof Error ? error.message : String(error),
          courseId: message.payload.courseId,
          quizId: message.payload.quizId,
          attemptKey: message.payload.attemptKey,
          questionCount: message.payload.questions.length,
        });
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  if (isSaveUserAnswerMessage(message)) {
    void handleSaveUserAnswer(message.payload)
      .then(sendResponse)
      .catch((error) => {
        void saveReviewSaveDiagnostics("background-selection-save-error", {
          error: error instanceof Error ? error.message : String(error),
          courseId: message.payload.courseId,
          quizId: message.payload.quizId,
          attemptKey: message.payload.attemptKey,
          questionId: message.payload.question?.questionId ?? null,
        });
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  if (isVoteAnswerMessage(message)) {
    void handleVoteAnswer(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.voteSaveFailed");
      });

    return true;
  }

  if (isFetchEssayExamplesMessage(message)) {
    void handleFetchEssayExamples(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.essayExamplesFetchFailed");
      });

    return true;
  }

  if (isSaveEssayExampleMessage(message)) {
    void handleSaveEssayExample(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.essaySaveFailed");
      });

    return true;
  }

  if (isVoteEssayExampleMessage(message)) {
    void handleVoteEssayExample(message.payload)
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.essayVoteFailed");
      });

    return true;
  }

  if (isFetchOwnProfileMessage(message)) {
    void handleFetchOwnProfile()
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.profileLoadFailed");
      });

    return true;
  }

  if (isFetchLeaderboardMessage(message)) {
    void handleFetchLeaderboard()
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.leaderboardLoadFailed");
      });

    return true;
  }

  if (isFetchAttemptHistoryMessage(message)) {
    void handleFetchAttemptHistory()
      .then(sendResponse)
      .catch((error) => {
        sendErrorResponse(error, sendResponse, "errors.attemptHistoryLoadFailed");
      });

    return true;
  }

  if (isPatchStoredStateMessage(message)) {
    void saveStoredStatePatch(message.patch)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => {
        sendErrorResponse(error, sendResponse);
      });

    return true;
  }

  return false;
});

if (chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes[APP_STORAGE_KEY]) {
      return;
    }

    const nextState = changes[APP_STORAGE_KEY].newValue as Partial<StoredState> | undefined;
    const authSession = nextState ? getStoredAuthSession(nextState) : null;

    if (!authSession) {
      return;
    }

    runPendingSaveFlush(
      flushPendingReviewSaves(authSession, pendingSaveFlushDeps),
      "storage-change",
    );
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  handleRuntimeInstalled(details);
  ensureUpdateAlarm();
  void checkForUpdates({ force: true, reason: "installed" });
});

chrome.runtime.onStartup.addListener(() => {
  ensureUpdateAlarm();
  void checkForUpdates({ force: true, reason: "startup" });
});

if (chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== UPDATE_ALARM_NAME) {
      return;
    }

    void checkForUpdates({ force: false, reason: "alarm" });

    void handleSharedAlarmForPendingSaves(pendingSaveFlushDeps).catch((error) => {
      void saveReviewSaveDiagnostics("background-pending-save-flush-error", {
        error: error instanceof Error ? error.message : String(error),
        trigger: "alarm",
      });
    });
  });
}

ensureUpdateAlarm();
void checkForUpdates({ force: false, reason: "startup" });

void initActivePocketBaseServerSync();

runPendingSaveFlush(flushPendingReviewSavesWithStoredState(pendingSaveFlushDeps), "sw-start");

export {};
