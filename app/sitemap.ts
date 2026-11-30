import type { MetadataRoute } from "next"
import { headers } from "next/headers"
import { openfrontClient } from "@/features/storefront/lib/config"

export const dynamic = "force-dynamic"

// The shop's public pages: home, store, sets, and every published product, for the default region.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const host = (await headers()).get("host")
  if (!host) return []
  const region = (process.env.NEXT_PUBLIC_DEFAULT_REGION || "us").toLowerCase()
  const base = `https://${host}/${region}`
  const pages: MetadataRoute.Sitemap = [{ url: base }, { url: `${base}/store` }, { url: `${base}/sets` }]
  try {
    const data = await openfrontClient.request<{ products: { handle: string; updatedAt?: string }[]; collectibleSets: { handle: string }[] }>(
      `query Sitemap { products(where: { status: { equals: published } }, take: 5000) { handle updatedAt } collectibleSets(take: 500) { handle } }`,
      {},
    )
    for (const set of data.collectibleSets ?? []) if (set.handle) pages.push({ url: `${base}/sets/${set.handle}` })
    for (const product of data.products ?? []) if (product.handle) pages.push({ url: `${base}/products/${product.handle}`, lastModified: product.updatedAt })
  } catch {
    // The static pages are still worth listing if the catalogue query fails.
  }
  return pages
}
