// Generates public/sitemap.xml from the site's own route data so it never
// drifts from what's actually deployed. Run as part of the build (see
// package.json "build" script) — output lands in public/ before Vite copies
// public/ into the final asset output.
//
// Product slugs come from Supabase directly rather than catalog.ts's static
// `listings` array: that array is leftover sample/seed data from before the
// catalog moved to Supabase, never rendered by the app, and had drifted
// completely from the live inventory — every /equipment/<slug> URL it
// produced 404'd, and they were the only equipment pages in the sitemap at
// all (the app's real ~140 live products weren't in it).
import { execFileSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { categories, guides, locations, solutions } from "@/data/catalog";
import { blogPosts, isPostIndexable } from "@/data/blog";
import { SITE_URL } from "@/lib/seo";
import {
  classifyProduct,
  departments,
  isNoindexProduct,
  isNoindexType,
  noindexBrandSlugs,
  unbrandedSlugs,
} from "@/lib/taxonomy";

type ProductRow = {
  slug: string;
  updated_at: string | null;
  title: string;
  category: string;
  subcategory: string;
  muscle_group: string;
  brand_slug: string;
};

async function fetchProducts(): Promise<ProductRow[]> {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) {
    console.error("Missing Supabase env vars — sitemap will omit product pages.");
    return [];
  }
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase
    .from("products")
    .select("slug, updated_at, title, category, subcategory, muscle_group, brand_slug");
  if (error || !data) {
    console.error("Failed to fetch product slugs for sitemap:", error?.message);
    return [];
  }
  return data as ProductRow[];
}

const repoRoot = resolve(import.meta.dirname, "..");
const routeFiles = readdirSync(resolve(repoRoot, "src", "routes"));

