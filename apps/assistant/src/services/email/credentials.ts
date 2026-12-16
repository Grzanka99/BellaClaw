import { AsyncQueue, repositoryPath, type TOption } from "@bellaclaw/shared";
import { z } from "zod";
import { writeJsonAtomically } from "../../lib/atomic-json";

// mailbox id -> password
const SStoredPasswords = z.record(z.string(), z.string());

type TStoredPasswords = z.infer<typeof SStoredPasswords>;

// the passwords of Bella's mailboxes, keyed by the mailbox row's id: a replaced mailbox's password
// no longer matches any row, and a mailbox moved to an account keeps its password
export class EmailCredentialStore {
  private queue = new AsyncQueue();

  // the mailbox's password, if one is saved
  public read(mailboxId: string): Promise<TOption<string>> {
    return this.queue.enqueue(async () => (await this.readAll())[mailboxId]);
  }

  public save(mailboxId: string, password: string): Promise<void> {
    return this.queue.enqueue(async () => {
      const passwords = await this.readAll();
      passwords[mailboxId] = password;
      await writeJsonAtomically(this.path(), passwords);
    });
  }

  public delete(mailboxId: string): Promise<void> {
    return this.queue.enqueue(async () => {
      const passwords = await this.readAll();

      if (passwords[mailboxId] === undefined) {
        return;
      }

      delete passwords[mailboxId];
      await writeJsonAtomically(this.path(), passwords);
    });
  }

  private async readAll(): Promise<TStoredPasswords> {
    const path = this.path();
    const file = Bun.file(path);

    if (!(await file.exists())) {
      return {};
    }

    const parsed = SStoredPasswords.safeParse(await file.json());

    if (!parsed.success) {
      throw new Error(`Invalid email credentials file: ${path}`);
    }

    return parsed.data;
  }

  private path(): string {
    const configuredPath = Bun.env.BELLACLAW_EMAIL_CREDENTIALS_PATH?.trim();

    if (configuredPath !== undefined && configuredPath.length > 0) {
      return repositoryPath(configuredPath);
    }

    return repositoryPath(".secrets/email-credentials.json");
  }
}
