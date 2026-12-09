import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: "chrome108",
    cssTarget: "chrome108"
  },
  server: {
    port: 5173,
    strictPort: false
  }
});
