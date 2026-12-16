export enum EAutomationStatus {
  Active = "active",
  Paused = "paused",
}

export enum ECronJobType {
  Recurring = "recurring",
  OneTime = "onetime",
}

export enum ECronJobStatus {
  Active = "active",
  Completed = "completed",
  Cancelled = "cancelled",
}

export enum ECronFinishedReason {
  Fired = "fired",
  Unscheduled = "unscheduled",
  Overwritten = "overwritten",
  // a nagging reminder the user marked done
  Done = "done",
}

// bella: an account's Bella conversation, or the chat of an unlinked address; plain: a plain chat
// of the app, with no memory; agent: a dedicated agent's chat of the app
export enum EConversationKind {
  Bella = "bella",
  Plain = "plain",
  Agent = "agent",
}

// the icons a dedicated agent may have
export enum EAgentIcon {
  BakeryDining = "bakery_dining",
  Sell = "sell",
  FitnessCenter = "fitness_center",
  Savings = "savings",
  School = "school",
  Pets = "pets",
  MusicNote = "music_note",
  Lightbulb = "lightbulb",
  Code = "code",
  Flight = "flight",
  Science = "science",
  LocalFlorist = "local_florist",
}

// the protocol of a connector the assistant added
export enum EConnectorKind {
  Mcp = "mcp",
  Utcp = "utcp",
}

// pending_add: added, not usable until the user approves; pending_removal: removal asked, usable
// until the user approves it
export enum EConnectorStatus {
  PendingAdd = "pending_add",
  Active = "active",
  PendingRemoval = "pending_removal",
}

// awaiting_password: set up, no password saved yet; connected: the password is saved and its last
// login over IMAP and SMTP worked; login_failed: the inbox watcher's login with the saved password
// was refused, so nothing connects until the password is sent again
export enum EMailboxStatus {
  AwaitingPassword = "awaiting_password",
  Connected = "connected",
  LoginFailed = "login_failed",
}

// running until the run ends: completed with an answer, cut short with an answer its tool budget,
// context cap or a repeated tool batch forced, failed without one, cancelled by the user, or
// interrupted by a restart
export enum EResearchState {
  Running = "running",
  Completed = "completed",
  CutShort = "cut-short",
  Failed = "failed",
  Cancelled = "cancelled",
  Interrupted = "interrupted",
}

