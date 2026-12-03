import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { serverStorageOwner, type StoragePrincipal } from "../server-storage/access";
import { ApiKeyAuth } from "../sync-storage/decorators/api-key-auth.decorator";
import { DurableObjectsService } from "./durable-objects.service";

@ApiTags("Durable Objects")
@Controller("durable-objects/:namespace/objects")
export class DurableObjectsController {
  constructor(private readonly objects: DurableObjectsService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiKeyAuth("durable-objects:read")
  list(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Query("after") after?: string,
    @Query("limit") limit?: string,
  ) {
    return this.objects.list(serverStorageOwner(req), namespace, after, limit);
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  @ApiKeyAuth("durable-objects:read")
  get(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Param("id") id: string,
  ) {
    return this.objects.get(serverStorageOwner(req), namespace, id);
  }

  @Put(":id")
  @ApiKeyAuth("durable-objects:write")
  put(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Param("id") id: string,
    @Body() body: unknown,
    @Headers("idempotency-key") requestId?: string,
  ) {
    return this.objects.put(serverStorageOwner(req), namespace, id, body, requestId);
  }

  @Delete(":id")
  @ApiKeyAuth("durable-objects:write")
  delete(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Param("id") id: string,
    @Query("expectedVersion") version?: string,
    @Headers("idempotency-key") requestId?: string,
  ) {
    return this.objects.delete(serverStorageOwner(req), namespace, id, version, requestId);
  }
}
