// The local consent screen calls the bridge before the business client starts.
class PrivacyChoice {
  private listener?: (accepted: boolean) => void;
  listen(listener: (accepted: boolean) => void): void { this.listener = listener; }
  stop(): void { this.listener = undefined; }
  set(accepted: boolean): void { this.listener?.(accepted); }
}
export const privacyChoice = new PrivacyChoice();
