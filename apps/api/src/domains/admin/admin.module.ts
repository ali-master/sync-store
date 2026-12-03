import { QueuesModule } from "../queues/queues.module";
import { KvModule } from "../kv/kv.module";
import { DurableObjectsModule } from "../durable-objects/durable-objects.module";
import { ServerStorageAdminController } from "./server-storage.controller";
import { Module } from "@nestjs/common";
import { SyncStorageModule } from "../sync-storage/sync-storage.module";
import { AdminController } from "./admin.controller";
import { AdminGuard } from "./admin.guard";
import { AdminService } from "./admin.service";
import { SetupController } from "./setup.controller";
import { SetupService } from "./setup.service";
import { SettingsController } from "./settings.controller";
import { SsoController } from "./sso.controller";
import { SsoService } from "./sso.service";

@Module({
  imports: [SyncStorageModule, KvModule, DurableObjectsModule, QueuesModule],
  controllers: [
    AdminController,
    ServerStorageAdminController,
    SetupController,
    SsoController,
    SettingsController,
  ],
  providers: [AdminService, AdminGuard, SetupService, SsoService],
  exports: [AdminService],
})
export class AdminModule {}
