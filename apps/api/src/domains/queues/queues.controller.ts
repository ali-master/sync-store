import { Body, Controller, Param, Post, Req } from "@nestjs/common";
import { ApiKeyAuth } from "../sync-storage/decorators/api-key-auth.decorator";
import { serverStorageOwner, type StoragePrincipal } from "../server-storage/access";
import { QueuesService } from "./queues.service";

@Controller("queues/:namespace")
export class QueuesController {
  constructor(private readonly queues: QueuesService) {}
  @Post("messages")
  @ApiKeyAuth("queue:send")
  send(@Req() req: StoragePrincipal, @Param("namespace") queue: string, @Body() input: unknown) {
    return this.queues.send(serverStorageOwner(req), queue, input);
  }
  @Post("claims")
  @ApiKeyAuth("queue:consume")
  claim(@Req() req: StoragePrincipal, @Param("namespace") queue: string, @Body() input: unknown) {
    return this.queues.claim(serverStorageOwner(req), queue, input);
  }

  @Post("messages/:id/ack")
  @ApiKeyAuth("queue:consume")
  ack(
    @Req() req: StoragePrincipal,
    @Param("namespace") queue: string,
    @Param("id") id: string,
    @Body() input: unknown,
  ) {
    return this.queues.settle(serverStorageOwner(req), queue, id, input, false);
  }
  @Post("messages/:id/retry")
  @ApiKeyAuth("queue:consume")
  retry(
    @Req() req: StoragePrincipal,
    @Param("namespace") queue: string,
    @Param("id") id: string,
    @Body() input: unknown,
  ) {
    return this.queues.settle(serverStorageOwner(req), queue, id, input, true);
  }
}
