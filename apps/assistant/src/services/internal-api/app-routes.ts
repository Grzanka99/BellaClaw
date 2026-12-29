import { createMessageTurnId } from "@bellaclaw/behavior-logs";
import { EAgentIcon, EConversationKind, EEventType } from "@bellaclaw/database";
import {
  CONTACT_NOT_FOUND,
  CONVERSATION_NOT_FOUND,
  DEVICE_NOT_FOUND,
  FACT_NOT_FOUND,
  ITEM_NOT_FOUND,
  isP256PublicKey,
  isWebPushEndpoint,
  LIST_NOT_FOUND,
  LIST_OWNER_ONLY,
  MAX_IMAGE_BYTES,
  SGatewayAgentCreate,
  SGatewayAgentUpdate,
  SGatewayAppMessage,
  SGatewayDeviceId,
  SGatewayDeviceRegistration,
  SGatewayListsUpdate,
  type TGatewayAgentUpdated,
  type TGatewayAppMessageAccepted,
  type TGatewayConversationCreated,
  type TGatewayConversationDeleted,
  type TGatewayDevice,
  type TGatewayDevicesRemoved,
  type TGatewayFactForgotten,
  type TGatewayListsChanged,
  type TGatewayMedia,
  type TGatewayMentions,
  type TGatewayMessageDeleted,
  type TGatewayPresenceAccepted,
  type TGatewayResearchCancelled,
  type TGatewayVapidPublicKey,
  type TOption,
} from "@bellaclaw/shared";
import { z } from "zod";
import { AppChannel, imageTypeOf } from "../app";
import { ContactsService } from "../contacts";
import { CronScheduler } from "../cron";
import { DatabaseConnector } from "../database";
import { CommandRejectedError, EventBus } from "../events";
import type { TModelChoice } from "../events/catalog";
import type { TAccountKeys } from "../identity";
import { EMessagePlatform, SUPPORTED_IMAGE_TYPES } from "../messaging/types";
import { EResearchErrorCode } from "../research/types";
import { COMMAND_TIMEOUT_MS, DELETE_TIMEOUT_MS, requestOutcome } from "./outcomes";
import { checkModelChoice } from "./settings-routes";
import { describeIssues, errorResponse, systemTrace } from "./shared";

const SAgentIcon = z.enum(EAgentIcon);

