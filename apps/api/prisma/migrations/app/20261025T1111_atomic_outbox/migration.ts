#!/usr/bin/env -S bun
import type { Contract as End } from '../../snapshots/678097f627c2b9e36ca6eaa45630f7174bdda65607de7b86bbc419d8675d50ad/contract';
import endContract from '../../snapshots/678097f627c2b9e36ca6eaa45630f7174bdda65607de7b86bbc419d8675d50ad/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d5ca5bd09600aa8d4843542e58a136d830c595ca0851ad35ed6bdf7c6e073b09/contract';
import startContract from '../../snapshots/d5ca5bd09600aa8d4843542e58a136d830c595ca0851ad35ed6bdf7c6e073b09/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, collMod } from '@prisma/orm-mongo/target/migration';

class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      collMod(
        'sync_storage_items',
        {
          validator: {
            $jsonSchema: {
              additionalProperties: false,
              bsonType: 'object',
              properties: {
                _id: { bsonType: 'string' },
                compressionType: { bsonType: ['null', 'string'] },
                encryptionType: { bsonType: ['null', 'string'] },
                instanceId: { bsonType: 'string' },
                isDeleted: { bsonType: 'bool' },
                key: { bsonType: 'string' },
                lastModified: { bsonType: 'date' },
                leaseToken: { bsonType: ['null', 'string'] },
                leaseUntil: { bsonType: ['null', 'date'] },
                metadata: { bsonType: ['null', 'string'] },
                outbox: {
                  bsonType: ['object', 'array', 'string', 'double', 'int', 'long', 'bool', 'null'],
                },
                priority: { bsonType: 'int' },
                size: { bsonType: 'int' },
                tags: { bsonType: ['null', 'string'] },
                timestamp: { bsonType: 'long' },
                ttl: { bsonType: ['null', 'date'] },
                userId: { bsonType: 'string' },
                value: { bsonType: 'string' },
                version: { bsonType: 'int' },
              },
              required: [
                '_id',
                'instanceId',
                'isDeleted',
                'key',
                'lastModified',
                'priority',
                'size',
                'timestamp',
                'userId',
                'value',
                'version',
              ],
            },
          },
          validationLevel: 'strict',
          validationAction: 'error',
        },
        {
          id: 'validator.sync_storage_items.update',
          label: 'Update validator on sync_storage_items (added: leaseToken, leaseUntil, outbox)',
          operationClass: 'widening',
        },
      ),
    ];
  }
}

export default M;
MigrationCLI.run(import.meta.url, M);
