import { ContactsService, type TContact } from "../../contacts";
import { ToolError } from "./define-tool";

// the owner's contact a reminder goes to; its targetOwnerKey is the job's scope
export async function findRecipient(
  ownerKey: string,
  match: (contact: TContact) => boolean,
): Promise<TContact> {
  const contact = (await ContactsService.instance.list(ownerKey)).find(match);

  if (contact === undefined) {
    throw new ToolError(
      "contact-not-found",
      "recipient is not one of the user's contacts; use a contact id from <contacts>, or leave recipient blank for the user's own reminder",
    );
  }

  return contact;
}
