import { currentUser } from "./session";
import { bindOAuthIdentity } from "./oauth-identity";

export const accountSettings = "/settings/account";

export async function bindingSession(request: Request, origin: string) {
  if (request.headers.get("origin") !== origin) return undefined;
  return currentUser();
}

export async function finishOAuthBinding(provider: string, subject: string, expectedHash: string) {
  const user = await currentUser();
  if (user?.sessionHash !== expectedHash) return "session";
  return await bindOAuthIdentity(provider, subject, expectedHash) ? "linked" : "conflict";
}
