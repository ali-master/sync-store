#!/usr/bin/env -S bun
import type { Contract as Start } from '../../snapshots/c36660d868e691a6ec8edec79a7531b83ada427ff2bbc3ef80f12bf8352b668b/contract';
import startContract from '../../snapshots/c36660d868e691a6ec8edec79a7531b83ada427ff2bbc3ef80f12bf8352b668b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ecee63166725467bfcf90ba55b61d27cd47da9636d735020a2d3226e5bbc8837/contract';
import endContract from '../../snapshots/ecee63166725467bfcf90ba55b61d27cd47da9636d735020a2d3226e5bbc8837/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, createIndex } from '@prisma/orm-mongo/target/migration';

class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      createIndex(
        'sync_storage_items',
        [
          { direction: 1, field: 'userId' },
          { direction: 1, field: 'isDeleted' },
          { direction: 1, field: 'key' },
        ],
        {},
      ),
    ];
  }
}

export default M;
MigrationCLI.run(import.meta.url, M);
