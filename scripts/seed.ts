// pnpm db:seed — force-reseed the embedded store data file with demo tenants.
// Path: TECTONIC_DATA_FILE or <repo>/data/tectonic.json (see core store).
import { Store } from '../packages/core/src/store';
import { seedAll } from '../packages/core/src/seed';

const store = new Store();
const summary = seedAll(store, { force: true });
store.save();
console.log(`Seeded tenants: ${summary.tenants.join(', ')}`);
for (const [collection, count] of Object.entries(summary.counts)) {
  if (count > 0) console.log(`  ${collection}: ${count}`);
}
