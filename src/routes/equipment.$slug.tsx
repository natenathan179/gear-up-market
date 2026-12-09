import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { MapPin, MessageSquare, ShieldCheck, ShoppingCart, Truck } from "lucide-react";
import { toast } from "sonner";
import {
  Breadcrumbs,
  FaqList,
  ListingCard,
  SectionHeading,
  Stars,
  faqSchema,
} from "@/components/site/Bits";
import { InquiryModal } from "@/components/site/InquiryModal";
import { categoryBySlug } from "@/data/catalog";
import { departmentBySlug, isNoindexProduct, typeBySlug } from "@/lib/taxonomy";
import { productDetailQueryOptions } from "@/lib/queries";
import { useCart } from "@/lib/cart";
import { resizedImageUrl, type Product, type ProductSummary } from "@/lib/product-utils";
import { absoluteUrl, canonicalUrl, merchantReturnPolicySchema } from "@/lib/seo";
import { formatPrice } from "@/lib/region";

export const Route = createFileRoute("/equipment/$slug")({
  loader: async ({ params, context }) => {
    const detail = await context.queryClient.ensureQueryData(
      productDetailQueryOptions(params.slug),
    );
    if (!detail) throw notFound();
    return detail;
  },
  errorComponent: () => (
    <div className="mx-auto max-w-3xl px-4 py-20 text-center">
      <h1 className="font-display text-2xl font-bold">We could not load this product</h1>
      <p className="mt-3 text-sm text-muted-foreground">
        Please refresh the page, or browse all equipment.
      </p>
      <Link
        to="/shop-equipment"
        className="mt-6 inline-block bg-primary px-5 py-3 text-sm font-bold uppercase text-primary-foreground"
      >
        Shop equipment
      </Link>
    </div>
  ),
  notFoundComponent: () => (
    <div className="mx-auto max-w-3xl px-4 py-20 text-center">
      <h1 className="font-display text-2xl font-bold">Product not found</h1>
      <p className="mt-3 text-sm text-muted-foreground">
        This listing may have sold. Browse current equipment instead.
      </p>
      <Link
        to="/shop-equipment"
        className="mt-6 inline-block bg-primary px-5 py-3 text-sm font-bold uppercase text-primary-foreground"
      >
        Shop equipment
      </Link>
    </div>
  ),
  head: ({ params, loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: "Not found" }, { name: "robots", content: "noindex" }] };
    }
    const l = loaderData.listing;
    const isUsed = l.condition !== "New";
    const title = `${l.title} for Sale`;
    const where = l.city ? ` in ${l.city}, ${l.state}` : "";
    const what =
      l.category === "supplements"
        ? `${l.brand} ${l.subcategory.toLowerCase()} supplement`
        : `${l.condition.toLowerCase()} ${l.brand} ${l.model}`;
    // Sliced defensively: brand/model/city/state come from the catalog and
    // can be long enough on their own to push this past the ~160-char limit
    // search engines truncate meta descriptions at.
    const description =
      `Shop this ${what}${where} for $${l.price.toLocaleString()}. Specs, shipping and warranty details.`.slice(
        0,
        155,
      );
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { property: "og:url", content: `/equipment/${params.slug}` },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        ...(isNoindexProduct(l) ? [{ name: "robots", content: "noindex, follow" }] : []),
      ],
      links: [{ rel: "canonical", href: canonicalUrl(`/equipment/${params.slug}`) }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Product",
            name: l.title,
            image: l.images.map(absoluteUrl),
            brand: { "@type": "Brand", name: l.brand },
            model: l.model,
            description: l.description,
            itemCondition: isUsed
              ? "https://schema.org/UsedCondition"
              : "https://schema.org/NewCondition",
            offers: {
              "@type": "Offer",
              price: l.price,
              priceCurrency: "USD",
              availability: l.available
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
              seller: { "@type": "Organization", name: l.seller.name },
              // Ties this listing to the 14-day baseline described on
              // /returns-and-refunds — Google's documented way of surfacing
              // return-policy data for Merchant Center product listings.
              hasMerchantReturnPolicy: merchantReturnPolicySchema(),
            },
          }),
        },
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: (() => {
              const d = departmentBySlug(l.department);
              const t = typeBySlug(l.department, l.typeSlug);
              return [
                { name: "Home", item: "/" },
                { name: "Shop Equipment", item: "/shop-equipment" },
                ...(d ? [{ name: d.name, item: `/${d.slug}` }] : []),
                ...(d && t ? [{ name: t.name, item: `/${d.slug}/${t.slug}` }] : []),
                { name: l.title, item: `/equipment/${params.slug}` },
              ].map((crumb, i) => ({ "@type": "ListItem", position: i + 1, ...crumb }));
            })(),
          }),
        },
        ...faqSchema(productFaqs(l)),
      ],
    };
  },
  component: ListingPage,
});

