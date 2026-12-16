import { bool, int, obj, opt, str } from "@earendil-works/pi-schema";
import { EmailService } from "../../../email";
import { defineTool, requireChatId } from "../define-tool";
import { DEFAULT_PAGE_SIZE, formatPage, runEmailOperation } from "../email-tools";
import instructions from "./instructions.xml" with { type: "text" };

export const SSearchEmailArgs = obj({
  folder: opt(str({ minLength: 1, description: "Folder to search; defaults to INBOX" })),
  from: opt(str({ minLength: 1, description: "Part of the sender's name or address" })),
  to: opt(str({ minLength: 1, description: "Part of a recipient's name or address" })),
  subject: opt(str({ minLength: 1, description: "Part of the subject" })),
  text: opt(str({ minLength: 1, description: "Words anywhere in the headers or the body" })),
  since: opt(str({ format: "date", description: "Arrived on or after this day, YYYY-MM-DD" })),
  before: opt(str({ format: "date", description: "Arrived before this day, YYYY-MM-DD" })),
  unread: opt(bool({ description: "true: only unread mail; false: only read mail" })),
  page: opt(
    int({ minimum: 1, description: "Page to show, 1 for the newest matches; defaults to 1" }),
  ),
  pageSize: opt(
    int({ minimum: 1, description: `Mails per page; defaults to ${DEFAULT_PAGE_SIZE}` }),
  ),
});

export const searchEmail = defineTool({
  name: "search-email",
  label: "Search email",
  description:
    "Search a folder of your mailbox by sender, recipient, subject, text, date or unread, newest first.",
  schema: SSearchEmailArgs,
  instructions,
  mode: "parallel",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const { folder, page, pageSize, ...query } = args;
    const pageNumber = page ?? 1;
    const found = await runEmailOperation(() =>
      EmailService.instance.searchMail(
        ownerKey,
        folder ?? "INBOX",
        query,
        pageNumber,
        pageSize ?? DEFAULT_PAGE_SIZE,
      ),
    );

    return formatPage(found, pageNumber);
  },
});
