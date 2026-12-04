export enum EAuthor {
  User = "user",
  Assistant = "assistant",
}

// A row of a chat's history. sentAt: epoch ms; text is empty for a message of images only
export type TMessage = {
  id: string;
  chatId: string;
  author: EAuthor;
  text: string;
  sentAt: number;
};
