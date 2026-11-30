/**
 * Gives a chapter its own workshop admin secret.
 *
 *   npm run workshop:secret -- --list            who has one
 *   npm run workshop:secret -- crewe             generates one and prints it
 *
 * The secret is printed ONCE and never stored: only its sha256 goes in the
 * database. If it is lost, generate another -- there is nothing to recover,
 * which is the point.
 *
 * Setting one for this deployment's own chapter also retires the shared
 * WORKSHOP_ADMIN_SECRET for it, since a chapter with its own secret stops
 * falling back to the environment.
 */
import { randomBytes } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "../src/db";
import { chapters } from "../src/db/schema";
import { chapterWorkshopHost } from "../src/lib/chapter-host";
import { setWorkshopAdminSecret } from "../src/lib/workshop/admin";

const argv = process.argv.slice(2);
const LIST = argv.includes("--list");
const slug = argv.find((arg) => !arg.startsWith("--"));

/** Base58-ish: no look-alike characters, because this gets read aloud. */
function generateSecret(): string {
  const alphabet = "abcdefghijkmnopqrstuvwxyz23456789";
  const bytes = randomBytes(24);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

async function main() {
  if (LIST || !slug) {
    const rows = await db
      .select({
        name: chapters.name,
        slug: chapters.slug,
        hash: chapters.workshopAdminSecretHash,
      })
      .from(chapters)
      .orderBy(asc(chapters.name));

    console.log("Chapters:");
    for (const row of rows) {
      console.log(
        `  ${row.name} (${row.slug}) — ${
          row.hash ? "has its own secret" : "falling back to WORKSHOP_ADMIN_SECRET"
        }`,
      );
    }
    if (!slug) console.log("\nPass a slug to give one its own secret.");
    return;
  }

  const chapter = await db.query.chapters.findFirst({
    where: eq(chapters.slug, slug),
  });
  if (!chapter) {
    console.error(`No chapter with slug "${slug}".`);
    process.exit(1);
  }

  const secret = generateSecret();
  const stored = await setWorkshopAdminSecret(chapter.id, secret);
  if (!stored) {
    console.error("Refused: the generated secret was too short.");
    process.exit(1);
  }

  console.log(`\n${chapter.name}'s workshop admin link:\n`);
  console.log(`  https://${chapterWorkshopHost(chapter.slug)}/admin/${secret}\n`);
  console.log("Shown once. Only its hash is stored, so it cannot be looked up");
  console.log("again — run this command for a new one if it is lost.");
  if (chapter.workshopAdminSecretHash) {
    console.log("\nThe previous secret for this chapter has stopped working.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
