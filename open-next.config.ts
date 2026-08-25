import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache override: the app has no ISR/SSG pages (every route
// sits behind the auth middleware and renders per-request), so the default
// in-memory cache is enough — no R2 bucket needed for this app's size.
export default defineCloudflareConfig({});
