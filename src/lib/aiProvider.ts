import type { AiModelOption, AiProvider, AiSettings, AuthSession } from "../types";
import { isAbortError } from "./externalProvider";
import { ClientResponseError } from "pocketbase";
import { I18nError } from "../i18n";
import { getPocketBaseUrl, withPocketBaseSessionRetry } from "./pocketbase";
import { isFirebaseBackend, isOfficialAiAvailable } from "./envConfig";
import {
  AI_PLANS,
  DEFAULT_OFFICIAL_AI_USAGE,
  OFFICIAL_AI_CHAT_PATH,
  OFFICIAL_AI_MODEL,
  OFFICIAL_AI_USAGE_PATH,
  type AiPlan,
  type OfficialAiPlanModel,
  type OfficialAiUsageState,
} from "../shared/aiOfficial";
import calculatedPrompt from "../aiPrompts/calculated.json";
import calculatedMultiPrompt from "../aiPrompts/calculatedmulti.json";
import calculatedSimplePrompt from "../aiPrompts/calculatedsimple.json";
import algebraPrompt from "../aiPrompts/algebra.json";
import defaultPrompt from "../aiPrompts/default.json";
import ddwtosPrompt from "../aiPrompts/ddwtos.json";
import essayPrompt from "../aiPrompts/essay.json";
import explainPrompt from "../aiPrompts/explain.json";
import formulasPrompt from "../aiPrompts/formulas.json";
import gapselectPrompt from "../aiPrompts/gapselect.json";
import matchPrompt from "../aiPrompts/match.json";
import multichoicePrompt from "../aiPrompts/multichoice.json";
import multianswerPrompt from "../aiPrompts/multianswer.json";
import numericalPrompt from "../aiPrompts/numerical.json";
import orderingPrompt from "../aiPrompts/ordering.json";
import shortanswerPrompt from "../aiPrompts/shortanswer.json";
import stackPrompt from "../aiPrompts/stack.json";
import truefalsePrompt from "../aiPrompts/truefalse.json";
import type {
  AiAnswerAction,
  AiQuestionControl,
  AiQuestionImage,
  GenerateAiAnswerPayload,
} from "./ai";
import { parseAiMatchPairs } from "../shared/answerParsing";

const GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_MODELS_PAGE_SIZE = 100;
const GEMINI_MODELS_MAX_PAGES = 5;
const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const AI_MODEL_LIST_TIMEOUT_MS = 15_000;
const OFFICIAL_AI_TIMEOUT_MS = 90_000;

export interface AiAuthContext {
  authSession: AuthSession | null;
  officialModels?: string[];
}

export interface AiTextOutcome {
  text: string;
  authSession: AuthSession | null;
}

export interface AiAnswerOutcome extends StructuredAiAnswer {
  authSession: AuthSession | null;
}

type OpenAiCompatibleProviderConfig = {
  name: string;
  endpoint: string;
  extraHeaders?: Record<string, string>;
};

const OPENAI_COMPATIBLE_PROVIDERS: Partial<Record<AiProvider, OpenAiCompatibleProviderConfig>> = {
  openrouter: {
    name: "OpenRouter",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    extraHeaders: {
      "X-Title": "ReduxShare",
    },
  },
  openai: {
    name: "OpenAI",
    endpoint: "https://api.openai.com/v1/chat/completions",
  },
  groq: {
    name: "Groq",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
  },
  mistral: {
    name: "Mistral",
    endpoint: "https://api.mistral.ai/v1/chat/completions",
  },
  xai: {
    name: "xAI",
    endpoint: "https://api.x.ai/v1/chat/completions",
  },
  deepseek: {
    name: "DeepSeek",
    endpoint: "https://api.deepseek.com/chat/completions",
  },
};

type ModelListProviderConfig = {
  name: string;
  endpoint: string;
  auth: "bearer" | "google" | "anthropic" | "optional-bearer";
};

const MODEL_LIST_PROVIDERS: Partial<Record<AiProvider, ModelListProviderConfig>> = {
  google: {
    name: "Google",
    endpoint: GEMINI_API_BASE_URL,
    auth: "google",
  },
  openrouter: {
    name: "OpenRouter",
    endpoint: "https://openrouter.ai/api/v1/models",
    auth: "optional-bearer",
  },
  openai: {
    name: "OpenAI",
    endpoint: "https://api.openai.com/v1/models",
    auth: "bearer",
  },
  anthropic: {
    name: "Anthropic",
    endpoint: "https://api.anthropic.com/v1/models",
    auth: "anthropic",
  },
  groq: {
    name: "Groq",
    endpoint: "https://api.groq.com/openai/v1/models",
    auth: "bearer",
  },
  mistral: {
    name: "Mistral",
    endpoint: "https://api.mistral.ai/v1/models",
    auth: "bearer",
  },
  xai: {
    name: "xAI",
    endpoint: "https://api.x.ai/v1/models",
    auth: "bearer",
  },
  deepseek: {
    name: "DeepSeek",
    endpoint: "https://api.deepseek.com/models",
    auth: "bearer",
  },
};

interface PromptConfig {
  title: string;
  instructions: string[];
}

