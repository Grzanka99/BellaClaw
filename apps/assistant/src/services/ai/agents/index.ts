import type { TOption } from "@bellaclaw/shared";
import type { ToolExecutionMode } from "@earendil-works/pi-agent-core";
import { addConnector } from "../tools/add-connector";
import { automationDelete } from "../tools/automation-delete";
import { automationGet } from "../tools/automation-get";
import { automationList } from "../tools/automation-list";
import { automationPreview } from "../tools/automation-preview";
import { automationRun } from "../tools/automation-run";
import { automationSave } from "../tools/automation-save";
import { automationSetStatus } from "../tools/automation-set-status";
import { cancelResearch } from "../tools/cancel-research";
import { createAssistant } from "../tools/create-assistant";
import { createCalendarEvent } from "../tools/create-calendar-event";
import type { TTool } from "../tools/define-tool";
import { deleteCalendarEvent } from "../tools/delete-calendar-event";
import { findCalendarAvailability } from "../tools/find-calendar-availability";
import { forgetMemory } from "../tools/forget-memory";
import { getSettings } from "../tools/get-settings";
import { listCalendarEvents } from "../tools/list-calendar-events";
import { listCalendars } from "../tools/list-calendars";
import { listConnectors } from "../tools/list-connectors";
import { listCronJobs } from "../tools/list-cron-jobs";
import { listEmail } from "../tools/list-email";
import { listLists } from "../tools/list-lists";
import { previewCronJob } from "../tools/preview-cron-job";
import { readEmail } from "../tools/read-email";
import { rememberMemory } from "../tools/remember-memory";
import { removeConnector } from "../tools/remove-connector";
import { removeReadonlyCalendar } from "../tools/remove-readonly-calendar";
import { replyEmail } from "../tools/reply-email";
import { scheduleOnce } from "../tools/schedule-once";
import { scheduleRecurring } from "../tools/schedule-recurring";
import { searchEmail } from "../tools/search-email";
import { searchMemory } from "../tools/search-memory";
import { sendEmail } from "../tools/send-email";
import { setUpEmail } from "../tools/set-up-email";
import { startResearch } from "../tools/start-research";
import { unscheduleCronJob } from "../tools/unschedule-cron-job";
import { updateAssistant } from "../tools/update-assistant";
import { updateCalendarEvent } from "../tools/update-calendar-event";
import { updateConnector } from "../tools/update-connector";
import { updateContact } from "../tools/update-contact";
import { updateCronJob } from "../tools/update-cron-job";
import { updateEmailContact } from "../tools/update-email-contact";
import { updateLists } from "../tools/update-lists";
import { updateSettings } from "../tools/update-settings";
import { webFetch } from "../tools/web-fetch";
import { webSearch } from "../tools/web-search";
import { EModelPurpose } from "../types";
import automationsInstructions from "./automations.xml" with { type: "text" };
import calendarInstructions from "./calendar.xml" with { type: "text" };
import connectorInstructions from "./connector.xml" with { type: "text" };
import connectorManagerInstructions from "./connector-manager.xml" with { type: "text" };
import emailInstructions from "./email.xml" with { type: "text" };
import emailTaskInstructions from "./email-task.xml" with { type: "text" };
import listsInstructions from "./lists.xml" with { type: "text" };
import mainInstructions from "./main.xml" with { type: "text" };
import memoryInstructions from "./memory.xml" with { type: "text" };
import plainInstructions from "./plain.xml" with { type: "text" };
import researchInstructions from "./research.xml" with { type: "text" };
import scheduledTaskInstructions from "./scheduled-task.xml" with { type: "text" };
import schedulingInstructions from "./scheduling.xml" with { type: "text" };
import settingsInstructions from "./settings.xml" with { type: "text" };

export enum EAgentName {
  Automations = "automations",
  Calendar = "calendar",
  Email = "email",
  EmailTask = "email-task",
  Lists = "lists",
  Main = "main",
  Connector = "connector",
  ConnectorManager = "connector-manager",
  Memory = "memory",
  Plain = "plain",
  Research = "research",
  Settings = "settings",
  Scheduling = "scheduling",
  ScheduledTask = "scheduled-task",
}

