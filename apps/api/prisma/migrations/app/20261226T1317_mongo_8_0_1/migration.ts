#!/usr/bin/env -S bun
import type { Contract as End } from '../../snapshots/5ec0bce6e40ae8ee2ced546fbcf5521be9b3e4f4e589b3c3652e4d3adb98f86e/contract';
import endContract from '../../snapshots/5ec0bce6e40ae8ee2ced546fbcf5521be9b3e4f4e589b3c3652e4d3adb98f86e/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ecee63166725467bfcf90ba55b61d27cd47da9636d735020a2d3226e5bbc8837/contract';
import startContract from '../../snapshots/ecee63166725467bfcf90ba55b61d27cd47da9636d735020a2d3226e5bbc8837/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-mongo/migration';

class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [];
  }
}

export default M;
MigrationCLI.run(import.meta.url, M);
