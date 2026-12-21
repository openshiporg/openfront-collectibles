import type { ShelfParams } from "@/features/storefront/modules/cards/card-shelf"
import type { StorefrontCollection } from '@/features/storefront/types'; // Use @ alias
import type { Metadata } from 'next';
import { notFound } from "next/navigation"

import { getCollectionByHandle } from "@/features/storefront/lib/data/collections"
import CollectionTemplate from "@/features/storefront/modules/collections/templates"

// Type alias for props
type Props = {
  params: Promise<{ handle: string; countryCode: string }>; // Next.js 15 async params
  searchParams: Promise<ShelfParams>; // Next.js 15 async searchParams
};

const PRODUCT_LIMIT = 12

// TODO: Adapt generateStaticParams if needed. Requires fetching all collection handles and country codes.
// export async function generateStaticParams() {
//   // Need a way to get all collection handles (e.g., from getCollectionsList)
//   // Need a way to get all country codes (e.g., from regions)
//   const collections = [{ handle: "collection-1" }, { handle: "collection-2" }] // Placeholder
//   const countryCodes = ["us"] // Placeholder
//
//   if (!collections || !countryCodes) {
//     return []
//   }
//
//   const collectionHandles = collections.map((collection) => collection.handle)
//
//   const staticParams = countryCodes
//     ?.map((countryCode) =>
//       collectionHandles.map((handle) => ({
//         countryCode,
//         handle,
//       }))
//     )
//     .flat()
//
//   return staticParams
// }

async function readCollection(handle: string): Promise<StorefrontCollection | undefined> {
  const result = await getCollectionByHandle(handle).catch(() => undefined)
  const collection = result?.productCollection
  // Only a successful, explicit null confirms a missing collection.
  if (collection === null) notFound()
  if (!collection || collection.handle !== handle ||
      typeof collection.id !== 'string' || !collection.id.trim() ||
      typeof collection.title !== 'string' || !collection.title.trim()) return undefined
  return collection
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params // Await params in Next.js 15
  const collection = await readCollection(params.handle)
  if (!collection) return { title: 'Collection unavailable' }

  const metadata = {
    title: `${collection.title}`,
    description: `${collection.title} collection`,
  } as Metadata

  return metadata
}

export async function CollectionPage(props: Props) {
  const searchParams = await props.searchParams // Await searchParams in Next.js 15
  const params = await props.params // Await params in Next.js 15

  const collection = await readCollection(params.handle)
  if (!collection) {
    return (
      <div className="mx-auto w-full max-w-[1320px] px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <h1 className="font-cx-display text-[44px] leading-none text-cx-ink sm:text-[64px]">Collection unavailable</h1>
        <a className="mt-6 inline-block underline" href="">Try again</a>
      </div>
    )
  }

  return (
    <CollectionTemplate
      collection={collection}
      params={searchParams as ShelfParams}
      countryCode={params.countryCode}
    />
  )
}
