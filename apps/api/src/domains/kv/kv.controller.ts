import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Param,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { serverStorageOwner, type StoragePrincipal } from "../server-storage/access";
import { ApiKeyAuth } from "../sync-storage/decorators/api-key-auth.decorator";
import { KvService } from "./kv.service";
import type { KvListOptions } from "./kv.validation";

@ApiTags("KV")
@Controller("kv/:namespace/keys")
export class KvController {
  constructor(private readonly kv: KvService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @ApiKeyAuth("kv:read")
  list(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Query() query: KvListOptions,
  ) {
    return this.kv.list(serverStorageOwner(req), namespace, query);
  }

  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiKeyAuth("kv:read")
  getMany(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Body() body: unknown,
  ) {
    return this.kv.getMany(serverStorageOwner(req), namespace, body);
  }

  @Get(":key")
  @Header("Cache-Control", "private, no-store")
  @ApiKeyAuth("kv:read")
  get(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Param("key") key: string,
  ) {
    return this.kv.get(serverStorageOwner(req), namespace, key);
  }

  @Put(":key")
  @ApiKeyAuth("kv:write")
  put(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Param("key") key: string,
    @Body() body: unknown,
  ) {
    return this.kv.put(serverStorageOwner(req), namespace, key, body);
  }

  @Delete(":key")
  @ApiKeyAuth("kv:write")
  remove(
    @Req() req: StoragePrincipal,
    @Param("namespace") namespace: string,
    @Param("key") key: string,
  ) {
    return this.kv.remove(serverStorageOwner(req), namespace, key);
  }
}
