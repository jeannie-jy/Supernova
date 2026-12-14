import * as oidc from "openid-client";
import { NextResponse } from "next/server";
import { googleBrowserCookie, googleCallbackURL, googleConfiguration } from "../../../../../src/auth/google";
import { createOAuthAttempt, oauthAttemptSeconds } from "../../../../../src/auth/oauth-attempts";
import { loginReturnPath } from "../../../../../src/auth/return-path";

export async function GET(request: Request) {
  const current = new URL(request.url);
  const returnTo = loginReturnPath(current.searchParams.get("next"));

  try {
    const config = await googleConfiguration();
    const verifier = oidc.randomPKCECodeVerifier();
    const nonce = oidc.randomNonce();
    const { state, browser } = await createOAuthAttempt("google", returnTo, verifier, nonce);
    const authorization = oidc.buildAuthorizationUrl(config, {
      redirect_uri: googleCallbackURL().href,
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    const response = NextResponse.redirect(authorization);
    response.cookies.set(googleBrowserCookie, browser, {
      httpOnly: true,
      sameSite: "lax",
      secure: googleCallbackURL().protocol === "https:",
      path: "/auth/oauth/google",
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