type TAgentDefinition = {
  purpose: EModelPurpose;
  maxIterations: number;
  // false: the agent's instructions stand alone, without the base instructions of Bella's chat
  // (its persona, commands and scheduled deliveries)
  base: boolean;
  instructions: string;
  tools: TTool[];
  delegates: EAgentName[];
  // NOTE: the `delegate-connector`, `resume-connector` and `cancel-connector` tools.
  connectors: boolean;
  // How a delegating agent sees this agent; undefined when nothing delegates to it.
  delegation: TOption<{ description: string; mode: ToolExecutionMode }>;
};

const WEB_TOOLS = [webSearch, webFetch];

export const AGENTS: Record<EAgentName, TAgentDefinition> = {
  [EAgentName.Automations]: {
    purpose: EModelPurpose.SpecialistAccurate,
    maxIterations: 20,
    base: true,
    instructions: automationsInstructions,
    tools: [
      automationList,
      automationGet,
      automationPreview,
      automationSave,
      automationRun,
      automationSetStatus,
      automationDelete,
      ...WEB_TOOLS,
    ],
    delegates: [],
    connectors: false,
    delegation: {
      description: "Run the automations specialist for this focused task",
      mode: "sequential",
    },
  },
  [EAgentName.Calendar]: {
    purpose: EModelPurpose.SpecialistAccurate,
    maxIterations: 12,
    base: true,
    instructions: calendarInstructions,
    tools: [
      listCalendars,
      removeReadonlyCalendar,
      listCalendarEvents,
      findCalendarAvailability,
      createCalendarEvent,
      updateCalendarEvent,
      deleteCalendarEvent,
      ...WEB_TOOLS,
    ],
    delegates: [],
    connectors: false,
    delegation: {
      description: "Run the calendar specialist for this focused task",
      mode: "sequential",
    },
  },
  // NOTE: your own mailbox; only Main delegates to it. The owner's mailbox and email contacts are
  // in its prompt
  [EAgentName.Email]: {
    purpose: EModelPurpose.SpecialistAccurate,
    maxIterations: 12,
    base: true,
    instructions: emailInstructions,
    tools: [
      listEmail,
      searchEmail,
      readEmail,
      sendEmail,
      replyEmail,
      updateEmailContact,
      setUpEmail,
    ],
    delegates: [],
    connectors: false,
    delegation: {
      description:
        "Required for all mail work in your own mailbox: checking, finding and reading mail, sending a new mail to anyone, replying to a mail, your address book for mail, and setting the mailbox up or changing it. Pass the user's own words with every name, address, host and port exactly as given, the text or gist of a mail to send, and any mail reference from earlier in the conversation; never a password.",
      mode: "sequential",
    },
  },
  // NOTE: the task of a mail the owner sent to Bella's mailbox, run on its own as a scheduled task
  // is; its final text goes to the owner's main chat. Nothing delegates to it
  [EAgentName.EmailTask]: {
    purpose: EModelPurpose.ScheduledTask,
    maxIterations: 30,
    base: true,
    instructions: emailTaskInstructions,
    tools: [listEmail, searchEmail, readEmail, sendEmail, replyEmail, ...WEB_TOOLS],
    delegates: [EAgentName.Calendar, EAgentName.Memory, EAgentName.Scheduling, EAgentName.Lists],
    connectors: false,
    delegation: undefined,
  },
  [EAgentName.Lists]: {
    purpose: EModelPurpose.Specialist,
    maxIterations: 12,
    base: true,
    instructions: listsInstructions,
    tools: [listLists, updateLists],
    delegates: [],
    connectors: false,
    delegation: {
      description:
        "Required for the user's named to-do lists (shopping, packing, errands): reading them, creating one, adding, ticking, editing, moving or deleting items, renaming, setting an end time, or deleting a list. Pass the user's own words about the list and items.",
      mode: "sequential",
    },
  },
  [EAgentName.Main]: {
    purpose: EModelPurpose.Main,
    maxIterations: 30,
    base: true,
    instructions: mainInstructions,
    tools: [
      ...WEB_TOOLS,
      updateContact,
      startResearch,
      cancelResearch,
      createAssistant,
      updateAssistant,
    ],
    delegates: [
      EAgentName.Calendar,
      EAgentName.Memory,
      EAgentName.Settings,
      EAgentName.Scheduling,
      EAgentName.Automations,
      EAgentName.Lists,
      EAgentName.ConnectorManager,
      EAgentName.Email,
    ],
    connectors: true,
    delegation: undefined,
  },
  [EAgentName.Connector]: {
    purpose: EModelPurpose.SpecialistAccurate,
    maxIterations: 12,
    base: true,
    instructions: connectorInstructions,
    tools: [],
    delegates: [],
    connectors: false,
    delegation: undefined,
  },
  // NOTE: manages the owner's connectors; only Main delegates to it
  [EAgentName.ConnectorManager]: {
    purpose: EModelPurpose.Specialist,
    maxIterations: 12,
    base: true,
    instructions: connectorManagerInstructions,
    tools: [listConnectors, addConnector, updateConnector, removeConnector],
    delegates: [],
    connectors: false,
    delegation: {
      description:
        "Required for adding, listing, changing or removing the user's connectors (external tool servers the assistant can use). Pass the user's own words, including any server URL exactly as the user gave it.",
      mode: "sequential",
    },
  },
  [EAgentName.Memory]: {
    purpose: EModelPurpose.Specialist,
    maxIterations: 12,
    base: true,
    instructions: memoryInstructions,
    tools: [searchMemory, rememberMemory, forgetMemory],
    delegates: [],
    connectors: false,
    delegation: {
      description: "Run the Memory specialist to recall, remember or forget a fact about the user.",
      mode: "parallel",
    },
  },
  // NOTE: a plain chat of the app: web tools and connectors, no delegates, so no memory, calendar,
  // scheduling, settings or automations. Only connectors with plainChats true are offered. Its
  // persona is the account's persona for plain chats, which AgentHarness adds
  [EAgentName.Plain]: {
    purpose: EModelPurpose.Main,
    maxIterations: 30,
    base: false,
    instructions: plainInstructions,
    tools: WEB_TOOLS,
    delegates: [],
    connectors: true,
    delegation: undefined,
  },
  // NOTE: a background research run, started outside the chat turn; nothing delegates to it
  [EAgentName.Research]: {
    purpose: EModelPurpose.SpecialistAccurate,
    maxIterations: 40,
    base: true,
    instructions: researchInstructions,
    tools: WEB_TOOLS,
    delegates: [],
    connectors: false,
    delegation: undefined,
  },
  [EAgentName.Settings]: {
    purpose: EModelPurpose.Specialist,
    maxIterations: 12,
    base: true,
    instructions: settingsInstructions,
    tools: [getSettings, updateSettings],
    delegates: [],
    connectors: false,
    delegation: {
      description: "Run the settings specialist for this focused task",
      mode: "parallel",
    },
  },
  [EAgentName.Scheduling]: {
    purpose: EModelPurpose.SpecialistAccurate,
    maxIterations: 12,
    base: true,
    instructions: schedulingInstructions,
    tools: [
      listCronJobs,
      scheduleOnce,
      scheduleRecurring,
      updateCronJob,
      previewCronJob,
      unscheduleCronJob,
      ...WEB_TOOLS,
    ],
    delegates: [],
    connectors: false,
    delegation: {
      description: "Run the scheduling specialist for this focused task",
      mode: "sequential",
    },
  },
  [EAgentName.ScheduledTask]: {
    purpose: EModelPurpose.ScheduledTask,
    maxIterations: 30,
    base: true,
    instructions: scheduledTaskInstructions,
    tools: [searchMemory, ...WEB_TOOLS, listCalendarEvents, findCalendarAvailability, listCronJobs],
    delegates: [],
    connectors: true,
    delegation: undefined,
  },
};
