import { defineConfig } from "vitest/config";

// Tests run from the repo root; vite.config.ts roots at src/view for the card build.
export default defineConfig({ root: ".", test: { include: ["test/**/*.test.ts"] } });
