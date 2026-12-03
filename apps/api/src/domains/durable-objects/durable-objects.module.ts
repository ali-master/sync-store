import { Module } from "@nestjs/common";
import { SyncStorageModule } from "../sync-storage/sync-storage.module";
import { DurableObjectsController } from "./durable-objects.controller";
import { DurableObjectsService } from "./durable-objects.service";

@Module({
  imports: [SyncStorageModule],
  controllers: [DurableObjectsController],
  providers: [DurableObjectsService],
  exports: [DurableObjectsService],
})
export class DurableObjectsModule {}