function productFaqs(listing: Product) {
  return [
    {
      q: `Is this ${listing.brand} ${listing.model} suitable for commercial use?`,
      a:
        listing.usage === "Commercial"
          ? "Yes. This unit is commercial-grade and rated for continuous use in a staffed gym, studio or facility."
          : "This unit is built for home use. For a staffed gym floor, look at the commercial equipment category instead.",
    },
    { q: "How is it shipped?", a: listing.shipping },
    { q: "What warranty is included?", a: listing.warranty },
    {
      q: "Can I inspect it before buying?",
      a: `Inspections can usually be arranged with the seller in ${listing.city}, ${listing.state}. Use Enquire Now to ask.`,
    },
    {
      q: "How do I buy this item?",
      a: "Send an enquiry or add it to your cart and request a quote. We confirm availability, freight cost and payment options by email — nothing is charged online.",
    },
  ];
}

function ListingPage() {
  const { listing, related } = Route.useLoaderData() as {
    listing: Product;
    related: ProductSummary[];
  };
  const category = categoryBySlug(listing.department);
  const type = typeBySlug(listing.department, listing.typeSlug);
  const isUsed = listing.condition !== "New";
  const isSupplement = listing.category === "supplements";
  const hasLocation = Boolean(listing.city);
  const cart = useCart();
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [activeImage, setActiveImage] = useState(0);
  const faqs = productFaqs(listing);

  return (
    <>
      <Breadcrumbs
        items={[
          { label: "Shop Equipment", to: "/shop-equipment" },
          ...(category ? [{ label: category.name, to: `/${category.slug}` }] : []),
          ...(category && type
            ? [{ label: type.short, to: `/${category.slug}/${type.slug}` }]
            : []),
          { label: listing.title },
        ]}
      />

      <article className="mx-auto max-w-7xl px-4 py-10">
        <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <img
              src={resizedImageUrl(listing.images[activeImage] ?? listing.image, 1000)}
              alt={`${listing.title} – ${listing.condition.toLowerCase()} ${listing.subcategory.toLowerCase()} for sale${hasLocation ? ` in ${listing.city}, ${listing.state}` : ""}`}
              width={800}
              height={800}
              className="aspect-square w-full border border-border bg-secondary object-contain"
            />
            {listing.images.length > 1 && (
              <div className="mt-3 grid grid-cols-5 gap-2">
                {listing.images.map((src, index) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setActiveImage(index)}
                    aria-label={`View photo ${index + 1} of ${listing.title}`}
                    className={`border ${index === activeImage ? "border-primary" : "border-border"}`}
                  >
                    <img
                      src={resizedImageUrl(src, 200)}
                      alt=""
                      className="aspect-square w-full bg-secondary object-contain"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="text-xs font-bold tracking-[0.2em] text-primary uppercase">
              {listing.brand}
            </p>
            <h1 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-foreground">
              {listing.title}
              {!isSupplement && ` – ${isUsed ? "Used" : "New"} Gym Equipment`}
            </h1>
            <p className="mt-4 text-3xl font-extrabold text-primary">
              ${listing.price.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Ships to the US, Canada &amp; the UK — approx. {formatPrice(listing.price, "ca")} /{" "}
              {formatPrice(listing.price, "uk")}. Final price and shipping are confirmed in USD when
              you enquire.
            </p>

            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <Row label="Brand" value={listing.brand} />
              {listing.model && <Row label="Model" value={listing.model} />}
              <Row label="Condition" value={listing.condition} />
              <Row label="Category" value={category?.name ?? listing.category} />
              <Row label="Type" value={type?.name ?? listing.subcategory} />
              {!isSupplement && <Row label="Use" value={listing.usage} />}
              {listing.muscleGroup && <Row label="Muscle group" value={listing.muscleGroup} />}
              {listing.resistance && <Row label="Resistance" value={listing.resistance} />}
              {hasLocation && <Row label="Location" value={`${listing.city}, ${listing.state}`} />}
              <Row label="Availability" value={listing.available ? "In stock" : "Sold"} />
            </dl>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setInquiryOpen(true)}
                className="inline-flex items-center gap-2 bg-primary px-5 py-3 text-sm font-bold tracking-wide uppercase text-primary-foreground transition-colors hover:bg-primary/90"
              >
                <MessageSquare className="size-4" /> Enquire Now
              </button>
              <button
                type="button"
                onClick={() => {
                  cart.add(listing);
                  toast.success(`${listing.title} added to your cart.`);
                }}
                className="inline-flex items-center gap-2 border border-border px-5 py-3 text-sm font-bold tracking-wide uppercase transition-colors hover:bg-secondary"
              >
                <ShoppingCart className="size-4" /> Add to Cart
              </button>
              <Link
                to="/cart"
                className="inline-flex items-center gap-2 border border-border px-4 py-3 text-sm font-semibold transition-colors hover:border-primary hover:text-primary"
              >
                View cart
              </Link>
            </div>

            <div className="mt-8 border border-border p-5">
              <h2 className="font-display text-sm font-bold tracking-wide uppercase text-foreground">
                Seller Information
              </h2>
              <p className="mt-2 text-sm font-semibold">{listing.seller.name}</p>
              <p className="text-xs text-muted-foreground">
                {listing.seller.type} · Selling since {listing.seller.since}
              </p>
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Stars rating={listing.seller.rating} /> {listing.seller.rating} (
                {listing.seller.reviews} reviews)
              </div>
              {hasLocation && (
                <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <MapPin className="size-3.5" /> {listing.city}, {listing.state}
                </p>
              )}
              <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                <Truck className="size-3.5" /> {listing.shipping}
              </p>
              <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5" /> {listing.warranty}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <section>
            <SectionHeading title="Description" as="h2" />
            <p className="text-sm leading-relaxed text-muted-foreground">{listing.description}</p>
            {isSupplement ? (
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                This {listing.brand} {listing.subcategory.toLowerCase()} supplement is brand new and
                factory sealed, with the full ingredient panel and expiration date on the label.
                Orders ship nationwide within 1–2 business days with tracking, and our team confirms
                availability and delivery time for your address before you pay.
              </p>
            ) : (
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                This {listing.condition.toLowerCase()} {listing.brand} {listing.model} is listed in{" "}
                {listing.city}, {listing.state} and is suited to {listing.usage.toLowerCase()} use.
                It targets {listing.muscleGroup.toLowerCase()} training with{" "}
                {listing.resistance.toLowerCase()} resistance. Freight, liftgate and inside delivery
                can all be quoted before you commit.
              </p>
            )}
          </section>
          <section>
            <SectionHeading title="Specifications" as="h2" />
            <table className="w-full border border-border text-sm">
              <tbody>
                {listing.specs.map((s) => (
                  <tr key={s.label} className="border-b border-border last:border-0">
                    <th
                      scope="row"
                      className="w-1/2 bg-secondary px-3 py-2 text-left font-semibold"
                    >
                      {s.label}
                    </th>
                    <td className="px-3 py-2 text-muted-foreground">{s.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        {category && category.body.length > 0 && (
          <section className="mt-12 max-w-3xl">
            <SectionHeading
              title={`${category.name} Buying Guide`}
              href={`/${category.slug}`}
              linkLabel={`Shop ${category.name}`}
              as="h2"
            />
            <div className="space-y-6">
              {category.body.map((s) => (
                <div key={s.heading}>
                  <h3 className="text-sm font-bold text-foreground">{s.heading}</h3>
                  <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">
                    {s.paragraphs.map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="mt-12">
          <SectionHeading title="Frequently Asked Questions" as="h2" />
          <dl className="grid gap-4 md:grid-cols-2">
            {faqs.map((f) => (
              <div key={f.q} className="border border-border p-5">
                <dt className="text-sm font-bold text-foreground">{f.q}</dt>
                <dd className="mt-2 text-sm text-muted-foreground">{f.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        {related.length > 0 && (
          <section className="mt-12">
            <SectionHeading title="Related Equipment" as="h2" />
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {related.map((l) => (
                <ListingCard key={l.slug} listing={l} />
              ))}
            </div>
          </section>
        )}
      </article>

      <InquiryModal
        open={inquiryOpen}
        onOpenChange={setInquiryOpen}
        subject={{ kind: "product", product: listing }}
      />
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground uppercase">{label}</dt>
      <dd className="font-semibold text-foreground">{value}</dd>
    </div>
  );
}
