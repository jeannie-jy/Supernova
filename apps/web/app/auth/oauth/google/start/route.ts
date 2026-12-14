import * as oidc from "openid-client";
import { NextResponse } from "next/server";
import { googleBrowserCookie, googleCallbackURL, googleConfiguration } from "../../../../../src/auth/google";
import { createOAuthAttempt, oauthAttemptSeconds } from "../../../../../src/auth/oauth-attempts";
import { loginReturnPath } from "../../../../../src/auth/return-path";
import { accountSettings, bindingSession } from "../../../../../src/auth/oauth-binding";

export async function GET(request: Request) {
  return startAuthorization(request);
}

export async function POST(request: Request) {
  try {
    const session = await bindingSession(request, googleCallbackURL().origin);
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
    const config = await googleConfiguration();
    const verifier = oidc.randomPKCECodeVerifier();
    const nonce = oidc.randomNonce();
    const { state, browser } = await createOAuthAttempt("google", returnTo, verifier, nonce, bindingSessionHash);
    const authorization = oidc.buildAuthorizationUrl(config, {
      redirect_uri: googleCallbackURL().href,
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    const response = NextResponse.redirect(authorization, 303);
    response.cookies.set(googleBrowserCookie, browser, {
      httpOnly: true,
      sameSite: "lax",
      secure: googleCallbackURL().protocol === "https:",
      path: "/auth/oauth/google",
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