const PROMPTS_BY_QUESTION_TYPE: Record<string, PromptConfig> = {
  multichoice: multichoicePrompt,
  truefalse: truefalsePrompt,
  calculatedmulti: calculatedMultiPrompt,
  shortanswer: shortanswerPrompt,
  numerical: numericalPrompt,
  calculated: calculatedPrompt,
  calculatedsimple: calculatedSimplePrompt,
  stack: stackPrompt,
  formulas: formulasPrompt,
  algebra: algebraPrompt,
  varnumeric: numericalPrompt,
  varnumericset: numericalPrompt,
  gapselect: gapselectPrompt,
  match: matchPrompt,
  multianswer: multianswerPrompt,
  ddwtos: ddwtosPrompt,
  ordering: orderingPrompt,
  essay: essayPrompt,
};

function getGeminiGenerateContentUrl(model: string) {
  return `${GEMINI_API_BASE_URL}/${encodeURIComponent(model)}:generateContent`;
}

function getRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

async function readGeminiResponseBody(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function getGeminiErrorMessage(body: unknown) {
  return getAiErrorMessage(body);
}

function getAiErrorMessage(body: unknown) {
  const bodyRecord = getRecord(body);
  const errorRecord = getRecord(bodyRecord?.error);
  const message = errorRecord?.message ?? bodyRecord?.message;

  if (typeof message === "string" && message.trim()) {
    return message;
  }

  if (typeof bodyRecord?.error === "string" && bodyRecord.error.trim()) {
    return bodyRecord.error;
  }

  return null;
}

function isOfficialAiQuotaResponse(body: unknown) {
  const message = getAiErrorMessage(body) ?? "";
  return /^Official AI .*\b(?:rate limit|quota)\b/i.test(message);
}

function isOfficialAiModelSelectionResponse(body: unknown) {
  const message = getAiErrorMessage(body) ?? "";
  return /^Official AI model selection\b/i.test(message);
}

function isPocketBaseErrorBody(body: unknown) {
  const record = getRecord(body);
  return record !== null && typeof record.status === "number" && typeof record.message === "string";
}

function extractGeminiText(body: unknown) {
  const bodyRecord = getRecord(body);
  const candidates = Array.isArray(bodyRecord?.candidates) ? bodyRecord.candidates : [];
  const firstCandidate = getRecord(candidates[0]);
  const content = getRecord(firstCandidate?.content);
  const parts = Array.isArray(content?.parts) ? content.parts : [];

  return parts
    .map((part) => {
      const partRecord = getRecord(part);
      return typeof partRecord?.text === "string" ? partRecord.text : "";
    })
    .join("")
    .trim();
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .map((part) => {
      const partRecord = getRecord(part);
      const text = partRecord?.text ?? partRecord?.content;

      return typeof text === "string" ? text : "";
    })
    .join("")
    .trim();
}

function extractOpenAiCompatibleText(body: unknown) {
  const bodyRecord = getRecord(body);
  const choices = Array.isArray(bodyRecord?.choices) ? bodyRecord.choices : [];
  const firstChoice = getRecord(choices[0]);
  const message = getRecord(firstChoice?.message);

  return extractTextContent(message?.content).trim();
}

function extractAnthropicText(body: unknown) {
  const bodyRecord = getRecord(body);
  return extractTextContent(bodyRecord?.content).trim();
}

function getModelRecordId(modelRecord: Record<string, unknown>) {
  const id = modelRecord.id ?? modelRecord.name;
  return typeof id === "string" ? id.trim() : "";
}

function getModelRecordLabel(modelRecord: Record<string, unknown>, fallbackId: string) {
  const label =
    modelRecord.display_name ?? modelRecord.displayName ?? modelRecord.name ?? modelRecord.id;
  return typeof label === "string" && label.trim()
    ? label.trim().replace(/^models\//, "")
    : fallbackId;
}

function shouldKeepListedModel(
  provider: AiProvider,
  modelRecord: Record<string, unknown>,
  modelId: string,
) {
  if (!modelId) {
    return false;
  }

  if (provider === "google") {
    const supportedMethods = modelRecord.supportedGenerationMethods;
    return Array.isArray(supportedMethods)
      ? supportedMethods.some((method) => method === "generateContent")
      : true;
  }

  const architecture = getRecord(modelRecord.architecture);
  const outputModalities =
    architecture && Array.isArray(architecture.output_modalities)
      ? architecture.output_modalities
      : null;

  if (outputModalities && !outputModalities.includes("text")) {
    return false;
  }

  return !/\b(?:embedding|moderation|transcrib|tts|whisper|image|audio|realtime)\b/i.test(modelId);
}

function normalizeListedModels(provider: AiProvider, body: unknown): AiModelOption[] {
  const bodyRecord = getRecord(body);
  let rawModels: unknown[] = [];

  if (Array.isArray(body)) {
    rawModels = body;
  } else if (Array.isArray(bodyRecord?.models)) {
    rawModels = bodyRecord.models;
  } else if (Array.isArray(bodyRecord?.data)) {
    rawModels = bodyRecord.data;
  }

  const seenModelIds = new Set<string>();
  const models: AiModelOption[] = [];

  for (const rawModel of rawModels) {
    const modelRecord = getRecord(rawModel);

    if (!modelRecord) {
      continue;
    }

    const rawId = getModelRecordId(modelRecord);
    const modelId = provider === "google" ? rawId.replace(/^models\//, "") : rawId;

    if (!shouldKeepListedModel(provider, modelRecord, modelId) || seenModelIds.has(modelId)) {
      continue;
    }

    seenModelIds.add(modelId);
    models.push({
      value: modelId,
      label: getModelRecordLabel(modelRecord, modelId),
    });
  }

  return models;
}

function getModelListHeaders(config: ModelListProviderConfig, apiKey: string) {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  const trimmedApiKey = apiKey.trim();

  if (config.auth === "google" && trimmedApiKey) {
    headers["x-goog-api-key"] = trimmedApiKey;
  }

  if ((config.auth === "bearer" || config.auth === "optional-bearer") && trimmedApiKey) {
    headers.Authorization = `Bearer ${trimmedApiKey}`;
  }

  if (config.auth === "anthropic") {
    headers["anthropic-version"] = ANTHROPIC_VERSION;

    headers["anthropic-dangerous-direct-browser-access"] = "true";
    if (trimmedApiKey) {
      headers["x-api-key"] = trimmedApiKey;
    }
  }

  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchGoogleModelRecords(apiKey: string, timeoutMs: number): Promise<unknown[]> {
  const models: unknown[] = [];
  let pageToken: string | null = null;

  for (let page = 0; page < GEMINI_MODELS_MAX_PAGES; page += 1) {
    const url = pageToken
      ? `${GEMINI_API_BASE_URL}?pageSize=${GEMINI_MODELS_PAGE_SIZE}&pageToken=${encodeURIComponent(pageToken)}`
      : `${GEMINI_API_BASE_URL}?pageSize=${GEMINI_MODELS_PAGE_SIZE}`;
    let response: Response;

    try {
      response = await fetchWithTimeout(
        url,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            "x-goog-api-key": apiKey,
          },
        },
        timeoutMs,
      );
    } catch (error) {
      throw toModelListError("Google", error);
    }

    const body = await readGeminiResponseBody(response);

    if (!response.ok) {
      throw new Error(
        getAiErrorMessage(body) ??
          `Google model list request failed with status ${response.status}.`,
      );
    }

    const bodyRecord = getRecord(body);

    if (bodyRecord && Array.isArray(bodyRecord.models)) {
      models.push(...bodyRecord.models);
    }

    const nextPageToken =
      bodyRecord && typeof bodyRecord.nextPageToken === "string" ? bodyRecord.nextPageToken : "";

    if (!nextPageToken) {
      break;
    }

    pageToken = nextPageToken;
  }

  return models;
}

function toModelListError(providerName: string, error: unknown) {
  if (isAbortError(error)) {
    return new Error(`${providerName} model list request timed out.`);
  }

  return error;
}

export async function fetchAiModelOptions(
  settings: AiSettings,
  timeoutMs: number = AI_MODEL_LIST_TIMEOUT_MS,
): Promise<AiModelOption[]> {
  if (settings.provider === "custom") {
    throw new Error("Custom AI does not expose a known model list endpoint.");
  }

  const providerConfig = MODEL_LIST_PROVIDERS[settings.provider];

  if (!providerConfig) {
    throw new Error("AI provider is not supported.");
  }

  if (providerConfig.auth !== "optional-bearer" && !settings.apiKey.trim()) {
    throw new Error(`${providerConfig.name} API key is missing.`);
  }

  if (settings.provider === "google") {
    const models = normalizeListedModels(
      settings.provider,
      await fetchGoogleModelRecords(settings.apiKey.trim(), timeoutMs),
    );

    if (models.length === 0) {
      throw new Error(`${providerConfig.name} did not return usable chat models.`);
    }

    return models;
  }

  let response: Response;

  try {
    response = await fetchWithTimeout(
      providerConfig.endpoint,
      {
        method: "GET",
        headers: getModelListHeaders(providerConfig, settings.apiKey),
      },
      timeoutMs,
    );
  } catch (error) {
    throw toModelListError(providerConfig.name, error);
  }

  const body = await readGeminiResponseBody(response);

  if (!response.ok) {
    throw new Error(
      getAiErrorMessage(body) ??
        `${providerConfig.name} model list request failed with status ${response.status}.`,
    );
  }

  const models = normalizeListedModels(settings.provider, body);

  if (models.length === 0) {
    throw new Error(`${providerConfig.name} did not return usable chat models.`);
  }

  return models;
}

export function hasUsableAiSettings(settings: Partial<AiSettings> | undefined) {
  if (!settings) return false;

  if (settings.accessMode === "official" && isOfficialAiAvailable()) {
    return true;
  }

  if (!settings.apiKey?.trim()) return false;

  if (settings.provider === "custom") {
    return Boolean(
      settings.connectionVerified &&
      typeof settings.customEndpoint === "string" &&
      settings.customEndpoint.trim() &&
      typeof settings.customModelName === "string" &&
      settings.customModelName.trim(),
    );
  }

  if (settings.provider) {
    return Boolean(
      settings.connectionVerified && typeof settings.model === "string" && settings.model.trim(),
    );
  }

  return false;
}

function getPromptConfig(questionType: string | null | undefined): PromptConfig {
  return questionType ? (PROMPTS_BY_QUESTION_TYPE[questionType] ?? defaultPrompt) : defaultPrompt;
}

function buildControlOptionsSummary(payload: GenerateAiAnswerPayload) {
  return (payload.controls ?? [])
    .filter((control) => Array.isArray(control.options) && control.options.length > 0)
    .map((control) => ({
      kind: control.kind,
      label: control.label,
      slotIndex: control.slotIndex ?? null,
      options: (control.options ?? [])
        .map((option) => option.label)
        .filter((label) => label.trim() !== ""),
    }));
}

function buildImageSummary(payload: GenerateAiAnswerPayload) {
  return (payload.images ?? []).map((image) => ({
    label: image.label,
    url: image.url,
    width: image.width ?? null,
    height: image.height ?? null,
    naturalWidth: image.naturalWidth ?? null,
    naturalHeight: image.naturalHeight ?? null,
  }));
}

function buildPromptPayloadSummary(payload: GenerateAiAnswerPayload) {
  const controlOptionsSummary = buildControlOptionsSummary(payload);
  const imageSummary = buildImageSummary(payload);
  const questionData = {
    questionId: payload.questionId,
    questionType: payload.questionType ?? "unknown",
    questionText: payload.questionText,
    visibleAnswerLabels: payload.answerLabels,
    availableOptionsByControl: controlOptionsSummary,
    images: imageSummary,
    controls: payload.controls ?? [],
    pageUrl: payload.pageUrl,
  };

  return { questionData, controlOptionsSummary, imageSummary };
}

export function buildQuizAnswerPrompt(payload: GenerateAiAnswerPayload) {
  const promptConfig = getPromptConfig(payload.questionType);
  const { questionData, controlOptionsSummary, imageSummary } = buildPromptPayloadSummary(payload);
  const language = payload.language?.trim();

  return [
    "You help solve Moodle quiz questions. You must return ONLY valid JSON.",
    "Think carefully before answering, but do not include reasoning or markdown in the final response.",
    "Be honest about confidence: 95-100 only when you are almost certain; 60-85 for plausible but not fully verified; below 60 for uncertain guesses.",
    "Use exact visible labels from the provided controls whenever the extension needs to click/select/fill an option.",
    "",
    language
      ? `Respond in the following language, regardless of the language of the question or the answer: ${language}.`
      : null,
    `Question prompt profile: ${promptConfig.title}`,
    ...promptConfig.instructions.map((instruction) => `- ${instruction}`),
    "",
    "Return JSON with this schema:",
    JSON.stringify(
      {
        answer: "human-readable final answer",
        confidence: 0,
        actions: [
          {
            label: "exact label/text to apply",
            slotIndex: null,
            position: null,
            coordinate: null,
          },
        ],
      },
      null,
      2,
    ),
    "",
    "Rules for actions:",
    "- For a single choice/text answer, return one action with label.",
    "- For slot-based questions, return one action per slotIndex.",
    "- For ordering, return one action per item with label and one-based position.",
    "- For marker questions, return coordinate as x,y and include the marker slotIndex.",
    "- For marker questions with an attached image: Coordinates must be CSS pixels from the top-left corner of the displayed background image/drop area.",
    "- If marker natural image dimensions differ from displayed dimensions, scale coordinates to the displayed width/height before returning them.",
    "- If no slotIndex applies, use null or omit it.",
    controlOptionsSummary.length > 0 ? "" : null,
    controlOptionsSummary.length > 0
      ? "Allowed options by control. These are all valid choices, not only the currently selected value:"
      : null,
    controlOptionsSummary.length > 0 ? JSON.stringify(controlOptionsSummary, null, 2) : null,
    imageSummary.length > 0 ? "" : null,
    imageSummary.length > 0
      ? "Attached question images. Use these images when solving visual marker/drop questions:"
      : null,
    imageSummary.length > 0 ? JSON.stringify(imageSummary, null, 2) : null,
    "",
    "Moodle question data:",
    JSON.stringify(questionData, null, 2),
  ]
    .filter((part): part is string => part !== null)
    .join("\n");
}

export function buildQuizExplanationPrompt(payload: GenerateAiAnswerPayload) {
  const { questionData } = buildPromptPayloadSummary(payload);
  const answerToExplain = payload.answerToExplain?.trim();
  const language = payload.language?.trim();

  return [
    "You help explain answers to Moodle quiz questions. Respond with plain text only.",
    "",
    `Question prompt profile: ${explainPrompt.title}`,
    ...explainPrompt.instructions.map((instruction) => `- ${instruction}`),
    language
      ? `Respond in the following language, regardless of the language of the question or the answer: ${language}.`
      : null,
    "",
    answerToExplain
      ? `The final answer to explain:\n${answerToExplain}`
      : "No final answer was provided: determine the most likely correct answer yourself and explain it.",
    "",
    "Moodle question data:",
    JSON.stringify(questionData, null, 2),
  ]
    .filter((part): part is string => part !== null)
    .join("\n");
}

interface GoogleAiImagePart {
  inlineData: {
    mimeType: string;
    data: string;
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(buffer).toString("base64");
  }

  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary);
}

async function fetchAiImagePart(image: AiQuestionImage): Promise<GoogleAiImagePart | null> {
  if (!image.url.trim()) {
    return null;
  }

  if (image.dataUrl?.startsWith("data:image/")) {
    const header = "data:";
    const separatorIndex = image.dataUrl.indexOf(",", header.length);

    if (separatorIndex > 0) {
      const mimeType =
        image.dataUrl.slice(header.length, separatorIndex).split(";", 1)[0] || "image/png";
      const base64Payload = image.dataUrl.slice(separatorIndex + 1);

      return {
        inlineData: {
          mimeType,
          data: base64Payload,
        },
      };
    }
  }

  try {
    const response = await fetch(image.url, {
      credentials: "include",
    });

    if (!response.ok) {
      return null;
    }

    const blob = await response.blob();
    const mimeType = blob.type || "image/png";

    if (!mimeType.startsWith("image/")) {
      return null;
    }

    return {
      inlineData: {
        mimeType,
        data: arrayBufferToBase64(await blob.arrayBuffer()),
      },
    };
  } catch {
    return null;
  }
}

async function buildGoogleAiImageParts(payload: GenerateAiAnswerPayload) {
  const images = payload.images ?? [];
  const parts: GoogleAiImagePart[] = [];

  for (const image of images) {
    const part = await fetchAiImagePart(image);

    if (part) {
      parts.push(part);
    }
  }

  return parts;
}

export async function generateGoogleAiText(
  settings: AiSettings,
  prompt: string,
  options: {
    responseMimeType?: "text/plain" | "application/json";
    maxOutputTokens?: number;
    temperature?: number;
    imageParts?: GoogleAiImagePart[];
  } = {},
) {
  if (!settings.apiKey.trim()) {
    throw new Error("Google AI API key is missing.");
  }

  const response = await fetch(getGeminiGenerateContentUrl(settings.model), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": settings.apiKey.trim(),
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: prompt }, ...(options.imageParts ?? [])],
        },
      ],
      generationConfig: {
        temperature: options.temperature ?? 0.2,
        topP: 0.9,
        maxOutputTokens: options.maxOutputTokens ?? 1024,
        responseMimeType: options.responseMimeType ?? "text/plain",
      },
    }),
  });

  const body = await readGeminiResponseBody(response);

  if (!response.ok) {
    throw new Error(
      getGeminiErrorMessage(body) ?? `Google AI request failed with status ${response.status}.`,
    );
  }

  const text = extractGeminiText(body);

  if (!text) {
    throw new Error("Google AI returned an empty response.");
  }

  return text;
}

