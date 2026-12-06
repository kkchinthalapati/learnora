/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";

/* `base` is the piece Step 7 identified as missing and is what makes the
 * path-prefix cutover possible at all.
 *
 * Without it the build emits `/assets/index-<hash>.js`, which collides with the
 * vanilla app's root and 404s once this app is served from a subpath. With it,
 * every emitted URL — scripts, CSS, the imported logo — is prefixed, and
 * `import.meta.env.BASE_URL` carries the same value into runtime code that has
 * to build absolute URLs (the router's basename, Supabase's email redirects).
 *
 * The other half of Step 7's problem, that the vanilla app is hash-routed and
 * so a rewrite can never intercept `#settings`, is not solved by a config
 * value: a prefix sidesteps it. `/app/*` and `/#settings` cannot collide,
 * because the vanilla's routes live entirely in a fragment the server never
 * sees. Cutting a route over is then a redirect the vanilla app issues, not a
 * rewrite Vercel does — see vercel.json. */
const BASE = "/app/";

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    {
      name: "dev-route-redirects",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const rawUrl = req.url || "";
          const path = rawUrl.split("?")[0];
          const query = rawUrl.includes("?") ? rawUrl.slice(rawUrl.indexOf("?")) : "";

          // Redirect /slack and /slack/* to /app/slack*
          if (path === "/slack" || path.startsWith("/slack/")) {
            res.writeHead(302, { Location: `/app${path}${query}` });
            res.end();
            return;
          }
          // Redirect root / to /app/ in dev
          if (path === "/" || path === "") {
            res.writeHead(302, { Location: `/app/${query}` });
            res.end();
            return;
          }
          next();
        });
      },
    },
  ],
  build: {
    /* "hidden" emits the .map files but omits the `//# sourceMappingURL`
       comment that points at them, so browsers never fetch them and the
       source is not linked from the shipped bundle — while the maps still
       exist for Sentry to symbolicate against.

       Without any sourcemap a production stack trace is minified frames
       (`a.b is not a function` at `index-4f2a.js:1:88213`), which satisfies
       "show stack traces" only on a technicality. Turning the maps into
       readable traces needs them uploaded to Sentry — see MONITORING.md; the
       upload needs an auth token, so it is a deploy-config step rather than
       something this file can do. */
    sourcemap: "hidden",
  },
  test: {
    /* Exclude Playwright suites under tests/. */
    exclude: [...configDefaults.exclude, "tests/**"],
    // The fork pool can hang on Windows when the suite mounts many jsdom
    // environments. Threads keep the same isolation contract while making
    // `npm test` deterministic in local and CI runs.
    pool: "threads",
    execArgv: ["--no-experimental-webstorage"],
    testTimeout: 20000,
    hookTimeout: 20000,
    maxWorkers: 4,
    projects: [
      {
        extends: true,
        test: {
          name: "node-unit",
          environment: "node",
          include: ["src/**/*.test.ts"],
          exclude: [
            ...configDefaults.exclude,
            "tests/**",
            "src/api/**/*.test.ts",
            "src/productionCsp.test.ts",
            "src/lib/aiConsent.test.ts",
            "src/lib/dataExport.test.ts",
            "src/lib/studentLevel.test.ts",
            "src/hooks/**/*.test.ts",
            "src/lib/achievements.test.ts",
            "src/lib/adaptiveSession.test.ts",
            "src/lib/analyticsEngine.test.ts",
            "src/lib/appearance.test.ts",
            "src/lib/appUpdate.test.ts",
            "src/lib/appUrl.test.ts",
            "src/lib/autoSchedule.test.ts",
            "src/lib/availability.test.ts",
            "src/lib/boardroom/context.test.ts",
            "src/lib/callStyle.test.ts",
            "src/lib/chatPrompt.test.ts",
            "src/lib/chatTranscript.test.ts",
            "src/lib/cognitiveBridge.test.ts",
            "src/lib/confusionPairs.test.ts",
            "src/lib/continuity.test.ts",
            "src/lib/cookieConsent.test.ts",
            "src/lib/flags.test.ts",
            "src/lib/grounding.test.ts",
            "src/lib/guestSessionMigration.test.ts",
            "src/lib/icsImport.test.ts",
            "src/lib/learnPosition.test.ts",
            "src/lib/lifeContext.test.ts",
            "src/lib/localSessions.test.ts",
            "src/lib/markdown.test.ts",
            "src/lib/materialProcessing.test.ts",
            "src/lib/monitoring.test.ts",
            "src/lib/noteFormats.test.ts",
            "src/lib/notifications.test.ts",
            "src/lib/officeText.test.ts",
            "src/lib/offlineCards.test.ts",
            "src/lib/offlineSync*.test.ts",
            "src/lib/onboarding.test.ts",
            "src/lib/openui/guideCache.test.ts",
            "src/lib/pdfText.test.ts",
            "src/lib/planRebalancer.test.ts",
            "src/lib/podcastStyle.test.ts",
            "src/lib/push.test.ts",
            "src/lib/quillMath.test.ts",
            "src/lib/requestErrors.test.ts",
            "src/lib/settings.test.ts",
            "src/lib/slack/**/*.test.ts",
            "src/lib/sourceExcerpt.test.ts",
            "src/lib/storage.test.ts",
            "src/lib/studentEvidence.test.ts",
            "src/lib/studyDemands.test.ts",
            "src/lib/studyImage.test.ts",
            "src/lib/timer.test.ts",
            "src/lib/uiOverrides.test.ts",
            "src/lib/userStorage.test.ts",
            "src/lib/voicePrefs.test.ts",
            "src/styles/**/*.test.ts",
            "src/views/**/*.test.ts",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          setupFiles: "./src/test/setup-node.ts",
          include: [
            "src/api/**/*.test.ts",
            "src/productionCsp.test.ts",
            "src/lib/aiConsent.test.ts",
            "src/lib/dataExport.test.ts",
            "src/lib/studentLevel.test.ts",
          ],
          exclude: [
            ...configDefaults.exclude,
            "tests/**",
            "src/api/ai*.test.ts",
            "src/api/billing.test.ts",
            "src/api/boardroom.test.ts",
            "src/api/dataAdmin.test.ts",
            "src/api/learnerContext.test.ts",
            "src/api/learningEvents.test.ts",
            "src/api/studyPackage*.test.ts",
            "src/api/studyProfile.test.ts",
            "src/api/studySessionSync.test.ts",
            "src/api/tutorMemory.test.ts",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "jsdom",
          environment: "jsdom",
          setupFiles: "./src/test/setup.ts",
          include: [
            "src/**/*.test.tsx",
            "src/api/ai*.test.ts",
            "src/api/billing.test.ts",
            "src/api/boardroom.test.ts",
            "src/api/dataAdmin.test.ts",
            "src/api/learnerContext.test.ts",
            "src/api/learningEvents.test.ts",
            "src/api/studyPackage*.test.ts",
            "src/api/studyProfile.test.ts",
            "src/api/studySessionSync.test.ts",
            "src/api/tutorMemory.test.ts",
            "src/hooks/**/*.test.ts",
            "src/lib/achievements.test.ts",
            "src/lib/adaptiveSession.test.ts",
            "src/lib/analyticsEngine.test.ts",
            "src/lib/appearance.test.ts",
            "src/lib/appUpdate.test.ts",
            "src/lib/appUrl.test.ts",
            "src/lib/autoSchedule.test.ts",
            "src/lib/availability.test.ts",
            "src/lib/boardroom/context.test.ts",
            "src/lib/callStyle.test.ts",
            "src/lib/chatPrompt.test.ts",
            "src/lib/chatTranscript.test.ts",
            "src/lib/cognitiveBridge.test.ts",
            "src/lib/confusionPairs.test.ts",
            "src/lib/continuity.test.ts",
            "src/lib/cookieConsent.test.ts",
            "src/lib/flags.test.ts",
            "src/lib/grounding.test.ts",
            "src/lib/guestSessionMigration.test.ts",
            "src/lib/icsImport.test.ts",
            "src/lib/learnPosition.test.ts",
            "src/lib/lifeContext.test.ts",
            "src/lib/localSessions.test.ts",
            "src/lib/markdown.test.ts",
            "src/lib/materialProcessing.test.ts",
            "src/lib/monitoring.test.ts",
            "src/lib/noteFormats.test.ts",
            "src/lib/notifications.test.ts",
            "src/lib/officeText.test.ts",
            "src/lib/offlineCards.test.ts",
            "src/lib/offlineSync*.test.ts",
            "src/lib/onboarding.test.ts",
            "src/lib/openui/guideCache.test.ts",
            "src/lib/pdfText.test.ts",
            "src/lib/planRebalancer.test.ts",
            "src/lib/podcastStyle.test.ts",
            "src/lib/push.test.ts",
            "src/lib/quillMath.test.ts",
            "src/lib/requestErrors.test.ts",
            "src/lib/settings.test.ts",
            "src/lib/slack/**/*.test.ts",
            "src/lib/sourceExcerpt.test.ts",
            "src/lib/storage.test.ts",
            "src/lib/studentEvidence.test.ts",
            "src/lib/studyDemands.test.ts",
            "src/lib/studyImage.test.ts",
            "src/lib/timer.test.ts",
            "src/lib/uiOverrides.test.ts",
            "src/lib/userStorage.test.ts",
            "src/lib/voicePrefs.test.ts",
            "src/styles/**/*.test.ts",
            "src/views/**/*.test.ts",
          ],
          exclude: [...configDefaults.exclude, "tests/**"],
        },
      },
    ],
  },
});
