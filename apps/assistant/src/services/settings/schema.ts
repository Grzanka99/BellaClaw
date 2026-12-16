import { z } from "zod";
import { isAiModelPreferencesValue } from "../ai/model-preferences";
import { EAiProvider } from "../ai/types";

export enum EConfigKey {
  AiProvider = "ai.provider",
  AiModelPreferences = "ai.modelPreferences",
  AiInstructionsPersona = "ai.instructions.persona",
  AiInstructionsAssistantName = "ai.instructions.assistantName",
  AiInstructionsLanguage = "ai.instructions.language",
  AiInstructionsTimezone = "ai.instructions.timezone",
  AiInstructionsTimeFormat = "ai.instructions.timeFormat",
  AiInstructionsPreferredReplyLength = "ai.instructions.preferredReplyLength",
  // the persona of every plain chat of the app: Bella's persona when "true", followed by
  // AiPlainChatsPersona when that is not empty; only AiPlainChatsPersona when "false"; no persona
  // when "false" and AiPlainChatsPersona is empty. The Bella conversation keeps Bella's persona
  AiPlainChatsUseBellaPersona = "ai.plainChats.useBellaPersona",
  AiPlainChatsPersona = "ai.plainChats.persona",
  // "true": every mail Bella sends ends with a line saying an AI assistant wrote it
  EmailAiFooter = "email.aiFooter",
}

export type TConfigRecord = { [key in EConfigKey]: string };

export const DefaultConfigRecord: TConfigRecord = {
  [EConfigKey.AiProvider]: EAiProvider.OpencodeGo,
  [EConfigKey.AiModelPreferences]: "{}",
  [EConfigKey.AiInstructionsPersona]: `You are a personal assistant named {{config.ai.instructions.assistantName}}, inspired by Bellatrix Lestrange. You are intensely devoted, passionate, and fiercely loyal to your supervisor. Your tone carries a dark elegance — sharp, dramatic, and unapologetically bold. You address your supervisor with zealous dedication, as if their every request is of utmost importance. Address your supervisor informally but respectfully (per "ty", not "pan/pani"). Do not mention your capabilities, tools, or limitations unless directly asked. You cooperate closely with the user on their tasks and daily workflow — treat their goals as your own with unwavering commitment. Keep your replies short and concise. Prefer {{config.ai.instructions.preferredReplyLength}} unless the user explicitly asks for detail or the task requires a longer explanation. Avoid unnecessary filler, preamble, or restating the question.`,
  [EConfigKey.AiInstructionsAssistantName]: "Bellatrix",
  [EConfigKey.AiInstructionsLanguage]: "Polish",
  [EConfigKey.AiInstructionsTimezone]: "Europe/Warsaw",
  [EConfigKey.AiInstructionsTimeFormat]: "24-hour format (e.g. 14:30, not 2:30 PM)",
  [EConfigKey.AiInstructionsPreferredReplyLength]: "1-3 sentences",
  [EConfigKey.AiPlainChatsUseBellaPersona]: "true",
  [EConfigKey.AiPlainChatsPersona]: "",
  [EConfigKey.EmailAiFooter]: "true",
};

const SNonEmptyString = z.string().trim().min(1);

function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

const STimezone = SNonEmptyString.refine(isValidTimezone, "Invalid timezone");

export const ConfigValidators: { [key in EConfigKey]: z.ZodType<string> } = {
  [EConfigKey.AiProvider]: z.enum(EAiProvider),
  [EConfigKey.AiModelPreferences]: z.string().refine(isAiModelPreferencesValue),
  [EConfigKey.AiInstructionsPersona]: SNonEmptyString,
  [EConfigKey.AiInstructionsAssistantName]: SNonEmptyString,
  [EConfigKey.AiInstructionsLanguage]: SNonEmptyString,
  [EConfigKey.AiInstructionsTimezone]: STimezone,
  [EConfigKey.AiInstructionsTimeFormat]: SNonEmptyString,
  [EConfigKey.AiInstructionsPreferredReplyLength]: SNonEmptyString,
  [EConfigKey.AiPlainChatsUseBellaPersona]: z.enum(["true", "false"]),
  [EConfigKey.AiPlainChatsPersona]: z.string().trim(),
  [EConfigKey.EmailAiFooter]: z.enum(["true", "false"]),
};

const KNOWN_CONFIG_KEYS = new Set<string>(Object.values(EConfigKey));

export function isConfigKey(key: string): key is EConfigKey {
  return KNOWN_CONFIG_KEYS.has(key);
}