// Last commit date of a file, used as <lastmod> for pages whose content lives
// in source rather than the database. Returns null when git history isn't
// available (e.g. a build from a tarball), in which case lastmod is omitted
// rather than faked — Google ignores lastmod on sites where it's unreliable.
const gitDateCache = new Map<string, Date | null>();
function gitDate(file: string): Date | null {
  if (!gitDateCache.has(file)) {
    let date: Date | null = null;
    try {
      const out = execFileSync("git", ["log", "-1", "--format=%cI", "--", file], {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (out) date = new Date(out);
    } catch {
      // git missing or not a repo — leave null.
    }
    gitDateCache.set(file, date);
  }
  return gitDateCache.get(file) ?? null;
}

// Maps a URL path to the route file that renders it: exact match (about.tsx),
// then index route (blog.index.tsx), then the parent's dynamic route
// (brands.$slug.tsx).
function routeFileFor(path: string): string | null {
  const base = path === "/" ? "index" : path.slice(1).replace(/\//g, ".");
  for (const candidate of [`${base}.index.tsx`, `${base}.tsx`]) {
    if (routeFiles.includes(candidate)) return `src/routes/${candidate}`;
  }
  const parent = base.slice(0, base.lastIndexOf("."));
  const dynamic = parent && routeFiles.find((f) => f.startsWith(`${parent}.$`));
  return dynamic ? `src/routes/${dynamic}` : null;
}

function latest(...dates: (Date | null | undefined)[]): Date | null {
  let max: Date | null = null;
  for (const d of dates) if (d && !Number.isNaN(d.getTime()) && (!max || d > max)) max = d;
  return max;
}

const staticPaths = [
  "/",
  "/shop-equipment",
  "/used-gym-equipment",
  "/commercial-gym-equipment",
  "/home-gym-equipment",
  "/cardio-equipment",
  "/strength-equipment",
  "/free-weights",
  "/gym-accessories",
  "/brands",
  "/blog",
  "/fitness-equipment-guide",
  "/used-gym-equipment-prices",
  "/tools",
  "/tools/home-gym-cost-calculator",
  "/tools/gym-space-calculator",
  "/tools/plate-calculator",
  "/tools/one-rep-max-calculator",
  "/sell-your-equipment",
  "/about",
  "/reviews",
  "/faq",
  "/contact",
  "/privacy-policy",
  "/terms-and-conditions",
  "/returns-and-refunds",
  "/shipping-information",
];

// Categories that also have /ca and /uk international variants — everything
// else (brands, blog, guides, locations, legal pages) stays US-only, so
// there's nothing to cross-reference with hreflang for those.
const internationalCategorySlugs = [
  "cardio-equipment",
  "strength-equipment",
  "home-gym-equipment",
  "free-weights",
  "gym-accessories",
  "commercial-gym-equipment",
];

async function main() {
  const paths = new Set<string>(staticPaths);

  for (const c of categories) paths.add(`/${c.slug}`);
  for (const g of guides) paths.add(`/fitness-equipment-guide/${g.slug}`);
  for (const l of locations) paths.add(`/gym-equipment-for-sale/${l.slug}`);
  for (const s of solutions) paths.add(`/commercial-gym-equipment/${s.slug}`);
  // Bulk-published posts are noindex (see isPostIndexable) — keep them out.
  for (const p of blogPosts) if (isPostIndexable(p)) paths.add(`/blog/${p.slug}`);

  const products = await fetchProducts();
  // Research peptides are noindex (see isNoindexProduct) — keep them out.
  for (const p of products) {
    const c = classifyProduct({
      title: p.title,
      category: p.category,
      subcategory: p.subcategory,
      muscleGroup: p.muscle_group,
    });
    const noindex = isNoindexProduct({
      department: c.department,
      typeSlug: c.type,
      brandSlug: p.brand_slug,
    });
    if (!noindex) paths.add(`/equipment/${p.slug}`);
  }

  // Brand pages: every brand with live stock (out-of-stock ones are noindex).
  const stockedBrands = new Set(
    products
      .map((p) => p.brand_slug)
      .filter((slug) => !unbrandedSlugs.has(slug) && !noindexBrandSlugs.has(slug)),
  );
  for (const slug of stockedBrands) paths.add(`/brands/${slug}`);

  // Equipment-type pages (/strength-equipment/chest-machines…) — only types
  // with stock; empty ones render noindex.
  const stockedTypes = new Set(
    products.map((p) => {
      const c = classifyProduct({
        title: p.title,
        category: p.category,
        subcategory: p.subcategory,
        muscleGroup: p.muscle_group,
      });
      return `/${c.department}/${c.type}`;
    }),
  );
  const typePaths = departments.flatMap((d) =>
    d.types
      .filter((t) => !isNoindexType(d.slug, t.slug))
      .map((t) => `/${d.slug}/${t.slug}`)
      .filter((path) => stockedTypes.has(path)),
  );
  for (const path of typePaths) paths.add(path);

  // International (Canada/UK) pages: home, browse, and the shared categories.
  const internationalPaths = new Set<string>();
  for (const prefix of ["/ca", "/uk"]) {
    internationalPaths.add(prefix);
    internationalPaths.add(`${prefix}/shop-equipment`);
    for (const slug of internationalCategorySlugs) internationalPaths.add(`${prefix}/${slug}`);
    for (const path of typePaths) internationalPaths.add(`${prefix}${path}`);
  }
  for (const p of internationalPaths) paths.add(p);

  // hreflang alternates for every path that has US/CA/UK counterparts.
  const hreflangGroups = new Map<string, Record<"en-US" | "en-CA" | "en-GB", string>>();
  const addGroup = (usPath: string) => {
    hreflangGroups.set(usPath, {
      "en-US": usPath,
      "en-CA": usPath === "/" ? "/ca" : `/ca${usPath}`,
      "en-GB": usPath === "/" ? "/uk" : `/uk${usPath}`,
    });
  };
  addGroup("/");
  addGroup("/shop-equipment");
  for (const slug of internationalCategorySlugs) addGroup(`/${slug}`);
  for (const path of typePaths) addGroup(path);
  const usPathToGroup = new Map<string, Record<"en-US" | "en-CA" | "en-GB", string>>();
  for (const group of hreflangGroups.values()) {
    for (const path of Object.values(group)) usPathToGroup.set(path, group);
  }

  const urls = [...paths].sort();

  // <lastmod> per URL. Products use their DB updated_at and blog posts their
  // publishedAt. Listing pages (home, shop, categories and their CA/UK
  // variants) also move whenever inventory changes. Everything else uses the
  // last commit to its route file, plus catalog.ts for data-driven pages.
  const productDates = new Map(
    products.map((p) => [p.slug, p.updated_at ? new Date(p.updated_at) : null]),
  );
  const latestProductDate = latest(...productDates.values());
  const postDates = new Map(blogPosts.map((p) => [p.slug, new Date(p.publishedAt)]));
  const catalogDate = gitDate("src/data/catalog.ts");
  const buildTime = new Date();
  const dataDrivenPath =
    /^\/(brands|fitness-equipment-guide|gym-equipment-for-sale|commercial-gym-equipment)\/./;
  const lastmodFor = (p: string): Date | null => {
    if (p.startsWith("/equipment/")) return productDates.get(p.slice("/equipment/".length)) ?? null;
    if (p.startsWith("/blog/")) return postDates.get(p.slice("/blog/".length)) ?? null;
    const routeFile = routeFileFor(p);
    const routeDate = routeFile ? gitDate(routeFile) : null;
    if (p === "/blog") return latest(routeDate, ...postDates.values());
    if (usPathToGroup.has(p)) return latest(routeDate, catalogDate, latestProductDate);
    return dataDrivenPath.test(p) ? latest(routeDate, catalogDate) : routeDate;
  };

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls
  .map((p) => {
    const group = usPathToGroup.get(p);
    // Clamp to build time: some posts carry future publishedAt dates, and a
    // future lastmod is invalid.
    const found = lastmodFor(p);
    const date = found && found > buildTime ? buildTime : found;
    const lastmod = date ? `<lastmod>${date.toISOString()}</lastmod>` : "";
    if (!group) return `  <url><loc>${SITE_URL}${p}</loc>${lastmod}</url>`;
    const alternates = (Object.entries(group) as ["en-US" | "en-CA" | "en-GB", string][])
      .map(
        ([hreflang, path]) =>
          `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${SITE_URL}${path}" />`,
      )
      .join("\n");
    return `  <url><loc>${SITE_URL}${p}</loc>${lastmod}\n${alternates}\n  </url>`;
  })
  .join("\n")}
</urlset>
`;

  const outPath = resolve(import.meta.dirname, "..", "public", "sitemap.xml");
  writeFileSync(outPath, xml);
  console.log(`Wrote ${urls.length} URLs to ${outPath} (${products.length} live products)`);
}

main();
