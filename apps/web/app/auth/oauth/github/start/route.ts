import { NextResponse } from "next/server";
import { githubBrowserCookie, githubConfiguration } from "../../../../../src/auth/github";
import { createOAuthAttempt, oauthAttemptSeconds } from "../../../../../src/auth/oauth-attempts";
import { loginReturnPath } from "../../../../../src/auth/return-path";

export async function GET(request: Request) {
  const current = new URL(request.url);
  const returnTo = loginReturnPath(current.searchParams.get("next"));

  try {
    const { client, callback, authorizationEndpoint } = githubConfiguration();
    const { state, browser } = await createOAuthAttempt("github", returnTo, "", "");
    const authorization = client.createAuthorizationURL(authorizationEndpoint, state, [
      "read:user",
      "user:email",
    ]);
    const response = NextResponse.redirect(authorization);
    response.cookies.set(githubBrowserCookie, browser, {
      httpOnly: true,
      sameSite: "lax",
      secure: callback.protocol === "https:",
      path: "/auth/oauth/github",
      maxAge: oauthAttemptSeconds,
    });
    return response;
  } catch {
    const error = new URL("/login", current);
    error.searchParams.set("next", returnTo);
    error.searchParams.set("oauth", "unavailable");
    return NextResponse.redirect(error);
  }
}
