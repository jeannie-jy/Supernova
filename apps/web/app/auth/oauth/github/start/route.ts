import { NextResponse } from "next/server";
import { githubBrowserCookie, githubConfiguration } from "../../../../../src/auth/github";
import { createOAuthAttempt, oauthAttemptSeconds } from "../../../../../src/auth/oauth-attempts";
import { loginReturnPath } from "../../../../../src/auth/return-path";
import { accountSettings, bindingSession } from "../../../../../src/auth/oauth-binding";

export async function GET(request: Request) {
  return startAuthorization(request);
}

export async function POST(request: Request) {
  try {
    const session = await bindingSession(request, githubConfiguration().callback.origin);
    if (!session) return new NextResponse(null, { status: 403 });
    return startAuthorization(request, session.sessionHash);
  } catch {
    return new NextResponse(null, { status: 503 });
  }
}

async function startAuthorization(request: Request, bindingSessionHash?: string) {
  const current = new URL(request.url);
  const returnTo = bindingSessionHash ? accountSettings : loginReturnPath(current.searchParams.get("next"));

  try {
    const { client, callback, authorizationEndpoint } = githubConfiguration();
    const { state, browser } = await createOAuthAttempt("github", returnTo, "", "", bindingSessionHash);
    const authorization = client.createAuthorizationURL(authorizationEndpoint, state, [
      "read:user",
      "user:email",
    ]);
    const response = NextResponse.redirect(authorization, 303);
    response.cookies.set(githubBrowserCookie, browser, {
      httpOnly: true,
      sameSite: "lax",
      secure: callback.protocol === "https:",
      path: "/auth/oauth/github",
      maxAge: oauthAttemptSeconds,
    });
    return response;
  } catch {
    const error = new URL(bindingSessionHash ? accountSettings : "/login", current);
    error.searchParams.set("next", returnTo);
    error.searchParams.set("oauth", bindingSessionHash ? "invalid" : "unavailable");
    return NextResponse.redirect(error, 303);
  }
}
