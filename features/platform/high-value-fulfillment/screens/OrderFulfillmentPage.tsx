import { notFound } from 'next/navigation';
import { getOrderFulfillment } from '../actions';
import { OrderFulfillmentPageClient } from './OrderFulfillmentPageClient';

export async function OrderFulfillmentPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const response = await getOrderFulfillment(orderId);
  if (!response.success) {
    return (
      <div role="alert" className="p-6 text-sm">
        <p>Could not verify this order’s shipping requirements and evidence. Check access before packing.</p>
        <a className="underline" href={`/dashboard/platform/high-value-fulfillment/${encodeURIComponent(orderId)}`}>Retry</a>
      </div>
    );
  }
  if (!response.data) notFound();
  return <OrderFulfillmentPageClient {...response.data} />;
}
