import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// `vite build --mode archivo` produce un solo HTML que se puede compartir sin servidor
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: mode === "archivo" ? [viteSingleFile()] : [],
  build: { target: "es2023", outDir: mode === "archivo" ? "dist-archivo" : "dist", chunkSizeWarningLimit: 1200 },
}));
