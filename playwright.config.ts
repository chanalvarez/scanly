import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  timeout: 90_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3100", trace: "off", ...devices["Pixel 5"] },
  // Needs the local stack running first: e2e/stack.sh up
  webServer: {
    command: "e2e/build-and-serve.sh",
    url: "http://localhost:3100/login",
    timeout: 240_000,
    reuseExistingServer: true,
  },
});
