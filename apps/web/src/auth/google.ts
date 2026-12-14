import * as oidc from "openid-client";

export async function googleConfiguration() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error("Google OAuth configuration is missing.");
  const callback = googleCallbackURL();
  const fixture = process.env.GOOGLE_OIDC_TEST_ISSUER;
  const localApp = callback.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(callback.hostname);
  const issuer = new URL(localApp && fixture ? fixture : "https://accounts.google.com");
  const localFixture = issuer.protocol === "http:" &&
    ["localhost", "127.0.0.1", "host.docker.internal"].includes(issuer.hostname);
  if (issuer.hostname !== "accounts.google.com" && !localFixture) {
    throw new Error("Google OAuth test issuer must be local.");
  }
  return oidc.discovery(issuer, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, undefined, {
    execute: localFixture
      ? [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks]
      : [oidc.enableNonRepudiationChecks],
  });
}

export function googleCallbackURL() {
  if (!process.env.APP_ORIGIN) throw new Error("APP_ORIGIN is required for Google OAuth.");
  return new URL("/auth/oauth/google/callback", process.env.APP_ORIGIN);
}

export const googleBrowserCookie = "supernova_google_oauth";
