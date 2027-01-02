package one.scary.bellaclaw.ui.signin

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import one.scary.bellaclaw.R
import one.scary.bellaclaw.model.AccountError
import one.scary.bellaclaw.model.LoginLinkProblem
import one.scary.bellaclaw.ui.components.InnerScreenTitle
import one.scary.bellaclaw.ui.components.label
import one.scary.bellaclaw.ui.navigation.OpenedFrom
import one.scary.bellaclaw.ui.navigation.screenOrigin
import one.scary.bellaclaw.ui.theme.BellaClawTheme

@Composable
fun SignInScreen(
    state: SignInUiState,
    onServerUrlChange: (String) -> Unit,
    onUsernameChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onSignIn: () -> Unit,
    onCodeChange: (String) -> Unit,
    onUseCode: () -> Unit,
    onCreateAccount: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Scaffold(
        modifier = modifier,
        // The first screen: its title has no Back above it.
        topBar = { InnerScreenTitle(stringResource(R.string.sign_in_title), Modifier.statusBarsPadding().padding(top = 24.dp)) },
    ) { padding ->
        SignInColumn(padding) {
            ServerUrlField(state.serverUrl, onServerUrlChange, state.error, enabled = !state.isLoading)
            UsernameField(state.username, onUsernameChange, enabled = !state.isLoading)
            SecretField(state.password, onPasswordChange, stringResource(R.string.label_password), enabled = !state.isLoading)
            RequestErrorText(state.error)
            SubmitButton(stringResource(R.string.action_sign_in), onSignIn, state.canSignIn, state.isLoading)
            TextButton(
                onClick = onCreateAccount,
                enabled = !state.isLoading,
                modifier = Modifier
                    .fillMaxWidth()
                    .screenOrigin(OpenedFrom.CREATE_ACCOUNT, CircleShape, MaterialTheme.colorScheme.background, onCreateAccount),
            ) {
                Text(stringResource(R.string.action_go_to_create_account))
            }
            HorizontalDivider()
            Text(stringResource(R.string.sign_in_with_chat), style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.sign_in_with_chat_help), style = MaterialTheme.typography.bodyMedium)
            OutlinedTextField(
                value = state.code,
                onValueChange = onCodeChange,
                label = { Text(stringResource(R.string.label_login_code)) },
                isError = state.codeProblem != null,
                supportingText = state.codeProblem?.let { { Text(stringResource(it.label)) } },
                singleLine = true,
                enabled = !state.isLoading,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedButton(onClick = onUseCode, enabled = state.canUseCode, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.action_use_code))
            }
        }
    }
}

@Preview
@Composable
private fun SignInScreenPreview() {
    BellaClawTheme {
        SignInScreen(
            state = SignInUiState(
                serverUrl = "https://bellaclaw.example.com",
                username = "ada",
                error = AccountError.Server(401, "Wrong username or password"),
                code = "bellaclaw://nope",
                codeProblem = LoginLinkProblem.NotALoginLink,
            ),
            onServerUrlChange = {},
            onUsernameChange = {},
            onPasswordChange = {},
            onSignIn = {},
            onCodeChange = {},
            onUseCode = {},
            onCreateAccount = {},
        )
    }
}
