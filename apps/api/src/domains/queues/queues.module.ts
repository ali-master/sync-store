import { Module } from "@nestjs/common";
import { SyncStorageModule } from "../sync-storage/sync-storage.module";
import { QueuesService } from "./queues.service";
import { QueuesController } from "./queues.controller";
@Module({
  imports: [SyncStorageModule],
  providers: [QueuesService],
  controllers: [QueuesController],
  exports: [QueuesService],
})
export class QueuesModule {}
