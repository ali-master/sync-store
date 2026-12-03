import { Module } from "@nestjs/common";
import { SyncStorageModule } from "../sync-storage/sync-storage.module";
import { KvController } from "./kv.controller";
import { KvService } from "./kv.service";

@Module({
  imports: [SyncStorageModule],
  providers: [KvService],
  controllers: [KvController],
  exports: [KvService],
})
export class KvModule {}
