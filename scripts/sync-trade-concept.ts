// Manual run of the Trade Concept sync. Needs TC_FEED_URL in .env.
//   npx tsx --env-file=.env scripts/sync-trade-concept.ts           dry run
//   npx tsx --env-file=.env scripts/sync-trade-concept.ts --apply   write
import { syncTradeConceptStock } from "../src/lib/sync/trade-concept-stock";

async function main() {
  const r = await syncTradeConceptStock(!process.argv.includes("--apply"));
  if (!r.configured) return console.log("TC_FEED_URL is not set");
  console.log({ ...r, updated: r.updated.length, priceRaised: r.priceRaised.length });
  console.log(r.updated.slice(0, 15), r.priceRaised.slice(0, 15));
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => process.exit(0));
