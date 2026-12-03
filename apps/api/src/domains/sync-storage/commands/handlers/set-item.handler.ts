import { CommandHandler, ICommandHandler } from "@nestjs/cqrs";
import { Logger } from "@nestjs/common";
import { SetItemCommand } from "../impl/set-item.command";
import { SyncStorageRepository } from "../../repositories/sync-storage.repository";
import {
  ConflictResolutionService,
  ConflictResolutionStrategy,
} from "../../services/conflict-resolution.service";
import { StorageItem } from "../../entities/storage-item.entity";

@CommandHandler(SetItemCommand)
export class SetItemHandler implements ICommandHandler<SetItemCommand> {
  private readonly logger = new Logger(SetItemHandler.name);

  constructor(
    private readonly repository: SyncStorageRepository,
    private readonly conflictResolution: ConflictResolutionService,
  ) {}

  async execute(command: SetItemCommand): Promise<StorageItem> {
    return this.repository.mutate(
      command.userId,
      command.requestId,
      { type: "set", key: command.key, value: command.value, metadata: command.metadata },
      () => this.apply(command),
    );
  }

  private async apply(command: SetItemCommand): Promise<StorageItem> {
    const { userId, instanceId, key, value, metadata } = command;

    const item = await this.repository.upsert(
      {
        userId,
        instanceId,
        key,
        value,
        metadata,
        version: 1,
        timestamp: Date.now(),
        lastModified: new Date(),
      },
      (existingItem, storedValue) => this.resolve(command, existingItem, storedValue),
    );
    this.logger.debug(`Set item for user ${userId}, key ${key}, version ${item.version}`);
    return item;
  }

  private async resolve(command: SetItemCommand, existingItem: StorageItem, storedValue: string) {
    const { userId, instanceId, key, value, metadata } = command;
    const conflict = this.conflictResolution.compareStoredItem(
      { ...existingItem, value: storedValue },
      JSON.stringify(value),
      existingItem.version,
      instanceId,
    );
    if (conflict.hasConflict) {
      this.logger.warn(
        `Conflict detected for user ${userId}, key ${key}: ${conflict.conflictData.type}`,
      );
      const record = await this.conflictResolution.createConflict(
        existingItem.id || `${userId}:${key}`,
        userId,
        conflict.conflictData,
        ConflictResolutionStrategy.LAST_WRITE_WINS,
      );
      this.logger.log(`Created conflict record ${record.id}`);
    }

    const resolution = await this.conflictResolution.resolve(existingItem, {
      value,
      metadata,
      timestamp: Date.now(),
      version: existingItem.version + 1,
      instanceId,
    });
    if (resolution.needsManualResolution)
      this.logger.warn(`Manual resolution required for user ${userId}, key ${key}`);
    if (resolution.confidence && resolution.confidence < 0.5)
      this.logger.warn(
        `Low confidence resolution (${resolution.confidence}) for user ${userId}, key ${key}`,
      );

    return { value: resolution.value, metadata: resolution.metadata, timestamp: Date.now() };
  }
}
