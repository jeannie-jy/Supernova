import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { githubBrowserCookie, githubConfiguration, githubProfile } from "../../../../../src/auth/github";
import { consumeOAuthAttempt } from "../../../../../src/auth/oauth-attempts";
import { resolveOAuthUser } from "../../../../../src/auth/oauth-identity";
import { startSession } from "../../../../../src/auth/session";

export async function GET(request: Request) {
  const current = new URL(request.url);
  let returnTo = "/create";

  function failure(reason: string) {
    const target = new URL("/login", current);
    target.searchParams.set("next", returnTo);
    target.searchParams.set("oauth", reason);
    return NextResponse.redirect(target);
  }

  try {
    const state = current.searchParams.get("state");
    const browser = (await cookies()).get(githubBrowserCookie)?.value;
    if (!state || !browser) return failure("invalid");

    const attempt = await consumeOAuthAttempt("github", state, browser);
    if (!attempt) return failure("invalid");
    returnTo = attempt.returnTo;
    if (current.searchParams.get("error")) return failure("cancelled");

    const code = current.searchParams.get("code");
    if (!code) return failure("invalid");

    const { client, callback, tokenEndpoint, apiOrigin } = githubConfiguration();
    const tokens = await client.validateAuthorizationCode(tokenEndpoint, code, null);
    const profile = await githubProfile(apiOrigin, tokens.accessToken());
    const userId = await resolveOAuthUser("github", profile.subject, profile);
    if (!userId) return failure("conflict");

    await startSession(userId);
    return NextResponse.redirect(new URL(returnTo, callback));
  } catch {
    return failure("invalid");
  }
}
