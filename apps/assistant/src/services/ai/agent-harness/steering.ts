import type { TOption } from "@bellaclaw/shared";
import type { TAttachmentRef } from "../../messaging/types";

// a user message sent while the turn runs. requestId: its turn.requested event; text: what the
// model reads; refs: its images; timestamp: epoch ms it was received
export type TSteeredMessage = {
  requestId: string;
  text: string;
  refs: TAttachmentRef[];
  timestamp: number;
};

type TDeliver = (message: TSteeredMessage) => Promise<void>;

// hands the messages sent while a turn runs to its agent, one at a time and in order. Messages
// offered before the agent starts wait for it
export class TurnSteering {
  private closed = false;
  private deliver: TOption<TDeliver>;
  private attached = Promise.withResolvers<void>();
  private chain: Promise<void> = this.attached.promise;

  public get open(): boolean {
    return !this.closed;
  }

  public offer(message: TSteeredMessage): boolean {
    if (this.closed) {
      return false;
    }

    this.chain = this.chain.then(() => this.deliver?.(message));
    return true;
  }

  // the harness starts delivering; resolves once the messages offered so far are delivered
  public attach(deliver: TDeliver): Promise<void> {
    this.deliver = deliver;
    this.attached.resolve();
    return this.chain;
  }

  public close(): void {
    this.closed = true;
  }
}
