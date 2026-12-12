/** Student sign-in/out rotates the shared session cookie; the wallet AuthContext must re-read it. */
export const SESSION_CHANGED_EVENT = 'certiverify:session-changed';
export function notifySessionChanged() {
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}