export async function generateCustomAiText(
  settings: AiSettings,
  prompt: string,
  options: {
    responseMimeType?: "text/plain" | "application/json";
    maxOutputTokens?: number;
    temperature?: number;
    imageParts?: GoogleAiImagePart[];
  } = {},
) {
  if (!settings.customEndpoint?.trim()) {
    throw new Error("Custom endpoint is missing.");
  }

  const modelName = settings.customModelName?.trim() || settings.model;

  return generateOpenAiCompatibleChatCompletion({
    providerName: "Custom AI",
    endpoint: settings.customEndpoint.trim(),
    apiKey: settings.apiKey,
    model: modelName,
    prompt,
    options,
  });
}

function buildOpenAiCompatibleMessageContent(prompt: string, imageParts: GoogleAiImagePart[] = []) {
  const imageContent = imageParts.map((part) => ({
    type: "image_url",
    image_url: {
      url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
    },
  }));

  return imageContent.length > 0
    ? [
        {
          type: "text",
          text: prompt,
        },
        ...imageContent,
      ]
    : prompt;
}

async function generateOpenAiCompatibleChatCompletion({
  providerName,
  endpoint,
  apiKey,
  model,
  prompt,
  options,
  extraHeaders,
}: {
  providerName: string;
  endpoint: string;
  apiKey: string;
  model: string;
  prompt: string;
  options: {
    responseMimeType?: "text/plain" | "application/json";
    maxOutputTokens?: number;
    temperature?: number;
    imageParts?: GoogleAiImagePart[];
  };
  extraHeaders?: Record<string, string>;
}) {
  if (!apiKey.trim()) {
    throw new Error(`${providerName} API key is missing.`);
  }

  if (!model.trim()) {
    throw new Error(`${providerName} model is missing.`);
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey.trim()}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model: model.trim(),
      messages: [
        {
          role: "user",
          content: buildOpenAiCompatibleMessageContent(prompt, options.imageParts ?? []),
        },
      ],
      max_tokens: options.maxOutputTokens ?? 1024,
      temperature: options.temperature ?? 0.2,
    }),
  });

  const body = await readGeminiResponseBody(response);

  if (!response.ok) {
    const errorMessage =
      getAiErrorMessage(body) ?? `${providerName} request failed with status ${response.status}.`;
    throw new Error(errorMessage);
  }

  const text = extractOpenAiCompatibleText(body);

  if (!text) {
    throw new Error(`${providerName} returned an empty response.`);
  }

  return text;
}

