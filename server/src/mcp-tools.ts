/**
 * @file mcp-tools.ts
 * @purpose Expose fourteen family-scoped declarative MCP tools.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { PrismaClient } from "./generated/client.ts";
import { cardAnchor, contentInput } from "./content.ts";
import {
  authorizeDevice,
  createContent,
  listDevices,
  OperationError,
  publishPhoto,
  publishRevision,
  removeContent,
  setPage,
  updateContent
} from "./repository.ts";
import type { Actor } from "./repository.ts";

const identifier = z.uuid();
const deviceInput = z.object({ deviceId: identifier });
const widgetInput = deviceInput.extend({ widgetId: z.number().int().positive() });
const pageInput = deviceInput.extend({ page: z.string().min(1).max(48) });
const publishInput = deviceInput.extend({ content: contentInput });
const imageInput = deviceInput.extend({
  image: z.string().min(4).max(5_500_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  anchor: cardAnchor.optional()
});
const editInput = widgetInput.extend({ content: contentInput });
const empty = z.object({});

/** Build a fresh MCP request server with every tool constrained to its own scope and family. */
export function createToolServer(database: PrismaClient, actor: Actor): McpServer {
  const server = new McpServer({ name: "kalendar", version: "0.2.0" });
  function register<Schema extends z.ZodObject>(
    name: string,
    scope: string,
    schema: Schema,
    action: (input: z.infer<Schema>) => Promise<unknown>
  ) {
    server.registerTool(
      name,
      { description: name.replaceAll("_", " "), inputSchema: schema as z.ZodObject },
      async parameters => {
        if (!actor.scopes.has(scope)) {
          return { isError: true, content: [{ type: "text", text: "Scope required: " + scope }] };
        }
        try {
          const result = await action(schema.parse(parameters));
          return { content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch (error) {
          const message =
            error instanceof OperationError
              ? error.message
              : error instanceof z.ZodError
                ? "Invalid tool arguments"
                : "Operation failed";
          return { isError: true, content: [{ type: "text", text: message }] };
        }
      }
    );
  }
  const read = async (deviceId: string) => authorizeDevice(database, actor, deviceId);
  const write = async (deviceId: string) => authorizeDevice(database, actor, deviceId, true);
  register("list_devices", "device:read", empty, () => listDevices(database, actor));
  register("get_device_status", "device:read", deviceInput, ({ deviceId }) => read(deviceId));
  register("list_pages", "content:read", deviceInput, async ({ deviceId }) => {
    await read(deviceId);
    const pages = await database.contentWidget.findMany({ where: { deviceId }, select: { page: true }, distinct: ["page"] });
    return [...new Set(["home", ...pages.map(item => item.page)])];
  });
  register("get_current_page", "content:read", deviceInput, async ({ deviceId }) => {
    const device = await read(deviceId);
    return { page: device.currentPage };
  });
  register("set_current_page", "content:write", pageInput, async ({ deviceId, page }) => {
    await write(deviceId);
    return setPage(database, deviceId, page);
  });
  register("create_widget", "content:write", publishInput, async ({ deviceId, content }) => {
    await write(deviceId);
    return createContent(database, deviceId, content);
  });
  register("update_widget", "content:write", editInput, async ({ deviceId, widgetId, content }) => {
    await write(deviceId);
    return updateContent(database, deviceId, widgetId, content);
  });
  register("remove_widget", "content:write", widgetInput, async ({ deviceId, widgetId }) => {
    await write(deviceId);
    return removeContent(database, deviceId, widgetId);
  });
  register("publish_notification", "content:write", publishInput, async ({ deviceId, content }) => {
    await write(deviceId);
    return createContent(database, deviceId, { ...content, type: "notice", priority: true });
  });
  register("schedule_content", "content:write", publishInput, async ({ deviceId, content }) => {
    await write(deviceId);
    if (!content.validFrom) throw new OperationError(400, "validFrom is required");
    return createContent(database, deviceId, content);
  });
  register("publish_image", "content:write", imageInput, async ({ deviceId, image, anchor }) => {
    await write(deviceId);
    return publishPhoto(database, deviceId, image, anchor ?? "top-left");
  });
  register("enqueue_content", "content:write", publishInput, async ({ deviceId, content }) => {
    await write(deviceId);
    return createContent(database, deviceId, content);
  });
  register("refresh_device", "device:refresh", deviceInput, async ({ deviceId }) => {
    await write(deviceId);
    return publishRevision(database, deviceId);
  });
  register("get_widget_interactions", "interaction:read", widgetInput, async ({ deviceId, widgetId }) => {
    await read(deviceId);
    return { widgetId, count: await database.deviceEvent.count({ where: { deviceId, widgetId, kind: "interaction" } }) };
  });
  return server;
}
