// A due nagging reminder: fired at firstFiredAt and firing again every interval until marked done.
// It delivers to the chat conversationKey; isSnoozed hides its card until its next fire, at
// nextRunAt. Times in epoch ms
export type TReminder = {
  id: number;
  conversationKey: string;
  title: string;
  nextRunAt: number;
  firstFiredAt: number;
  isSnoozed: boolean;
};
