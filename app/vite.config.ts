import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

export default defineConfig({
  plugins: [react(), nodePolyfills({ include: ["buffer", "crypto", "stream", "util"] })],
  // приложение импортирует общие модули из ../scripts, IDL из ../target и адреса из ../deployed
  server: { fs: { allow: [".."] } },
  // общие модули из ../scripts должны использовать те же копии библиотек, что и приложение
  resolve: {
    dedupe: ["@solana/web3.js", "@solana/spl-token", "@anchor-lang/core", "@raydium-io/raydium-sdk-v2", "bn.js", "buffer"],
  },
});
