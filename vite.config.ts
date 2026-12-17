import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { fileURLToPath } from "node:url";

// Builds the card view into one self-contained HTML file the server serves as a ui:// resource.
export default defineConfig({
  root: "src/view",
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: "../../dist/view",
    emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL("./src/view/card.html", import.meta.url)) },
  },
});
