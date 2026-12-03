import { issueClientSession } from "../services/client-session";
import { createHash } from "node:crypto";
import {
  Controller,
  Get,
  Put,
  Delete,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Query,
  Headers,
  Header,
  Req,
  Post,
} from "@nestjs/common";
import { CommandBus, QueryBus } from "@nestjs/cqrs";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
  ApiHeader,
  getSchemaPath,
  ApiExtraModels,
} from "@nestjs/swagger";
import { SetItemCommand } from "../commands/impl/set-item.command";
import { RemoveItemCommand } from "../commands/impl/remove-item.command";
import { ClearStorageCommand } from "../commands/impl/clear-storage.command";
import { GetItemQuery } from "../queries/impl/get-item.query";
import { GetAllItemsQuery } from "../queries/impl/get-all-items.query";
import { GetKeysQuery } from "../queries/impl/get-keys.query";
import { StorageItemDto } from "../dto/storage-item.dto";
import { StorageResponseDto } from "../dto/storage-response.dto";
import { ApiKeyAuth } from "../decorators/api-key-auth.decorator";
import { getUserId, getInstanceId } from "@root/modules/context/context.storage";
import { feedReader } from "../repositories/change-feed";
import { SyncStorageRepository } from "../repositories/sync-storage.repository";

@ApiExtraModels(StorageResponseDto)
@ApiTags("Sync Storage")
@Controller()
@ApiKeyAuth()
@ApiHeader({
  name: "Idempotency-Key",
  required: false,
  description:
    "Stable request ID for retrying set, remove and clear; a different payload with the same ID returns 409.",
})
export class SyncStorageController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly repository: SyncStorageRepository,
  ) {}

  @Post("client-sessions")
  @ApiOperation({
    summary:
      "Trusted backend: delegate this application key to the authenticated x-user-id and x-branch for 15 minutes",
  })
  @ApiResponse({
    status: 201,
    description:
      "Short-lived token, expiry and stable cache scope. Never call with an administrator key in browser code.",
  })
  clientSession(@Req() request: any) {
    const key = request.apiKey;
    const userId = request.headers["x-user-id"];
    const branch = request.headers["x-branch"] ?? "main";
    return {
      ...issueClientSession(key, userId, branch),
      userId,
      branch,
      cacheScope: createHash("sha256")
        .update(
          JSON.stringify([
            key.id,
            key.tenantId,
            request.access,
            key.canRead,
            key.canWrite,
            request.storageUserId,
          ]),
        )
        .digest("hex"),
    };
  }

  @Get("history/:key")
  @ApiOperation({ summary: "List up to 50 retained versions; pass the last _id as before" })
  history(@Param("key") key: string, @Query("before") before?: string) {
    return this.repository.history(getUserId(), key, before);
  }

  @Get("history/:key/:revision")
  @ApiOperation({ summary: "Preview a retained version and current revision before restore" })
  preview(@Param("key") key: string, @Param("revision") revision: string) {
    return this.repository.preview(getUserId(), key, revision);
  }

  @Post("history/:key/:revision/restore")
  @ApiOperation({ summary: "Restore a retained version; rejects stale expected revision with 409" })
  restore(
    @Param("key") key: string,
    @Param("revision") revision: string,
    @Body() body: any,
    @Headers("idempotency-key") requestId?: string,
  ) {
    return this.repository.restore(
      getUserId(),
      getInstanceId(),
      key,
      revision,
      body?.expected,
      requestId,
    );
  }

  @Get("item/:key")
  @ApiOperation({ summary: "Get a stored item by key" })
  @ApiResponse({
    status: 200,
    description: "Item retrieved successfully",
    type: StorageResponseDto,
  })
  @ApiParam({
    name: "key",
    required: true,
    description: "The key of the item to retrieve",
    type: String,
  })
  @ApiResponse({ status: 404, description: "Item not found" })
  async getItem(@Param("key") key: string): Promise<StorageResponseDto> {
    const userId = getUserId();
    const instanceId = getInstanceId();
    const query = new GetItemQuery(userId, instanceId, key);
    return await this.queryBus.execute(query);
  }

  @Put("item/:key")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Set or update an item" })
  @ApiResponse({
    status: 200,
    description: "Item stored successfully",
    type: StorageResponseDto,
  })
  @ApiParam({
    name: "key",
    required: true,
    description: "The key of the item to set or update",
    type: String,
  })
  async setItem(
    @Param("key") key: string,
    @Body() body: StorageItemDto,
    @Headers("idempotency-key") requestId?: string,
  ): Promise<StorageResponseDto> {
    const userId = getUserId();
    const instanceId = getInstanceId();
    const command = new SetItemCommand(
      userId,
      instanceId,
      key,
      body.value,
      body.metadata,
      requestId,
    );
    return await this.commandBus.execute(command);
  }

  @Delete("item/:key")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove an item" })
  @ApiResponse({
    status: 204,
    description: "Item removed successfully",
  })
  @ApiParam({
    name: "key",
    required: true,
    description: "The key of the item to remove",
    type: String,
  })
  async removeItem(
    @Param("key") key: string,
    @Headers("idempotency-key") requestId?: string,
  ): Promise<void> {
    const userId = getUserId();
    const instanceId = getInstanceId();
    const command = new RemoveItemCommand(userId, instanceId, key, requestId);
    await this.commandBus.execute(command);
  }

  @Get("changes")
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Resume a scoped cursor with up to 50 changed records and tombstones" })
  @ApiResponse({
    status: 200,
    schema: {
      oneOf: [
        {
          type: "object",
          required: ["reset"],
          properties: { reset: { type: "boolean", enum: [true] } },
        },
        {
          type: "object",
          required: ["reset", "changes", "cursor", "hasMore"],
          properties: {
            reset: { type: "boolean", enum: [false] },
            cursor: { type: "string" },
            hasMore: { type: "boolean" },
            changes: {
              type: "array",
              maxItems: 50,
              items: {
                type: "object",
                required: ["type", "key", "recordId", "version", "timestamp"],
                properties: {
                  type: { type: "string", enum: ["sync", "remove"] },
                  key: { type: "string" },
                  recordId: { type: "string" },
                  version: { type: "integer" },
                  timestamp: { type: "number" },
                  source: { type: "string", enum: ["remote"] },
                  value: {},
                  metadata: { type: "object", additionalProperties: true },
                },
              },
            },
          },
        },
      ],
    },
  })
  @ApiQuery({ name: "cursor", required: true, type: String })
  changes(@Query("cursor") cursor: string, @Req() request: any) {
    const userId = getUserId();
    return this.repository.changes(
      userId,
      feedReader(userId, request.access, request.apiKey),
      cursor,
    );
  }

  @Get("items")
  @Header("Cache-Control", "private, no-store")
  @ApiQuery({
    name: "withCursor",
    required: false,
    enum: ["1"],
    description: "Return items and a checkpoint from the same transactional snapshot",
  })
  @ApiOperation({ summary: "Get all items for a user" })
  @ApiResponse({
    status: 200,
    description: "Items with an optional continuation cursor",
    schema: {
      oneOf: [
        { type: "array", items: { $ref: getSchemaPath(StorageResponseDto) } },
        {
          type: "object",
          required: ["items", "cursor"],
          properties: {
            cursor: { type: "string" },
            items: { type: "array", items: { $ref: getSchemaPath(StorageResponseDto) } },
          },
        },
      ],
    },
  })
  @ApiQuery({
    name: "prefix",
    required: false,
    description: "Optional prefix to filter items by key",
    type: String,
  })
  async getAllItems(
    @Query("prefix") prefix?: string,
    @Req() request?: any,
    @Query("withCursor") withCursor?: string,
  ) {
    const userId = getUserId();
    const instanceId = getInstanceId();
    const query = new GetAllItemsQuery(userId, instanceId, prefix);
    const reader = feedReader(userId, request?.access, request?.apiKey);
    if (withCursor === "1") return this.repository.snapshotWithCursor(userId, reader, prefix);
    const items = (await this.queryBus.execute(query)).filter((item: StorageResponseDto) =>
      reader.permits(item.key),
    );
    return items;
  }

  @Get("keys")
  @ApiQuery({
    name: "limit",
    required: false,
    enum: ["0"],
    description: "Return an empty list to verify connectivity and credentials",
  })
  @ApiOperation({ summary: "Get all keys for a user" })
  @ApiResponse({
    status: 200,
    description: "Keys retrieved successfully",
    type: [String],
  })
  @ApiQuery({
    name: "prefix",
    required: false,
    description: "Optional prefix to filter items by key",
    type: String,
  })
  async getKeys(
    @Query("prefix") prefix?: string,
    @Req() request?: any,
    @Query("limit") limit?: string,
  ): Promise<string[]> {
    if (limit === "0") return [];
    const userId = getUserId();
    const instanceId = getInstanceId();
    const query = new GetKeysQuery(userId, instanceId, prefix);
    const keys = await this.queryBus.execute(query);
    const reader = feedReader(userId, request?.access, request?.apiKey);
    return keys.filter((key: string) => reader.permits(key));
  }

  @Delete("clear")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Clear all items for a user" })
  @ApiResponse({
    status: 204,
    description: "Storage cleared successfully",
  })
  async clear(@Headers("idempotency-key") requestId?: string): Promise<void> {
    const userId = getUserId();
    const instanceId = getInstanceId();
    const command = new ClearStorageCommand(userId, instanceId, requestId);
    await this.commandBus.execute(command);
  }
}
