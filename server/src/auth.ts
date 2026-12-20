/**
 * @file auth.ts
 * @purpose Configure Better Auth and the audience-bound MCP OAuth provider.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import type { PrismaClient } from "./generated/client.ts";
import type { Config } from "./config.ts";
import { INTERNAL_PATHS, pairingPlugins } from "./pairing-grant.ts";

export const MCP_SCOPES = ["device:read", "content:read", "content:write", "device:refresh", "interaction:read"] as const;

/** Determine whether session and OAuth cookies require HTTPS based on explicit flags. */
export function resolveSecureCookies(config: Config): boolean {
  if (config.COOKIE_SECURE === "false") return false;
  if (config.COOKIE_SECURE === "true") return true;
  return config.ALLOW_INSECURE_HTTP !== "1" && config.ALLOW_INSECURE_DEMO !== "1";
}

/** Construct authenticated session and OAuth endpoints using Prisma's persisted schema. */
export function createAuth(database: PrismaClient, config: Config) {
  return betterAuth({
    database: prismaAdapter(database, { provider: "sqlite" }),
    secret: config.BETTER_AUTH_SECRET,
    baseURL: config.PUBLIC_BASE_URL,
    emailAndPassword: { enabled: true, disableSignUp: true },
    disabledPaths: ["/token", "/get-access-token", "/refresh-token", ...INTERNAL_PATHS],
    socialProviders: config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET ? {
      google: {
        clientId: config.GOOGLE_CLIENT_ID,
        clientSecret: config.GOOGLE_CLIENT_SECRET,
        accessType: "offline",
        prompt: "consent",
        disableSignUp: true
      }
    } : {},
    account: { encryptOAuthTokens: true, accountLinking: {
      requireLocalEmailVerified: true, allowDifferentEmails: false, trustedProviders: []
    } },
    plugins: [
      ...pairingPlugins(database, config.PUBLIC_BASE_URL),
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: new URL("/mcp", config.PUBLIC_BASE_URL).href,
        scopes: ["openid", "offline_access", ...MCP_SCOPES],
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: false,
        clientPrivileges: async ({ user }) =>
          Boolean(user && await database.member.findFirst({ where: { userId: user.id, role: "admin" } })),
        grantTypes: ["authorization_code", "refresh_token"]
      })
    ],
    advanced: { useSecureCookies: resolveSecureCookies(config) }
  });
}

export type Auth = ReturnType<typeof createAuth>;
