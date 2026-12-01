import { lockedRecordUi } from './lifecycle-ui';

import { graphql, list } from "@keystone-6/core";
import {
  checkbox,
  json,
  text,
  timestamp,
  relationship,
  virtual,
} from "@keystone-6/core/fields";
import { permissions } from "../access";
import { requiredRelationship } from './required-relationship';
import { trackingFields } from "./trackingFields";

export const Fulfillment = list({
  ui: { ...lockedRecordUi, labelField: 'label' },
  access: {
    operation: {
      query: ({ session }) =>
        permissions.canReadFulfillments({ session }) ||
        permissions.canManageFulfillments({ session }),
      create: () => false,
      update: () => false,
      delete: () => false,
    },
  },

  fields: {
    // Status fields
    shippedAt: timestamp(),
    canceledAt: timestamp(),

    // Data fields
    data: json(),
    metadata: json(),
    idempotencyKey: text(),
    noNotification: checkbox({
      defaultValue: false,
    }),

    // Relationships
    order: requiredRelationship({
      ref: "Order.fulfillments",
      many: false,
      validation: { isRequired: true },
      // Atomic fulfillment commands validate quantities and audit together;
      // raw operations above are denied, including inverse relationship writes.
    }),
    claimOrder: relationship({
      ref: "ClaimOrder.fulfillments",
      many: false,
    }),
    swap: relationship({
      ref: "Swap.fulfillments",
      many: false,
    }),
    fulfillmentProvider: requiredRelationship({
      ref: "FulfillmentProvider.fulfillments",
      many: false,
      validation: { isRequired: true },
    }),
    fulfillmentItems: relationship({
      ref: "FulfillmentItem.fulfillment",
      many: true,
    }),
    shippingLabels: relationship({
      ref: "ShippingLabel.fulfillment",
      many: true,
    }),

    // How a fulfillment reads where another record points at it.
    label: virtual({
      field: graphql.field({
        type: graphql.String,
        async resolve(item: any, _args, context) {
          const order = item.orderId
            ? await context.sudo().db.Order.findOne({ where: { id: item.orderId } })
            : null;
          const state = item.canceledAt ? 'canceled' : item.shippedAt ? `shipped ${new Date(item.shippedAt).toISOString().slice(0, 10)}` : 'not shipped';
          return order?.displayId ? `Order #${order.displayId} · ${state}` : `Fulfillment · ${state}`;
        },
      }),
      ui: { createView: { fieldMode: 'hidden' }, itemView: { fieldMode: 'hidden' }, listView: { fieldMode: 'hidden' } },
    }),

    ...trackingFields,
  },
});
