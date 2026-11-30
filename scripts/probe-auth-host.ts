/**
 * Prints where the signed-in pages live, for the current environment.
 *
 * Exists so the host suite can check BOTH sides of
 * NEXT_PUBLIC_AUTH_ON_PLATFORM_DOMAIN. The flag is read when the module
 * loads, so the only honest way to test the other side of it is a second
 * process with a different environment.
 */
import {
  AUTH_ON_PLATFORM_DOMAIN,
  platformHost,
  siteAppHost,
} from "../src/lib/chapter-host";

console.log(
  JSON.stringify({
    moved: AUTH_ON_PLATFORM_DOMAIN,
    app: siteAppHost(),
    platform: platformHost(),
  }),
);
