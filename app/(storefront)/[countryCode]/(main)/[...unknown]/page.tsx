import { notFound } from "next/navigation"

// Any storefront path that no route claims gets the shop's own 404 (header, footer, a way back),
// not the framework's bare page.
export default function UnknownStorefrontPage() {
  notFound()
}
