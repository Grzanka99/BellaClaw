import { createLogger, type TOption } from "@bellaclaw/shared";
import type { ImapFlow } from "imapflow";
import { imapClient, messageOf, type TMailboxLogin } from "./login";

// the waits before each reconnect after a connection ends or fails; the last one repeats
const RECONNECT_DELAYS_MS = [5_000, 30_000, 120_000, 300_000];

// what the watcher does with its connection: catchUp takes the inbox's new mail, loginRefused
// records that the server refused the password
export type TWatcherHandlers = {
  catchUp: (imap: ImapFlow) => Promise<void>;
  loginRefused: () => Promise<void>;
};

// the response codes (RFC 5530) of a NO to a login that says nothing about the password: a part
// of the server is down, or the account ran into a limit
const TEMPORARY_LOGIN_CODES = ["UNAVAILABLE", "LIMIT"];

// true for an IMAP login the server answered with a refusal of the login itself
// NOTE: imapflow sets authenticationFailed for every NO to a login, a temporary one as well
function isLoginRefused(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const temporary =
    "serverResponseCode" in error &&
    TEMPORARY_LOGIN_CODES.includes(String(error.serverResponseCode));

  return "authenticationFailed" in error && error.authenticationFailed === true && !temporary;
}

/**
 * One long-lived IMAP connection to a mailbox's INBOX, opened read-only, so the watcher marks
 * nothing read. Each connect catches up, and each new mail the server announces catches up again;
 * imapflow idles in between, or polls where the server has no IDLE. A dropped or failed connection
 * reconnects after a backoff; a refused login stops the watcher for good.
 */
export class MailboxWatcher {
  private logger = createLogger("EMAIL_WATCHER");
  private stopped = false;
  private imap: TOption<ImapFlow>;
  // ends the current wait: for new mail, for the connection to close, or before a reconnect
  private wake: () => void = () => undefined;
  private done: Promise<void>;

  public constructor(
    private readonly mailboxId: string,
    login: TMailboxLogin,
    handlers: TWatcherHandlers,
  ) {
    // NOTE: nothing a watcher meets may stop the assistant or another watcher
    this.done = this.run(login, handlers).catch((error) => {
      this.logger.error(`The watcher of mailbox ${mailboxId} stopped: ${messageOf(error)}`);
    });
  }

  // closes the connection and resolves once the watcher has ended
  public stop(): Promise<void> {
    this.stopped = true;
    this.imap?.close();
    this.wake();
    return this.done;
  }

  private async run(login: TMailboxLogin, handlers: TWatcherHandlers): Promise<void> {
    let failures = 0;

    while (!this.stopped) {
      const imap = imapClient(login);
      this.imap = imap;

      try {
        await this.watch(imap, handlers, () => {
          failures = 0;
        });
      } catch (error) {
        // NOTE: stop() closed the connection under the command that failed
        if (this.stopped) {
          return;
        }

        if (isLoginRefused(error)) {
          this.logger.warning(`The server refused the login of mailbox ${this.mailboxId}`);
          await handlers.loginRefused();
          return;
        }

        this.logger.warning(
          `The watcher of mailbox ${this.mailboxId} lost its connection: ${messageOf(error)}`,
        );
      } finally {
        imap.close();
      }

      if (this.stopped) {
        return;
      }

      const delay = RECONNECT_DELAYS_MS[Math.min(failures, RECONNECT_DELAYS_MS.length - 1)] ?? 0;
      failures += 1;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delay);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  }

  // returns when the connection closes; connected: the inbox is open
  private async watch(imap: ImapFlow, handlers: TWatcherHandlers, connected: () => void) {
    let pending = true;
    imap.on("exists", () => {
      pending = true;
      this.wake();
    });
    imap.on("close", () => this.wake());

    await imap.connect();
    await imap.mailboxOpen("INBOX", { readOnly: true });
    connected();

    while (!this.stopped && imap.usable) {
      // NOTE: armed before the catch-up, so mail announced during it is caught up next
      const woken = new Promise<void>((resolve) => {
        this.wake = resolve;
      });

      if (pending) {
        pending = false;
        await handlers.catchUp(imap);
        continue;
      }

      await woken;
    }
  }
}
