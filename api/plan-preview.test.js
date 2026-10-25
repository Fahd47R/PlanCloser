import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createPlanPreviewHandler } from "./plan-preview.js";

function mockResponse() {
  return {
    headers: {},
    statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
    end() { return this; },
  };
}

const envKeys = [
  "APP_URL",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "VERCEL_ENV",
  "VERCEL_URL",
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_ANON_KEY",
];
let originalEnv;

beforeEach(() => {
  originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const [key, value] of originalEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("plan preview server rendering", () => {
  it("renders title, brand, option count, and canonical guest URL without private fields", async () => {
    process.env.VITE_SUPABASE_URL = "https://db.example.test";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "public-key";
    process.env.APP_URL = "https://plans.example.test";
    delete process.env.VERCEL_URL;
    const privateValues = {
      private_budget_max_minor: 123456,
      guest_note: "arriving late",
      edit_token_hash: "secret-hash",
    };
    const shell = '<!doctype html><html><head><title>Old</title><meta name="description" content="Old"><meta property="og:title" content="Old"><meta property="og:description" content="Old"><meta property="og:url" content="Old"><meta name="twitter:card" content="Old"><meta name="twitter:title" content="Old"><meta name="twitter:description" content="Old"><link rel="canonical" href="https://plans.example.test/"></head><body><div id="root"></div></body></html>';
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      title: "Friday & Friends",
      options: [{}, {}, {}, {}, {}],
      privateValues,
    })));
    const handler = createPlanPreviewHandler({ fetchImpl: fetchMock, readShell: async () => shell });
    const request = { method: "GET", query: { token: "a".repeat(48) } };
    const response = mockResponse();

    await handler(request, response);

    expect(response.statusCode).toBe(200);
    expect(response.headers["Content-Type"]).toContain("text/html");
    expect(response.body).toContain("Friday &amp; Friends | PlanCloser");
    expect(response.body).toContain("5 plan options");
    expect(response.body).toContain("https://plans.example.test/p/" + "a".repeat(48));
    expect(response.body).toContain('<meta name="twitter:card" content="summary" />');
    expect(response.body).toContain('<meta property="og:image" content="https://plans.example.test/assets/plancloser-mark.webp" />');
    expect(response.body).toContain('<meta name="twitter:image" content="https://plans.example.test/assets/plancloser-mark.webp" />');
    expect(response.body).toContain('<meta name="twitter:title" content="Friday &amp; Friends | PlanCloser" />');
    expect(response.body).not.toContain("123456");
    expect(response.body).not.toContain("arriving late");
    expect(response.body).not.toContain("secret-hash");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed guest tokens before making network requests", async () => {
    const fetchMock = vi.fn();
    const handler = createPlanPreviewHandler({ fetchImpl: fetchMock, readShell: async () => "" });
    const response = mockResponse();
    await handler({ method: "GET", query: { token: "short" } }, response);
    expect(response.statusCode).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the deployment origin for preview metadata and never falls back to production", async () => {
    process.env.VITE_SUPABASE_URL = "https://staging-project.example.test";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "staging-publishable-key";
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "plancloser-preview.example.vercel.app";
    process.env.APP_URL = "https://plancloser.vercel.app";
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      title: "Preview plan",
      options: [{}],
    })));
    const shell = '<html><head><title>Old</title><meta property="og:url" content="Old"><link rel="canonical" href="Old"></head><body></body></html>';
    const handler = createPlanPreviewHandler({ fetchImpl: fetchMock, readShell: async () => shell });
    const response = mockResponse();

    await handler({ method: "GET", query: { token: "b".repeat(48) } }, response);

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain("https://plancloser-preview.example.vercel.app/p/" + "b".repeat(48));
    expect(response.body).not.toContain("https://plancloser.vercel.app");
  });

  it("fails closed instead of using the production canonical URL when a preview origin is missing", async () => {
    process.env.VITE_SUPABASE_URL = "https://staging-project.example.test";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "staging-publishable-key";
    process.env.VERCEL_ENV = "preview";
    delete process.env.VERCEL_URL;
    process.env.APP_URL = "https://plancloser.vercel.app";
    const fetchMock = vi.fn();
    const handler = createPlanPreviewHandler({ fetchImpl: fetchMock, readShell: async () => "" });
    const response = mockResponse();

    await handler({ method: "GET", query: { token: "c".repeat(48) } }, response);

    expect(response.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("routes known link unfurlers to metadata rendering and human guests to the static SPA", () => {
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    const routes = config.rewrites.filter((route) => route.source === "/p/:token");
    expect(routes).toHaveLength(2);
    expect(routes[0].has[0].key.toLowerCase()).toBe("user-agent");
    expect(routes[0].has[0].value.re).toMatch(/facebookexternalhit|whatsapp|slackbot|twitterbot/i);
    expect(routes[0].destination).toBe("/api/plan-preview?token=:token");
    expect(routes[1].destination).toBe("/index.html");
  });
});
