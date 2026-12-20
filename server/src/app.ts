/**
 * @file app.ts
 * @purpose Compose HTTP routes, auth, admin/provider APIs, PWA shell, and the protected MCP transport.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import express from "express";
import type { Request, Response, NextFunction } from "express";
import { toNodeHandler as authHandler } from "better-auth/node";
import { toNodeHandler as mcpHandler } from "@modelcontextprotocol/node";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { ZodError } from "zod";
import { createAuth, MCP_SCOPES } from "./auth.ts";
import { createToolServer } from "./mcp-tools.ts";
import { deviceRouter } from "./device-router.ts";
import { pairingRouter } from "./pairing-router.ts";
import { adminRouter, smartthingsWebhookRouter } from "./admin-router.ts";
import { OperationError } from "./repository.ts";
import { renderLoginPage, consentPage } from "./login-pages.ts";
import { isGoogleOAuthConfigured } from "./providers/google.ts";
import type { PrismaClient } from "./generated/client.ts";
import type { Config } from "./config.ts";

export interface AppOptions {
  pwaRouter?: express.Router;
}

export function createApp(database: PrismaClient, config: Config, options?: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  const auth = createAuth(database, config);
  const resource = new URL("/mcp", config.PUBLIC_BASE_URL).href;
  const protectedMcp = requireMcpAuth(
    auth,
    async (request, claims) => {
      if (!claims.sub || typeof claims.scope !== "string") return new globalThis.Response(null, { status: 403 });
      const actor = { userId: claims.sub, scopes: new Set(claims.scope.split(" ")) };
      const handler = createMcpHandler(() => createToolServer(database, actor), {
        legacy: "reject",
        responseMode: "json",
        maxRequestBodySize: 6 * 1024 * 1024
      });
      return handler.fetch(request);
    },
    { resource, issuer: new URL("/api/auth", config.PUBLIC_BASE_URL).href, challengeScopes: MCP_SCOPES }
  );

  app.use((_request, response, next) => {
    response.set("X-Content-Type-Options", "nosniff");
    next();
  });
  app.get("/health", (_request, response) => response.json({ status: "ok" }));
  const loginPage = renderLoginPage(isGoogleOAuthConfigured(config));
  app.get("/login", (_request, response) => response.set("Cache-Control", "no-store").type("html").send(loginPage));
  app.get("/consent", (_request, response) => response.type("html").send(consentPage));
  app.all("/api/auth/{*path}", authHandler(auth));
  app.get("/.well-known/oauth-authorization-server", authHandler(auth));
  app.get("/.well-known/oauth-protected-resource/{*path}", authHandler(auth));
  app.post("/mcp", mcpHandler({ fetch: protectedMcp }));
  app.get("/pair", (_request, response) => response.redirect("/#devices"));
  app.use("/v1/pairing", pairingRouter(database, auth));
  app.use("/v1/device", deviceRouter(database));
  app.use("/v1/admin", adminRouter(database, config, auth));
  app.use("/v1/signals/smartthings", smartthingsWebhookRouter(database, config));

  if (options?.pwaRouter) {
    app.use("/", options.pwaRouter);
  }

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof OperationError) return response.status(error.status).json({ error: error.message });
    if (error instanceof RangeError) {
      return response.status(409).json({
        error: "Limite de pacote do dispositivo atingido (máximo de fotos/balões por revisão)"
      });
    }
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return response.status(400).json({ error: "Invalid request" });
    }
    console.error("Unhandled request failure", error instanceof Error ? error.name : "unknown");
    return response.status(500).json({ error: "Internal error" });
  });
  return app;
}
