// Manual run of the second-supplier logic (see src/lib/sync/fallback-stock.ts).
//   npx tsx --env-file=.env scripts/sync-fallback-stock.ts           dry run
//   npx tsx --env-file=.env scripts/sync-fallback-stock.ts --apply   write
import { applyFallbackStock } from "../src/lib/sync/fallback-stock";

async function main() {
  const r = await applyFallbackStock(!process.argv.includes("--apply"));
  console.log({ sources: r.sources, activated: r.activated.length, refreshed: r.refreshed, cleared: r.cleared.length, tooCheap: r.tooCheap.length });
  console.log(r.activated.map((a) => `${a.code} → ${a.source} (${a.stock} ks) ${a.name.slice(0, 55)}`).join("\n"));
  if (r.tooCheap.length) console.log("too cheap:", r.tooCheap);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => process.exit(0));