export async function generateOpenAiCompatibleAiText(
  settings: AiSettings,
  prompt: string,
  options: {
    responseMimeType?: "text/plain" | "application/json";
    maxOutputTokens?: number;
    temperature?: number;
    imageParts?: GoogleAiImagePart[];
  } = {},
) {
  const providerConfig = OPENAI_COMPATIBLE_PROVIDERS[settings.provider];

  if (!providerConfig) {
    throw new Error("AI provider is not supported.");
  }

  return generateOpenAiCompatibleChatCompletion({
    providerName: providerConfig.name,
    endpoint: providerConfig.endpoint,
    apiKey: settings.apiKey,
    model: settings.model,
    prompt,
    options,
    extraHeaders: providerConfig.extraHeaders,
  });
}

export async function generateAnthropicAiText(
  settings: AiSettings,
  prompt: string,
  options: {
    responseMimeType?: "text/plain" | "application/json";
    maxOutputTokens?: number;
    temperature?: number;
    imageParts?: GoogleAiImagePart[];
  } = {},
) {
  if (!settings.apiKey.trim()) {
    throw new Error("Anthropic API key is missing.");
  }

  if (!settings.model.trim()) {
    throw new Error("Anthropic model is missing.");
  }

  const imageContent = (options.imageParts ?? []).map((part) => ({
    type: "image",
    source: {
      type: "base64",
      media_type: part.inlineData.mimeType,
      data: part.inlineData.data,
    },
  }));
  const response = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": settings.apiKey.trim(),
      "anthropic-version": ANTHROPIC_VERSION,
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: options.maxOutputTokens ?? 1024,
      temperature: options.temperature ?? 0.2,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: prompt,
            },
            ...imageContent,
          ],
        },
      ],
    }),
  });

  const body = await readGeminiResponseBody(response);

  if (!response.ok) {
    throw new Error(
      getAiErrorMessage(body) ?? `Anthropic request failed with status ${response.status}.`,
    );
  }

  const text = extractAnthropicText(body);

  if (!text) {
    throw new Error("Anthropic returned an empty response.");
  }

  return text;
}

