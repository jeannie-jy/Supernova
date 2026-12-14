import * as oidc from "openid-client";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { googleBrowserCookie, googleCallbackURL, googleConfiguration } from "../../../../../src/auth/google";
import { consumeOAuthAttempt } from "../../../../../src/auth/oauth-attempts";
import { resolveOAuthUser } from "../../../../../src/auth/oauth-identity";
import { startSession } from "../../../../../src/auth/session";
import { accountSettings, finishOAuthBinding } from "../../../../../src/auth/oauth-binding";

export async function GET(request: Request) {
  let returnTo = "/create";
  const current = new URL(request.url);

  let binding = false;
  function failure(reason: string) {
    const target = new URL(binding ? accountSettings : "/login", current);
    target.searchParams.set("next", returnTo);
    target.searchParams.set("oauth", reason);
    return NextResponse.redirect(target);
  }

  try {
    const state = current.searchParams.get("state");
    const browser = (await cookies()).get(googleBrowserCookie)?.value;
    if (!state || !browser) return failure("invalid");

    const attempt = await consumeOAuthAttempt("google", state, browser);
    if (!attempt) return failure("invalid");
    returnTo = attempt.returnTo;
    binding = Boolean(attempt.bindingSessionHash);
    if (current.searchParams.get("error")) return failure("cancelled");

    const callback = googleCallbackURL();
    callback.search = current.search;
    const tokens = await oidc.authorizationCodeGrant(await googleConfiguration(), callback, {
      expectedState: state,
      expectedNonce: attempt.nonce,
      pkceCodeVerifier: attempt.verifier,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims?.sub) return failure("invalid");

    if (attempt.bindingSessionHash) {
      const result = await finishOAuthBinding("google", claims.sub, attempt.bindingSessionHash);
      return failure(result);
    }
    const email = claims.email_verified === true && typeof claims.email === "string"
      ? claims.email.trim().toLowerCase()
      : null;
    const userId = await resolveOAuthUser("google", claims.sub, {
      email,
      name: typeof claims.name === "string" && claims.name ? claims.name : email ?? "Google 用户",
    });
    if (!userId) return failure("conflict");
    await startSession(userId);
    return NextResponse.redirect(new URL(returnTo, callback));
  } catch {
    return failure("invalid");
  }
}
