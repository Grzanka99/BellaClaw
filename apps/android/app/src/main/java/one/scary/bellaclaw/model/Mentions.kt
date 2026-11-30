package one.scary.bellaclaw.model

/** A contact the user can mention with "@": its [name], unique in the account, and its [aliases]. */
data class Mention(
    val name: String,
    val aliases: List<String>,
)