function extractJsonObjectText(text: string) {
  const trimmedText = text.trim();

  if (trimmedText.startsWith("```")) {
    const fencedMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmedText);
    if (fencedMatch) {
      return fencedMatch[1].trim();
    }
  }

  const firstBrace = trimmedText.indexOf("{");
  const lastBrace = trimmedText.lastIndexOf("}");

  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmedText.slice(firstBrace, lastBrace + 1);
  }

  return trimmedText;
}

function unescapeLooseJsonString(value: string) {
  return value
    .replace(/\\"/g, '"')
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\\/g, "\\")
    .trim();
}

function extractLooseJsonStringField(text: string, fieldName: string) {
  const escapedFieldName = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `"${escapedFieldName}"\\s*:\\s*"([\\s\\S]*?)"\\s*(?:,\\s*"|\\s*})`,
    "i",
  );
  const match = pattern.exec(text);
  return match ? unescapeLooseJsonString(match[1]) : "";
}

function extractLooseJsonNumberField(text: string, fieldName: string) {
  const pattern = new RegExp(`"${fieldName}"\\s*:\\s*([0-9]+(?:\\.[0-9]+)?)`, "i");
  const match = pattern.exec(text);
  return match ? Number.parseFloat(match[1]) : 0;
}

function normalizeConfidence(value: unknown) {
  const numericValue =
    typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : 0;

  if (!Number.isFinite(numericValue)) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(numericValue)));
}

