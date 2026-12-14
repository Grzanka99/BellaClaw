// A due nagging reminder: firing again every interval until marked done. It delivers to the chat
// conversationKey; isSnoozed hides its card until its next fire, at nextRunAt (epoch ms)
export type TReminder = {
  id: number;
  conversationKey: string;
  title: string;
  nextRunAt: number;
  isSnoozed: boolean;
};
