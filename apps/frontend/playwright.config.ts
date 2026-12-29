import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e", timeout: 20000, workers: 1,
  use: { baseURL: "http://127.0.0.1:5173", screenshot: "only-on-failure", launchOptions: { executablePath: process.env.SINGUP_TEST_BROWSER, args: ["--autoplay-policy=no-user-gesture-required"] } },
  webServer: { command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort", url:"http://127.0.0.1:5173", reuseExistingServer:false },
});
