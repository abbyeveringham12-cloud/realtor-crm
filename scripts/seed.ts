/** Creates the pipeline stages, contact groups and lead sources from brand.config.ts (and optionally a first user). Safe to re-run. */
import "dotenv/config";
import { db, schema } from "../src/db";
import { DEFAULT_STAGES } from "../src/db/default-stages";
import { contactGroups, leadSources } from "../brand.config";

async function main() {
  for (const [position, s] of DEFAULT_STAGES.entries()) {
    await db
      .insert(schema.stages)
      .values({ ...s, position })
      .onConflictDoUpdate({ target: schema.stages.hubspotStageId, set: { label: s.label, position } });
  }
  const options = [
    ...contactGroups.map((g, position) => ({ kind: "group", value: g.value, label: g.label, position })),
    ...leadSources.map((s, position) => ({ kind: "lead_source", value: s, label: s, position })),
  ];
  for (const o of options) await db.insert(schema.contactOptions).values(o).onConflictDoNothing();
  const admin = process.env.SEED_USER_EMAIL;
  if (admin) {
    await db
      .insert(schema.users)
      .values({ email: admin.toLowerCase(), name: process.env.SEED_USER_NAME ?? admin })
      .onConflictDoNothing();
  }
  console.log(`Seeded ${DEFAULT_STAGES.length} stages, ${contactGroups.length} groups and ${leadSources.length} lead sources.`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
