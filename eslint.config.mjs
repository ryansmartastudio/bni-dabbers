import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    /**
     * One reader for chapter settings.
     *
     * There used to be two: `lib/settings.ts` and a second, independent one
     * in `lib/workshop/settings.ts`, both doing an unfiltered read and both
     * falling back to Dabbers' own name. Nothing stopped the second being
     * written, and nothing would have stopped a third. Now the table can only
     * be reached from the module that scopes it to a chapter.
     *
     * Settings are read through getChapterSettingsFor(chapterId), or
     * getSiteChapterSettings() for the marketing site's own pages.
     */
    files: ["src/**/*.ts", "src/**/*.tsx"],
    ignores: ["src/lib/settings.ts", "src/db/schema.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/db/schema",
              importNames: ["chapterSettings"],
              message:
                "Read settings through getChapterSettingsFor(chapterId), or getSiteChapterSettings() on the marketing site. Querying the table directly is how it ends up unscoped.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
