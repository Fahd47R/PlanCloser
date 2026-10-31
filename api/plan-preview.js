import { readFile } from "node:fs/promises";

const APP_URL = "https://plancloser.vercel.app";
const APP_SHELL_PATH = new URL("../dist/index.html", import.meta.url);

function getCanonicalOrigin() {
  const deploymentOrigin = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null;
  if (process.env.VERCEL_ENV === "preview") return deploymentOrigin;
  return process.env.APP_URL || deploymentOrigin || APP_URL;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function setMeta(html, attribute, name, content) {
  const escaped = escapeHtml(content);
  const matcher = new RegExp(`<meta\\s+${attribute}=["']${name}["'][^>]*>`, "i");
  const tag = `<meta ${attribute}="${name}" content="${escaped}" />`;
  return matcher.test(html) ? html.replace(matcher, tag) : html.replace("</head>", `  ${tag}\n  </head>`);
}

export function createPlanPreviewHandler({ fetchImpl = fetch, readShell = () => readFile(APP_SHELL_PATH, "utf8") } = {}) {
 return async function handler(request, response) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    return response.status(405).end();
  }
  const token = typeof request.query?.token === "string" ? request.query.token : "";
  if (!/^[a-f0-9]{48,256}$/i.test(token)) return response.status(404).end();

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
    || process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !publicKey) return response.status(503).send("Preview unavailable");
  const canonicalOrigin = getCanonicalOrigin();
  if (!canonicalOrigin) return response.status(503).send("Preview unavailable");

  try {
    const planResult = await fetchImpl(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/get_public_plan`, {
      method: "POST",
      headers: { apikey: publicKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_public_token: token }),
      signal: AbortSignal.timeout(4000),
    });
    if (!planResult.ok) throw new Error("plan_lookup_failed");
    const plan = await planResult.json();
    if (!plan || typeof plan.title !== "string" || !Array.isArray(plan.options)) {
      return response.status(404).end();
    }
    const inviteUrl = `${canonicalOrigin.replace(/\/$/, "")}/p/${token}`;
    const title = `${plan.title} | PlanCloser`;
    const description = `Vote on ${plan.options.length} plan options with PlanCloser. Help the group choose what works.`;
    let html = await readShell();
    html = html.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(title)}</title>`);
    html = setMeta(html, "name", "description", description);
    html = setMeta(html, "property", "og:title", title);
    html = setMeta(html, "property", "og:description", description);
    html = setMeta(html, "property", "og:url", inviteUrl);
    html = setMeta(html, "property", "og:image", `${canonicalOrigin.replace(/\/$/, "")}/assets/plancloser-mark.webp`);
    html = setMeta(html, "property", "og:image:alt", "PlanCloser");
    html = setMeta(html, "name", "twitter:card", "summary");
    html = setMeta(html, "name", "twitter:title", title);
    html = setMeta(html, "name", "twitter:description", description);
    html = setMeta(html, "name", "twitter:image", `${canonicalOrigin.replace(/\/$/, "")}/assets/plancloser-mark.webp`);
    html = html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${escapeHtml(inviteUrl)}" />`);
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=60");
    response.setHeader("X-Content-Type-Options", "nosniff");
    return response.status(200).send(request.method === "HEAD" ? undefined : html);
  } catch {
    return response.status(503).send("Preview temporarily unavailable");
  }
 };
}

export default createPlanPreviewHandler();
