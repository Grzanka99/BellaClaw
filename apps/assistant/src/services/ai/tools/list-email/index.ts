import { int, obj, opt, str } from "@earendil-works/pi-schema";
import { EmailService } from "../../../email";
import { defineTool, requireChatId } from "../define-tool";
import { DEFAULT_PAGE_SIZE, formatPage, runEmailOperation } from "../email-tools";
import instructions from "./instructions.xml" with { type: "text" };

export const SListEmailArgs = obj({
  folder: opt(str({ minLength: 1, description: "Folder to list; defaults to INBOX" })),
  page: opt(int({ minimum: 1, description: "Page to show, 1 for the newest mail; defaults to 1" })),
  pageSize: opt(
    int({ minimum: 1, description: `Mails per page; defaults to ${DEFAULT_PAGE_SIZE}` }),
  ),
});

export const listEmail = defineTool({
  name: "list-email",
  label: "List email",
  description: "List the mail of a folder of your mailbox, newest first.",
  schema: SListEmailArgs,
  instructions,
  mode: "parallel",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const page = args.page ?? 1;
    const listed = await runEmailOperation(() =>
      EmailService.instance.listMail(
        ownerKey,
        args.folder ?? "INBOX",
        page,
        args.pageSize ?? DEFAULT_PAGE_SIZE,
      ),
    );

    return formatPage(listed, page);
  },
});