function normalizeAiMatchKey(value: string) {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function aiLabelsLooselyMatch(left: string, right: string) {
  const leftKey = normalizeAiMatchKey(left);
  const rightKey = normalizeAiMatchKey(right);
  return Boolean(leftKey && rightKey && leftKey === rightKey);
}

function findVisibleOptionLabel(control: AiQuestionControl, label: string) {
  const options = control.options ?? [];
  return options.find((option) => aiLabelsLooselyMatch(option.label, label))?.label ?? null;
}

function findMappedMatchAnswerLabel(control: AiQuestionControl, texts: string[]) {
  for (const text of texts) {
    for (const pair of parseAiMatchPairs(text)) {
      if (aiLabelsLooselyMatch(pair.prompt, control.label)) {
        const optionLabel = findVisibleOptionLabel(control, pair.answer);
        if (optionLabel) {
          return optionLabel;
        }
      }
    }
  }

  return null;
}

export function normalizeStructuredAiAnswerForPayload(
  answer: StructuredAiAnswer,
  payload: GenerateAiAnswerPayload,
): StructuredAiAnswer {
  if (payload.questionType !== "match") {
    return answer;
  }

  const selectControls = (payload.controls ?? []).filter((control) => control.kind === "select");
  if (selectControls.length === 0) {
    return answer;
  }

  const candidateTexts = [
    answer.answer,
    extractLooseJsonStringField(answer.rawText, "answer"),
    ...answer.actions.map((action) => action.label),
  ].filter((text) => text.trim() !== "");
  const normalizedActions: AiAnswerAction[] = [];

  for (const [controlIndex, control] of selectControls.entries()) {
    const slotIndex =
      typeof control.slotIndex === "number" && Number.isFinite(control.slotIndex)
        ? control.slotIndex
        : (control.index ?? controlIndex + 1);
    const slottedAction = answer.actions.find((action) => action.slotIndex === slotIndex);
    const orderedAction = answer.actions[controlIndex] ?? null;
    const directLabel =
      (slottedAction ? findVisibleOptionLabel(control, slottedAction.label) : null) ??
      (orderedAction ? findVisibleOptionLabel(control, orderedAction.label) : null);
    const mappedLabel =
      directLabel ??
      (slottedAction ? findMappedMatchAnswerLabel(control, [slottedAction.label]) : null) ??
      (orderedAction ? findMappedMatchAnswerLabel(control, [orderedAction.label]) : null) ??
      findMappedMatchAnswerLabel(control, candidateTexts);

    if (!mappedLabel) {
      continue;
    }

    normalizedActions.push({
      label: mappedLabel,
      slotIndex,
    });
  }

  if (normalizedActions.length === 0) {
    return answer;
  }

  const normalizedAnswer = selectControls
    .map((control, index) => {
      const action = normalizedActions[index];
      return action ? `${control.label}: ${action.label}` : "";
    })
    .filter(Boolean)
    .join(", ");

  return {
    ...answer,
    answer: normalizedAnswer || answer.answer,
    actions: normalizedActions,
  };
}

function normalizeAiAction(value: unknown): AiAnswerAction | null {
  const record = getRecord(value);

  if (!record) {
    return typeof value === "string" && value.trim()
      ? {
          label: value.trim(),
        }
      : null;
  }

  const rawLabel = record.label ?? record.answer ?? record.text ?? record.value;
  const rawCoordinate = record.coordinate ?? record.coordinates;
  const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
  const coordinate = typeof rawCoordinate === "string" ? rawCoordinate.trim() : null;
  const slotIndex =
    typeof record.slotIndex === "number" && Number.isFinite(record.slotIndex)
      ? record.slotIndex
      : typeof record.slotIndex === "string" && record.slotIndex.trim()
        ? Number.parseInt(record.slotIndex, 10)
        : null;
  const position =
    typeof record.position === "number" && Number.isFinite(record.position)
      ? record.position
      : typeof record.position === "string" && record.position.trim()
        ? Number.parseInt(record.position, 10)
        : null;

  if (!label && !coordinate) {
    return null;
  }

  return {
    label: label || coordinate || "",
    slotIndex: Number.isFinite(slotIndex) ? slotIndex : null,
    position: Number.isFinite(position) ? position : null,
    coordinate,
  };
}

export interface StructuredAiAnswer {
  answer: string;
  confidence: number;
  actions: AiAnswerAction[];
  rawText: string;
}

export function parseStructuredAiAnswer(text: string): StructuredAiAnswer {
  let parsedValue: unknown;

  try {
    parsedValue = JSON.parse(extractJsonObjectText(text));
  } catch {
    parsedValue = null;
  }

  const record = getRecord(parsedValue);

  if (!record) {
    const looseAnswer = extractLooseJsonStringField(text, "answer");
    if (looseAnswer) {
      return {
        answer: looseAnswer,
        confidence: normalizeConfidence(extractLooseJsonNumberField(text, "confidence")),
        actions: [{ label: looseAnswer }],
        rawText: text,
      };
    }

    return {
      answer: text.trim(),
      confidence: 0,
      actions: text.trim() ? [{ label: text.trim() }] : [],
      rawText: text,
    };
  }

  const answer =
    typeof record.answer === "string"
      ? record.answer.trim()
      : typeof record.label === "string"
        ? record.label.trim()
        : "";
  const rawActions = Array.isArray(record.actions)
    ? record.actions
    : Array.isArray(record.answers)
      ? record.answers
      : [];
  const actions = rawActions
    .map(normalizeAiAction)
    .filter((action): action is AiAnswerAction => action !== null);

  if (actions.length === 0 && answer) {
    actions.push({ label: answer });
  }

  return {
    answer:
      answer ||
      actions
        .map((action) => action.label)
        .filter(Boolean)
        .join(" | ") ||
      text.trim(),
    confidence: normalizeConfidence(record.confidence),
    actions,
    rawText: text,
  };
}

interface AiCompletionOptions {
  prompt: string;
  responseMimeType: "text/plain" | "application/json";
  maxOutputTokens: number;
  temperature: number;
  imageParts: GoogleAiImagePart[];
}

async function generateOfficialAiText(
  prompt: string,
  options: {
    responseMimeType?: "text/plain" | "application/json";
    maxOutputTokens?: number;
    temperature?: number;
    imageParts?: GoogleAiImagePart[];
  },
  context: AiAuthContext | undefined,
): Promise<AiTextOutcome> {
  const authSession = context?.authSession ?? null;

  if (isFirebaseBackend()) {
    throw new I18nError("errors.aiOfficialUnavailable");
  }

  if (!authSession?.accessToken) {
    throw new I18nError("errors.aiOfficialUnauthorized");
  }

  const endpoint = getPocketBaseUrl() + OFFICIAL_AI_CHAT_PATH;
  const selectedModels = Array.isArray(context?.officialModels)
    ? context.officialModels
    : undefined;

  const { authSession: nextAuthSession, result: text } = await withPocketBaseSessionRetry(
    authSession,
    async (_pb, session) => {
      const response = await fetchWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.accessToken}`,
          },
          body: JSON.stringify({
            model: OFFICIAL_AI_MODEL,
            ...(selectedModels ? { models: selectedModels } : {}),
            messages: [
              {
                role: "user",
                content: buildOpenAiCompatibleMessageContent(prompt, options.imageParts ?? []),
              },
            ],
            max_tokens: options.maxOutputTokens ?? 1024,
            temperature: options.temperature ?? 0.2,
          }),
        },
        OFFICIAL_AI_TIMEOUT_MS,
      );

      const body = await readGeminiResponseBody(response);

      if (!response.ok) {
        if (response.status === 400 && isOfficialAiModelSelectionResponse(body)) {
          throw new I18nError("errors.aiOfficialNoModelsSelected");
        }

        if (response.status === 429 && isOfficialAiQuotaResponse(body)) {
          throw new I18nError("errors.aiQuotaExceeded");
        }

        if (response.status === 401 || response.status === 403) {
          if (!isPocketBaseErrorBody(body)) {
            throw new Error(
              getAiErrorMessage(body) ??
                `Official AI request failed with status ${response.status}.`,
            );
          }

          throw new ClientResponseError({ status: response.status, url: endpoint, data: body });
        }

        throw new Error(
          getAiErrorMessage(body) ?? `Official AI request failed with status ${response.status}.`,
        );
      }

      const text = extractOpenAiCompatibleText(body);

      if (!text) {
        throw new Error("Official AI returned an empty response.");
      }

      return text;
    },
  );

  return { text, authSession: nextAuthSession };
}

function normalizeOfficialAiPlanModels(value: unknown): OfficialAiPlanModel[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<string>();
  const models: OfficialAiPlanModel[] = [];

  for (const entry of value) {
    const record = getRecord(entry);

    if (!record) {
      continue;
    }

    const model = typeof record.model === "string" ? record.model.trim() : "";

    if (!model || seen.has(model)) {
      continue;
    }

    seen.add(model);
    models.push({
      model,
      label: typeof record.label === "string" && record.label.trim() ? record.label.trim() : model,
    });
  }

  return models;
}

function normalizeOfficialAiUsage(body: unknown): OfficialAiUsageState {
  const source = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const readNumber = (key: string, fallback: number) => {
    const value = source[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const plan: AiPlan = AI_PLANS.includes(source.plan as AiPlan) ? (source.plan as AiPlan) : "free";

  return {
    plan,
    models: normalizeOfficialAiPlanModels(source.models),
    minuteUsed: readNumber("minuteUsed", DEFAULT_OFFICIAL_AI_USAGE.minuteUsed),
    minuteLimit: readNumber("minuteLimit", DEFAULT_OFFICIAL_AI_USAGE.minuteLimit),
    dayUsed: readNumber("dayUsed", DEFAULT_OFFICIAL_AI_USAGE.dayUsed),
    dayLimit: readNumber("dayLimit", DEFAULT_OFFICIAL_AI_USAGE.dayLimit),
  };
}

export async function fetchOfficialAiUsage(
  authSession: AuthSession,
): Promise<{ usage: OfficialAiUsageState; authSession: AuthSession }> {
  if (isFirebaseBackend()) {
    throw new I18nError("errors.aiOfficialUnavailable");
  }

  const endpoint = getPocketBaseUrl() + OFFICIAL_AI_USAGE_PATH;

  const { authSession: nextAuthSession, result: usage } = await withPocketBaseSessionRetry(
    authSession,
    async (_pb, session) => {
      const response = await fetchWithTimeout(
        endpoint,
        {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${session.accessToken}`,
          },
        },
        AI_MODEL_LIST_TIMEOUT_MS,
      );

      const body = await readGeminiResponseBody(response);

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new ClientResponseError({ status: response.status, url: endpoint, data: body });
        }

        throw new Error(`Official AI usage request failed with status ${response.status}.`);
      }

      return normalizeOfficialAiUsage(body);
    },
  );

  return { usage, authSession: nextAuthSession };
}