export enum EEventType {
  MessageReceived = "message.received",
  MessageAuthorized = "message.authorized",
  MessageRejected = "message.rejected",
  AuthorizationChanged = "authorization.changed",
  TurnRequested = "turn.requested",
  TurnStarted = "turn.started",
  TurnCompleted = "turn.completed",
  TurnFailed = "turn.failed",
  ReplyReady = "reply.ready",
  NoticeReady = "notice.ready",
  DeliveryReady = "delivery.ready",
  MessageSent = "message.sent",
  CronFired = "cron.fired",
  CronTaskStarted = "cron.task.started",
  CronJobScheduleRequested = "cron.job.schedule.requested",
  CronJobScheduled = "cron.job.scheduled",
  CronJobCancelRequested = "cron.job.cancel.requested",
  CronJobCancelled = "cron.job.cancelled",
  CronJobSnoozeRequested = "cron.job.snooze.requested",
  CronJobSnoozed = "cron.job.snoozed",
  CronAutomationDetached = "cron.automation.detached",
  AutomationDeleteRequested = "automation.delete.requested",
  AutomationDeleted = "automation.deleted",
  AutomationRunRequested = "automation.run.requested",
  AutomationRunCompleted = "automation.run.completed",
  AutomationPreviewRequested = "automation.preview.requested",
  AutomationPreviewed = "automation.previewed",
  AutomationSaveRequested = "automation.save.requested",
  AutomationSaved = "automation.saved",
  AutomationStatusSetRequested = "automation.status.set.requested",
  AutomationStatusChanged = "automation.status.changed",
  McpAuthConnected = "mcp.auth.connected",
  AiAuthLoginNeeded = "ai.auth.login.needed",
  AiAuthLoginCompleted = "ai.auth.login.completed",
  AiAuthLoginFailed = "ai.auth.login.failed",
  McpAuthCredentialsChanged = "mcp.auth.credentials.changed",
  McpAuthConnectRequested = "mcp.auth.connect.requested",
  McpAuthLinkCreated = "mcp.auth.link.created",
  McpAuthDisconnectRequested = "mcp.auth.disconnect.requested",
  McpAuthDisconnected = "mcp.auth.disconnected",
  McpAuthTokenSaveRequested = "mcp.auth.token.save.requested",
  McpAuthTokenSaved = "mcp.auth.token.saved",
  AiAuthLoginRequested = "ai.auth.login.requested",
  AiAuthLoginStarted = "ai.auth.login.started",
  AiAuthLogoutRequested = "ai.auth.logout.requested",
  AiAuthLoggedOut = "ai.auth.logged_out",
  AiAuthDiagnoseRequested = "ai.auth.diagnose.requested",
  AiAuthDiagnosed = "ai.auth.diagnosed",
  MemoryFactsRefreshRequested = "memory.facts.refresh.requested",
  MemoryFactsRefreshed = "memory.facts.refreshed",
  MemoryFactRememberRequested = "memory.fact.remember.requested",
  MemoryFactRemembered = "memory.fact.remembered",
  MemoryFactsForgetRequested = "memory.facts.forget.requested",
  MemoryFactsForgotten = "memory.facts.forgotten",
  SettingsUpdateRequested = "settings.update.requested",
  SettingsChanged = "settings.changed",
  CalendarSourceAddRequested = "calendar.source.add.requested",
  CalendarSourceAdded = "calendar.source.added",
  CalendarSourceRemoveRequested = "calendar.source.remove.requested",
  CalendarSourceRemoved = "calendar.source.removed",
  CalendarEventCreateRequested = "calendar.event.create.requested",
  CalendarEventCreated = "calendar.event.created",
  CalendarEventUpdateRequested = "calendar.event.update.requested",
  CalendarEventUpdated = "calendar.event.updated",
  CalendarEventDeleteRequested = "calendar.event.delete.requested",
  CalendarEventDeleted = "calendar.event.deleted",
  ConversationMessageDeleteRequested = "conversation.message.delete.requested",
  ConversationMessageDeleted = "conversation.message.deleted",
  ConversationSummariesFused = "conversation.summaries.fused",
  ConversationChanged = "conversation.changed",
  ConversationCreateRequested = "conversation.create.requested",
  ConversationCreated = "conversation.created",
  ConversationDeleteRequested = "conversation.delete.requested",
  ConversationDeleted = "conversation.deleted",
  AgentCreateRequested = "agent.create.requested",
  AgentUpdateRequested = "agent.update.requested",
  AgentUpdated = "agent.updated",
  IdentityLinkRequested = "identity.link.requested",
  IdentityLinkStarted = "identity.link.started",
  IdentityLinkSettled = "identity.link.settled",
  IdentityLinkQuiet = "identity.link.quiet",
  IdentityLinkMoved = "identity.link.moved",
  IdentityLinked = "identity.linked",
  AppDeviceRegisterRequested = "app.device.register.requested",
  AppDeviceRegistered = "app.device.registered",
  AppDeviceUnregisterRequested = "app.device.unregister.requested",
  AppDeviceUnregistered = "app.device.unregistered",
  ListsUpdateRequested = "lists.update.requested",
  ListsChanged = "lists.changed",
  ListFinished = "list.finished",
  ConnectorAddRequested = "connector.add.requested",
  ConnectorUpdateRequested = "connector.update.requested",
  ConnectorRemoveRequested = "connector.remove.requested",
  ConnectorResolveRequested = "connector.resolve.requested",
  ConnectorsChanged = "connectors.changed",
  ContactCodeCreateRequested = "contact.code.create.requested",
  ContactCodeCreated = "contact.code.created",
  ContactLinkRequested = "contact.link.requested",
  ContactUpdateRequested = "contact.update.requested",
  ContactsChanged = "contacts.changed",
  EmailMailboxSetRequested = "email.mailbox.set.requested",
  EmailAuthSaveRequested = "email.auth.save.requested",
  EmailMailboxChanged = "email.mailbox.changed",
  EmailSendRequested = "email.send.requested",
  EmailSent = "email.sent",
  EmailContactUpdateRequested = "email.contact.update.requested",
  EmailContactsChanged = "email.contacts.changed",
  EmailTaskReceived = "email.task.received",
  EmailTaskStarted = "email.task.started",
  ResearchStartRequested = "research.start.requested",
  ResearchStarted = "research.started",
  ResearchRunStarted = "research.run.started",
  ResearchCancelRequested = "research.cancel.requested",
  ResearchChanged = "research.changed",
  ServerUpdateRequested = "server.update.requested",
  ServerUpdateStepped = "server.update.stepped",
  ServerUpdateChanged = "server.update.changed",
  CommandRejected = "command.rejected",
  EventDeadLettered = "event.dead_lettered",
  AppStarted = "app.started",
  // NOTE: test types for the bus tests; real types arrive with their phase
  TestNoted = "test.noted",
  TestSecret = "test.secret",
  TestRequested = "test.requested",
}
