// Manual run of the Palacio stock sync.
//   npx tsx --env-file=.env scripts/sync-palacio.ts           dry run
//   npx tsx --env-file=.env scripts/sync-palacio.ts --apply   write
import { syncPalacioStock } from "../src/lib/sync/palacio-stock";

async function main() {
  const r = await syncPalacioStock(!process.argv.includes("--apply"));
  console.log({ ...r, updated: r.updated.length, missing: r.missing.length });
  console.log("missing:", r.missing);
  console.log(r.updated.map((u) => `${u.code} ${u.from}->${u.to} ${u.name.slice(0, 50)}`).join("\n"));
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => process.exit(0));