async function requestAiCompletion(
  settings: AiSettings,
  options: AiCompletionOptions,
  context?: AiAuthContext,
): Promise<AiTextOutcome> {
  if (settings.accessMode === "official" && isOfficialAiAvailable()) {
    return generateOfficialAiText(options.prompt, options, context);
  }

  if (settings.provider === "custom") {
    return {
      text: await generateCustomAiText(settings, options.prompt, options),
      authSession: null,
    };
  }

  if (settings.provider === "google") {
    return {
      text: await generateGoogleAiText(settings, options.prompt, options),
      authSession: null,
    };
  }

  if (settings.provider === "anthropic") {
    return {
      text: await generateAnthropicAiText(settings, options.prompt, options),
      authSession: null,
    };
  }

  return {
    text: await generateOpenAiCompatibleAiText(settings, options.prompt, options),
    authSession: null,
  };
}

export async function generateAiAnswer(
  settings: AiSettings,
  payload: GenerateAiAnswerPayload,
  context?: AiAuthContext,
): Promise<AiAnswerOutcome> {
  const imageParts = payload.images?.length ? await buildGoogleAiImageParts(payload) : [];

  if (payload.mode === "explain") {
    const outcome = await requestAiCompletion(
      settings,
      {
        prompt: buildQuizExplanationPrompt(payload),
        responseMimeType: "text/plain",
        maxOutputTokens: 2048,
        temperature: 0.3,
        imageParts,
      },
      context,
    );

    return {
      answer: outcome.text.trim(),
      confidence: 0,
      actions: [],
      rawText: outcome.text,
      authSession: outcome.authSession,
    };
  }

  const outcome = await requestAiCompletion(
    settings,
    {
      prompt: buildQuizAnswerPrompt(payload),
      responseMimeType: "application/json",
      maxOutputTokens: payload.questionType === "essay" ? 4096 : 1536,
      temperature: payload.questionType === "essay" ? 0.35 : 0.15,
      imageParts,
    },
    context,
  );

  return {
    ...normalizeStructuredAiAnswerForPayload(parseStructuredAiAnswer(outcome.text), payload),
    authSession: outcome.authSession,
  };
}

export async function testAiConnection(
  settings: AiSettings,
  context?: AiAuthContext,
): Promise<AiTextOutcome> {
  if (settings.accessMode === "official" && isOfficialAiAvailable()) {
    return generateOfficialAiText("Reply with exactly: OK", {}, context);
  }

  if (settings.provider === "custom") {
    if (!settings.customEndpoint?.trim()) {
      throw new Error("Custom endpoint is missing.");
    }
    return {
      text: await generateCustomAiText(settings, "Reply with exactly: OK"),
      authSession: null,
    };
  }

  if (settings.provider === "google") {
    return {
      text: await generateGoogleAiText(settings, "Reply with exactly: OK"),
      authSession: null,
    };
  }

  if (settings.provider === "anthropic") {
    return {
      text: await generateAnthropicAiText(settings, "Reply with exactly: OK"),
      authSession: null,
    };
  }

  return {
    text: await generateOpenAiCompatibleAiText(settings, "Reply with exactly: OK"),
    authSession: null,
  };
}
