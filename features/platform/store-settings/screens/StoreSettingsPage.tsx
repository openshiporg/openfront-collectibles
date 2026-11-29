import { StoreSettingsPageClient } from './StoreSettingsPageClient';
import { getStoreSettings } from '../actions';
import { keystoneClient } from '@/features/dashboard/lib/keystoneClient';
import { PageBreadcrumbs } from '@/features/dashboard/components/PageBreadcrumbs';

export default async function StoreSettingsPage() {
  const [response, me] = await Promise.all([
    getStoreSettings(),
    keystoneClient(`query StoreSettingsRole { authenticatedItem { ... on User { role { canManageSalesChannels } } } }`),
  ]);
  // Saving follows the Store list's update access; other roles see the settings without a Save control.
  const canEdit = me.success && me.data?.authenticatedItem?.role?.canManageSalesChannels === true;

  return (
    <section className="overflow-hidden flex flex-col">
      <PageBreadcrumbs
        items={[
          {
            type: "link",
            label: "Dashboard",
            href: "/",
          },
          {
            type: "page",
            label: "Platform",
          },
          {
            type: "page",
            label: "Store Settings",
          },
        ]}
      />
      <StoreSettingsPageClient
        initialData={response.success ? response.data : null}
        initialError={response.success ? null : (response.error ?? null)}
        canEdit={canEdit}
      />
    </section>
  );
}
