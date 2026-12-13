package one.scary.bellaclaw.ui.settings

import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.AiModel
import one.scary.bellaclaw.model.BotIcon
import one.scary.bellaclaw.model.Effort

/** A bot's settings as the screen edits them: [model] of [providerId]. Serializable so an unsaved draft survives process death. */
data class BotDraft(
    val name: String = "",
    val icon: BotIcon = BotIcon.entries.first(),
    val providerId: String = "",
    val model: String = "",
    val effort: Effort = Effort.MEDIUM,
    val instructions: String = "",
    val description: String = "",
) : java.io.Serializable

/** The New bot screen, or the settings of a bot: [isNew] tells which. */
data class BotSettingsUiState(
    val isNew: Boolean = true,
    val isLoading: Boolean = true,
    val loadError: AccountError? = null,
    /** The bot's name as stored; empty on New bot. */
    val title: String = "",
    val draft: BotDraft = BotDraft(),
    /** The bot's place among the bots, oldest first (a new bot's comes last), which picks its colour. */
    val position: Int = 0,
    /** The account's provider's models. */
    val models: List<AiModel> = emptyList(),
    /** The efforts of the draft's model, from the catalog entry of the draft's own provider. */
    val efforts: List<Effort> = emptyList(),
    /** Name, instructions and description are filled and, for a stored bot, something changed; no request runs. */
    val canSave: Boolean = false,
    /** A create, save or delete runs. */
    val isSaving: Boolean = false,
    /** Why the server refused the last create, save or delete; the edits stay. */
    val saveError: AccountError? = null,
    /** Set once the edits are stored; the screen closes and reports back with [BotSettingsViewModel.onDoneHandled]. */
    val isSaved: Boolean = false,
    /** The new bot's chat once it is created; it opens, and the screen reports back with [BotSettingsViewModel.onDoneHandled]. */
    val createdChatId: String? = null,
    /** True once the list no longer has the bot, as after its delete; BellaClaw's chat then shows. */
    val isMissing: Boolean = false,
) {
    /** No field takes input while a request runs or after it succeeded. */
    val isEditable: Boolean
        get() = !isSaving && !isSaved && createdChatId == null
}
