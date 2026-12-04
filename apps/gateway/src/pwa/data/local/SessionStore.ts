import type { TOption } from "@bellaclaw/shared";
import type { TSession } from "../../model/Account";
import { MutableState } from "../State";

// Who is signed in, in memory only: the session itself is the HttpOnly cookie, and GET /api/me
// tells who it belongs to when the app starts. isKnown turns true once the server said whether a
// session exists.
export class SessionStore {
  readonly session = new MutableState<TOption<TSession>>(undefined);
  readonly isKnown = new MutableState(false);

  save(session: TSession) {
    this.session.value = session;
    this.isKnown.value = true;
  }

  // the server said there is no session
  none() {
    this.session.value = undefined;
    this.isKnown.value = true;
  }

  // ends session, if it is still the session
  end(session: TSession) {
    if (this.session.value === session) {
      this.session.value = undefined;
    }
  }
}