// The request's body, read until it passes maxBytes; undefined when it does
async function readBody(request: Request, maxBytes: number): Promise<TOption<Uint8Array>> {
  if (request.body === null) {
    return new Uint8Array();
  }

  const chunks: Uint8Array[] = [];
  let size = 0;

  // leaving the loop cancels the rest of the body
  for await (const chunk of request.body) {
    size += chunk.byteLength;

    if (size > maxBytes) {
      return undefined;
    }

    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
}

// NOTE: the send answers once message.received is stored and waits for no outcome. The client's
// id is the dedupe key, so a repeated send stores nothing and answers the same. Authorization
// checks the ownership again before the message reaches a turn. A plain chat's send carries
// its model, checked here; the Bella conversation runs on the account's settings, an agent's chat
// on the agent's model
export async function handleAppMessage(
  request: Request,
  accountId: string,
  account: TAccountKeys,
  conversationKey: string,
  kind: EConversationKind,
): Promise<Response> {
  const message = SGatewayAppMessage.safeParse(await request.json());

  if (!message.success) {
    throw new Error(describeIssues(message.error));
  }

  const { clientMessageId, text, images = [] } = message.data;
  const dedupeKey = `app:${conversationKey}:${clientMessageId}`;
  const body: TGatewayAppMessageAccepted = { clientMessageId };

  // NOTE: a repeated send is the stored message, answered before the model check: its provider
  // may have become unusable since
  if (await EventBus.instance.holds(dedupeKey)) {
    return Response.json(body);
  }

  let model: TOption<TModelChoice>;

  if (kind === EConversationKind.Plain) {
    if (message.data.model === undefined) {
      throw new Error("A message to a plain chat names its model");
    }

    model = await checkModelChoice(message.data.model);
  } else if (kind === EConversationKind.Agent && message.data.model !== undefined) {
    throw new Error("An agent's chat runs on the agent's model");
  } else if (message.data.model !== undefined) {
    throw new Error("The Bella conversation runs on the account's model settings");
  }

  // the message names its images; their bytes stay in the App channel's store
  const attachments = await DatabaseConnector.instance.run((db) =>
    AppChannel.instance.findAttachments(db, accountId, conversationKey, images),
  );

  if (attachments.length !== images.length) {
    throw new Error("An image was not uploaded to this chat");
  }

  await EventBus.instance.publish({
    type: EEventType.MessageReceived,
    source: "internal-api",
    key: conversationKey,
    trace: {
      turnId: createMessageTurnId(),
      chatId: conversationKey,
      platform: EMessagePlatform.App,
    },
    // the app has no address; the account stands for it
    payload: {
      conversationKey,
      ownerKey: account.ownerKey,
      channel: EMessagePlatform.App,
      replyAddress: accountId,
      content: text,
      attachments,
      receivedAt: Date.now(),
      clientMessageId,
      model,
    },
    causationId: undefined,
    dedupeKey,
  });

  return Response.json(body);
}

// NOTE: everything is checked before anything is stored: the conversation, the declared type,
// the size while the body is read, and the format the bytes really have
export async function handleMediaUpload(
  request: Request,
  accountId: string,
  account: TAccountKeys,
  conversationKey: string,
): Promise<Response> {
  const mimeType = request.headers.get("content-type") ?? "";

  if (!SUPPORTED_IMAGE_TYPES.includes(mimeType)) {
    return errorResponse("Unsupported image type", 415, undefined);
  }

  const data = await readBody(request, MAX_IMAGE_BYTES);

  if (data === undefined) {
    return errorResponse("The image is larger than 5 MB", 413, undefined);
  }

  if (imageTypeOf(data) !== mimeType) {
    return errorResponse(`The content is not ${mimeType}`, 415, undefined);
  }

  const body: TOption<TGatewayMedia> = await AppChannel.instance.store(
    accountId,
    account,
    conversationKey,
    mimeType,
    data,
  );

  // the plain chat was deleted while the body was read
  if (body === undefined) {
    return errorResponse("Not found", 404, undefined);
  }

  return Response.json(body);
}

// 410 for an image this conversation does not keep
export async function handleMediaDownload(
  conversationKey: string,
  mediaId: string,
): Promise<Response> {
  const media = await AppChannel.instance.open(conversationKey, mediaId);

  if (media === undefined) {
    return errorResponse("Gone", 410, undefined);
  }

  return new Response(media.file, {
    headers: { "Content-Type": media.mimeType, "Cache-Control": "no-store" },
  });
}

// NOTE: on the global lane, so a device's registers and unregisters apply in order. An
// unregister of a device the account does not hold is a 404
export async function handleDevice(
  request: Request,
  accountId: string,
  account: TAccountKeys,
  rawDeviceId: string,
): Promise<Response> {
  const deviceId = SGatewayDeviceId.safeParse(rawDeviceId);

  if (!deviceId.success) {
    throw new Error("Invalid device id");
  }

  const trace = systemTrace(account.conversationKey);
  const body: TGatewayDevice = { deviceId: deviceId.data };

  if (request.method === "PUT") {
    const registration = SGatewayDeviceRegistration.safeParse(await request.json());

    if (!registration.success) {
      throw new Error(describeIssues(registration.error));
    }

    if (!(await isP256PublicKey(registration.data.publicKey))) {
      throw new Error("Expected a P-256 public key");
    }

    let device = registration.data;

    if ("endpoint" in device) {
      if (!isWebPushEndpoint(device.endpoint)) {
        throw new Error(
          "The endpoint is not an https URL of fcm.googleapis.com, *.push.apple.com or updates.push.services.mozilla.com, with no port or credentials",
        );
      }

      // the parsed URL is what is stored and sent to
      device = { ...device, endpoint: new URL(device.endpoint).href };
    }

    await requestOutcome(
      trace,
      "global",
      EEventType.AppDeviceRegisterRequested,
      { deviceId: deviceId.data, accountId, ...device },
      EEventType.AppDeviceRegistered,
      () => undefined,
      COMMAND_TIMEOUT_MS,
      "Registering the device timed out",
    );

    return Response.json(body);
  }

  try {
    await requestOutcome(
      trace,
      "global",
      EEventType.AppDeviceUnregisterRequested,
      { deviceId: deviceId.data, accountId },
      EEventType.AppDeviceUnregistered,
      () => undefined,
      COMMAND_TIMEOUT_MS,
      "Unregistering the device timed out",
    );
  } catch (error) {
    if (error instanceof CommandRejectedError && error.errorCode === DEVICE_NOT_FOUND) {
      return errorResponse("Not found", 404, undefined);
    }

    throw error;
  }

  return Response.json(body);
}

// the VAPID public key the gateway hands to browsers; 503 while Web Push is off
export function handleVapidPublicKey(): Response {
  const publicKey = AppChannel.instance.vapidPublicKey();

  if (publicKey === undefined) {
    return errorResponse("Web Push is off", 503, undefined);
  }

  const body: TGatewayVapidPublicKey = { publicKey };

  return Response.json(body);
}

// every device of the account, one unregister each; one gone meanwhile counts as removed
export async function handleAccountDevices(
  accountId: string,
  account: TAccountKeys,
): Promise<Response> {
  const body: TGatewayDevicesRemoved = {
    deviceIds: await AppChannel.instance.listDeviceIds(accountId),
  };

  for (const deviceId of body.deviceIds) {
    const trace = systemTrace(account.conversationKey);

    try {
      await requestOutcome(
        trace,
        "global",
        EEventType.AppDeviceUnregisterRequested,
        { deviceId, accountId },
        EEventType.AppDeviceUnregistered,
        () => undefined,
        COMMAND_TIMEOUT_MS,
        "Unregistering the device timed out",
      );
    } catch (error) {
      if (!(error instanceof CommandRejectedError && error.errorCode === DEVICE_NOT_FOUND)) {
        throw error;
      }
    }
  }

  return Response.json(body);
}

export async function handleConversationCreate(account: TAccountKeys): Promise<Response> {
  const body: TGatewayConversationCreated = await requestOutcome(
    systemTrace(account.conversationKey),
    account.ownerKey,
    EEventType.ConversationCreateRequested,
    { ownerKey: account.ownerKey },
    EEventType.ConversationCreated,
    ({ conversationKey, createdAt }) => ({ conversationKey, createdAt }),
    COMMAND_TIMEOUT_MS,
    "Creating the chat timed out",
  );

  return Response.json(body);
}

// a new agent of the account, on the owner's lane; without a model, Conversation stores the
// owner's Main model with Main's effort for it, else Medium when the model lists it, else its first
export async function handleAgentCreate(
  request: Request,
  account: TAccountKeys,
): Promise<Response> {
  const agent = SGatewayAgentCreate.safeParse(await request.json());

  if (!agent.success) {
    throw new Error(describeIssues(agent.error));
  }

  const icon = SAgentIcon.safeParse(agent.data.icon);

  if (!icon.success) {
    throw new Error(describeIssues(icon.error));
  }

  let model: TOption<TModelChoice>;

  if (agent.data.model !== undefined) {
    model = await checkModelChoice(agent.data.model);
  }

  const body: TGatewayConversationCreated = await requestOutcome(
    systemTrace(account.conversationKey),
    account.ownerKey,
    EEventType.AgentCreateRequested,
    {
      ownerKey: account.ownerKey,
      name: agent.data.name,
      icon: icon.data,
      instructions: agent.data.instructions,
      description: agent.data.description,
      model,
    },
    EEventType.ConversationCreated,
    ({ conversationKey, createdAt }) => ({ conversationKey, createdAt }),
    COMMAND_TIMEOUT_MS,
    "Creating the agent timed out",
  );

  return Response.json(body);
}

// NOTE: on the agent's lane of the agent consumer, so it waits behind no turn. Only a listed agent
// of the account gets here; Conversation checks the owner and the kind again in the update's
// transaction
export async function handleAgentUpdate(
  request: Request,
  account: TAccountKeys,
  conversationKey: string,
  kind: EConversationKind,
): Promise<Response> {
  if (kind !== EConversationKind.Agent) {
    return errorResponse("Not found", 404, undefined);
  }

  const update = SGatewayAgentUpdate.safeParse(await request.json());

  if (!update.success) {
    throw new Error(describeIssues(update.error));
  }

  const icon = SAgentIcon.optional().safeParse(update.data.icon);

  if (!icon.success) {
    throw new Error(describeIssues(icon.error));
  }

  let model: TOption<TModelChoice>;

  if (update.data.model !== undefined) {
    model = await checkModelChoice(update.data.model);
  }

  try {
    await requestOutcome(
      systemTrace(conversationKey),
      conversationKey,
      EEventType.AgentUpdateRequested,
      {
        conversationKey,
        ownerKey: account.ownerKey,
        name: update.data.name,
        icon: icon.data,
        instructions: update.data.instructions,
        description: update.data.description,
        model,
      },
      EEventType.AgentUpdated,
      () => undefined,
      COMMAND_TIMEOUT_MS,
      "Changing the agent timed out",
    );
  } catch (error) {
    if (error instanceof CommandRejectedError && error.errorCode === CONVERSATION_NOT_FOUND) {
      return errorResponse("Not found", 404, undefined);
    }

    throw error;
  }

  const body: TGatewayAgentUpdated = { conversationKey };

  return Response.json(body);
}

// NOTE: on the chat's lane, behind its running turn. Only a listed plain chat or agent of the
// account reaches the lane; Conversation checks the owner and the kind again in the delete's
// transaction
export async function handleConversationDelete(
  account: TAccountKeys,
  conversationKey: string,
  kind: EConversationKind,
): Promise<Response> {
  if (kind === EConversationKind.Bella) {
    return errorResponse("Not found", 404, undefined);
  }

  try {
    await requestOutcome(
      systemTrace(conversationKey),
      conversationKey,
      EEventType.ConversationDeleteRequested,
      { conversationKey, ownerKey: account.ownerKey },
      EEventType.ConversationDeleted,
      () => undefined,
      DELETE_TIMEOUT_MS,
      // the command stays queued on the lane
      "The assistant is busy with this chat. The chat is deleted once it finishes.",
    );
  } catch (error) {
    if (error instanceof CommandRejectedError && error.errorCode === CONVERSATION_NOT_FOUND) {
      return errorResponse("Not found", 404, undefined);
    }

    throw error;
  }

  const body: TGatewayConversationDeleted = { conversationKey };

  return Response.json(body);
}

export async function handleMessageDelete(
  account: TAccountKeys,
  messageId: number,
): Promise<Response> {
  const { conversationKey } = account;
  const body: TGatewayMessageDeleted = {
    deletedMessageIds: await requestOutcome(
      systemTrace(conversationKey),
      conversationKey,
      EEventType.ConversationMessageDeleteRequested,
      { chatId: conversationKey, messageId },
      EEventType.ConversationMessageDeleted,
      (outcome) => outcome.messageIds,
      DELETE_TIMEOUT_MS,
      // the command stays queued on the lane
      "The assistant is busy with this chat. The message is deleted once it finishes.",
    ),
  };

  return Response.json(body);
}

// forgets one of the account's facts on the owner's memory lane, as forget-memory does. 404 for an
// id that is no live fact of the account: another account's, or one forgotten or replaced
export async function handleFactForget(account: TAccountKeys, factId: number): Promise<Response> {
  const { ownerKey } = account;

  try {
    const body: TGatewayFactForgotten = await requestOutcome(
      systemTrace(account.conversationKey),
      ownerKey,
      EEventType.MemoryFactsForgetRequested,
      { chatId: ownerKey, factIds: [factId] },
      EEventType.MemoryFactsForgotten,
      () => ({ factId }),
      DELETE_TIMEOUT_MS,
      // the command stays queued on the lane
      "The assistant is busy with its memory. The fact is forgotten once it finishes.",
    );

    return Response.json(body);
  } catch (error) {
    if (error instanceof CommandRejectedError && error.errorCode === FACT_NOT_FOUND) {
      return errorResponse("Not found", 404, undefined);
    }

    throw error;
  }
}

// NOTE: on the owner's lane, so the app's changes and the model's apply in order. A list, an item
// or a contact the owner does not hold is a 404 with its code; a member's change only the list's
// owner may make is a 403
export async function handleListsUpdate(
  request: Request,
  account: TAccountKeys,
): Promise<Response> {
  const update = SGatewayListsUpdate.safeParse(await request.json());

  if (!update.success) {
    throw new Error(describeIssues(update.error));
  }

  try {
    const body: TGatewayListsChanged = await requestOutcome(
      systemTrace(account.conversationKey),
      account.ownerKey,
      EEventType.ListsUpdateRequested,
      { ownerKey: account.ownerKey, operations: update.data.operations },
      EEventType.ListsChanged,
      ({ lists, deletedListIds }) => ({ lists, deletedListIds }),
      COMMAND_TIMEOUT_MS,
      "Changing the lists timed out",
    );

    return Response.json(body);
  } catch (error) {
    if (
      error instanceof CommandRejectedError &&
      (error.errorCode === LIST_NOT_FOUND ||
        error.errorCode === ITEM_NOT_FOUND ||
        error.errorCode === CONTACT_NOT_FOUND)
    ) {
      return errorResponse(error.message, 404, error.errorCode);
    }

    if (error instanceof CommandRejectedError && error.errorCode === LIST_OWNER_ONLY) {
      return errorResponse(error.message, 403, error.errorCode);
    }

    throw error;
  }
}

// what the app offers after "@": the account's contacts, oldest first
export async function handleMentions(account: TAccountKeys): Promise<Response> {
  const contacts = await ContactsService.instance.list(account.ownerKey);
  const body: TGatewayMentions = {
    mentions: contacts.map(({ id, name, aliases }) => ({ kind: "contact", id, name, aliases })),
  };

  return Response.json(body);
}

// cancels the running research run of the account's conversation, on that chat's lane, with a
// notice in the chat: the app's pill says nothing there. 409 when none is running
export async function handleResearchCancel(
  account: TAccountKeys,
  conversationKey: string,
): Promise<Response> {
  try {
    const body: TGatewayResearchCancelled = await requestOutcome(
      systemTrace(conversationKey),
      conversationKey,
      EEventType.ResearchCancelRequested,
      { ownerKey: account.ownerKey, conversationKey, notice: true },
      EEventType.ResearchChanged,
      ({ runId }) => ({ runId }),
      COMMAND_TIMEOUT_MS,
      "Cancelling the research timed out",
    );

    return Response.json(body);
  } catch (error) {
    if (
      error instanceof CommandRejectedError &&
      error.errorCode === EResearchErrorCode.NotRunning
    ) {
      return errorResponse(error.message, 409, error.errorCode);
    }

    throw error;
  }
}

// stops the account's due nagging reminder as done, with a receipt in its chat, or hides it until
// its next fire, on the job's lane. 404 for an id that is no due nagging reminder of the account,
// such as the old id of one an update replaced
export async function handleReminderAction(
  account: TAccountKeys,
  id: number,
  action: "done" | "snooze",
): Promise<Response> {
  const job = await CronScheduler.instance.get(id, account.ownerKey);

  if (job === undefined || job.nagEveryMinutes === null || job.firstFiredAt === null) {
    return errorResponse("Not found", 404, undefined);
  }

  try {
    if (action === "done") {
      await requestOutcome(
        systemTrace(job.scope),
        job.scope,
        EEventType.CronJobCancelRequested,
        { name: job.name, scope: job.scope, createdBy: job.createdBy, done: true },
        EEventType.CronJobCancelled,
        () => undefined,
        COMMAND_TIMEOUT_MS,
        "Stopping the reminder timed out",
      );
    } else {
      await requestOutcome(
        systemTrace(job.scope),
        job.scope,
        EEventType.CronJobSnoozeRequested,
        { id: job.id, scope: job.scope },
        EEventType.CronJobSnoozed,
        () => undefined,
        COMMAND_TIMEOUT_MS,
        "Snoozing the reminder timed out",
      );
    }

    const body: TGatewayPresenceAccepted = { ok: true };

    return Response.json(body);
  } catch (error) {
    if (error instanceof CommandRejectedError && error.errorCode === "job-not-found") {
      return errorResponse("Not found", 404, undefined);
    }

    throw error;
  }
}
