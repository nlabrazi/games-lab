import { defineSharedPlaywrightConfig } from '@nlabrazi/config-playwright'

export default defineSharedPlaywrightConfig({
  port: 3100,
  fullyParallel: true,
  mobile: true,
  useBuiltServerInCI: true,
  retries: process.env.CI ? 2 : 0,
  webServerTimeout: 60_000,
})
