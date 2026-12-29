package one.scary.bellaclaw.data

import java.time.Instant
import one.scary.bellaclaw.data.remote.ApiClient
import one.scary.bellaclaw.data.remote.ApiResult
import one.scary.bellaclaw.data.remote.FactForgottenBody
import one.scary.bellaclaw.data.remote.FactsBody
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.Fact
import one.scary.bellaclaw.model.FactCloud
import one.scary.bellaclaw.model.FactLink
import one.scary.bellaclaw.model.Loadable

/** The facts BellaClaw remembers about the account, read fresh on each call; nothing is held. */
class FactsRepository(private val api: ApiClient) {
    /** The facts and their links, or why they could not be read. */
    suspend fun facts(): Loadable<FactCloud> = when (val result = api.getSignedIn<FactsBody>("/api/facts")) {
        is ApiResult.Success -> Loadable.Loaded(
            FactCloud(
                facts = result.value.nodes.map {
                    Fact(it.id, it.text, Instant.ofEpochMilli(it.createdAt), it.essential, it.x, it.y, it.z)
                },
                links = result.value.links.map { FactLink(it.source, it.target) },
            ),
        )
        is ApiResult.ApiError -> Loadable.Failed(AccountError.Server(result.status, result.message))
        ApiResult.NetworkFailure -> Loadable.Failed(AccountError.Network)
    }

    /**
     * Has the assistant forget the fact [id]; null once forgotten, else why not. A `404` is a fact already gone
     * (forgotten or replaced meanwhile), so it counts as forgotten. The assistant may take minutes while its memory is
     * busy, so the request waits as long as the gateway does.
     */
    suspend fun forget(id: Long): AccountError? = when (val result = api.deleteSignedInLongWait<FactForgottenBody>("/api/facts/$id")) {
        is ApiResult.Success -> null
        is ApiResult.ApiError -> if (result.status == NOT_FOUND) {
            null
        } else {
            AccountError.Server(result.status, result.message)
        }
        ApiResult.NetworkFailure -> AccountError.Network
    }

    private companion object {
        const val NOT_FOUND = 404
    }
}
