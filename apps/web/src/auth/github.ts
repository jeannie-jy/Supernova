import { OAuth2Client } from "arctic";
import { z } from "zod";

export const githubBrowserCookie = "supernova_github_oauth";
const profileSchema = z.object({
  id: z.int().positive(),
  login: z.string().min(1),
  name: z.string().nullable().optional(),
  avatar_url: z.url().optional(),
});
const emailsSchema = z.array(z.object({
  email: z.email(),
  primary: z.boolean(),
  verified: z.boolean(),
}));

export function githubConfiguration() {
  const { APP_ORIGIN, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GITHUB_OAUTH_TEST_ORIGIN } = process.env;
  if (!APP_ORIGIN || !GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
    throw new Error("GitHub OAuth configuration is missing.");
  }

  const callback = new URL("/auth/oauth/github/callback", APP_ORIGIN);
  const localApp = callback.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(callback.hostname);
  const fixture = localApp && GITHUB_OAUTH_TEST_ORIGIN
    ? new URL(GITHUB_OAUTH_TEST_ORIGIN)
    : undefined;
  if (fixture && (
    fixture.protocol !== "http:" ||
    !["localhost", "127.0.0.1", "host.docker.internal"].includes(fixture.hostname)
  )) {
    throw new Error("GitHub OAuth test origin must be local.");
  }

  return {
    callback,
    client: new OAuth2Client(GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, callback.href),
    authorizationEndpoint: new URL("/login/oauth/authorize", fixture ?? "https://github.com").href,
    tokenEndpoint: new URL("/login/oauth/access_token", fixture ?? "https://github.com").href,
    apiOrigin: fixture ?? new URL("https://api.github.com"),
  };
}

export async function githubProfile(apiOrigin: URL, accessToken: string) {
  async function get(path: string) {
    const response = await fetch(new URL(path, apiOrigin), {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error("GitHub API request failed.");
    return response.json();
  }

  const profile = profileSchema.parse(await get("/user"));
  const emails = emailsSchema.parse(await get("/user/emails"));
  const primary = emails.find((entry) => entry.primary && entry.verified);

  return {
    subject: String(profile.id),
    email: primary?.email.trim().toLowerCase() ?? null,
    name: profile.name?.trim() || profile.login,
    avatarUrl: profile.avatar_url,
  };
}
