import { paymentRecordData } from '../checkout/payment-record-data';
import { shopperError } from "../lib/shopperError";
import {
  assertCartAccess,
  assertPaymentSessionBelongsToCart,
} from "../security/cart-access";
import {
  capturePayment,
  getPaymentStatus,
} from "../utils/paymentProviderAdapter";
import {
  checkoutKey,
  getOrCreateCheckoutAttempt,
  releaseCheckoutResources,
  reserveCartInventory,
  reserveDiscountUsage,
  updateCheckoutAttempt,
} from "../checkout/recovery";
import { createOrderFromCartAtomically, resolveOrderCustomer } from "../checkout/order-commit";
import { issuePurchasedGiftCards } from "../checkout/gift-card-issue";
import { commitGiftCardHold, findGiftCardHold, holdGiftCards, releaseGiftCardHold, type GiftCardAllocation } from "../checkout/gift-card-tender";
import { providerCaptureKey } from '../payments/provider-capture-key';
import { isManualPaymentProvider } from '../utils/paymentProviderConfig';
import { assertPreorderLimit } from "../lib/pokemon/preorder-limit";
import {
  enqueueWebhookOutbox,
  subscribedWebhookEndpointIds,
} from "../../webhooks/outbox";

async function completeActiveCart(
  root: any,
  { cartId, paymentSessionId }: { cartId: string; paymentSessionId?: string },
  context: any
) {
  await assertCartAccess(context, cartId, { allowCompleted: true });
  if (paymentSessionId) {
    await assertPaymentSessionBelongsToCart(context, cartId, paymentSessionId);
  }
  return completeCheckout(cartId, paymentSessionId, context.sudo(), context.session?.itemId);
}

/**
 * The checkout itself, after the caller has proved it may complete this cart. The return page and the
 * server-side payment reconcile both come through here, so an order is placed one way, exactly once.
 */
export async function completeCheckout(
  cartId: string,
  paymentSessionId: string | undefined,
  sudoContext: any,
  user: string | undefined
) {

  // Get cart with all necessary data
  const cart = await sudoContext.query.Cart.findOne({
    where: { id: cartId },
    query: `
      id
      email
      createdAt
      rawTotal
      giftCardAllocation
      metadata
      order {
        id
        status
        displayId
        secretKey
        payments { id }
        account { id }
        shippingAddress { country { iso2 } }
      }
      user {
        id
        hasAccount
        createdAt
      }
      shippingAddress {
        id
        province
        country { iso2 }
        user {
          id
          hasAccount
          createdAt
        }
      }
      region {
        id
        taxRate
        taxRates { code rate }
        currency {
          code
          id
        }
      }
      billingAddress {
        id
      }
      shippingAddress {
        id
      }
      discounts(take: 101) {
        id
        code
        discountRule { type value allocation }
      }
      giftCards { id code }
      shippingMethods {
        id
      }
      lineItems {
        id
        quantity
        metadata
        unitPrice
        total
        productVariant {
          id
          sku
          title
          inventoryQuantity
          manageInventory
          allowBackorder
          collectibleInventoryUnit { id sku status version }
          primaryImage {
            image {
              url
            }
            imagePath
          }
          product {
            id
            title
            thumbnail
            isGiftcard
            productTags { id }
            description {
              document
            }
            metadata
          }
          prices {
            id
            amount
            compareAmount
            currency {
              code
            }
            calculatedPrice {
              calculatedAmount
              originalAmount
              currencyCode
            }
          }
          measurements {
            id
            value
            unit
            type
          }
        }
      }
      paymentCollection {
        id
        amount
        paymentSessions {
          id
          amount
          data
          paymentProvider {
            id
            code
            capturePaymentFunction
            getPaymentStatusFunction
            credentials
          }
        }
      }
    `,
  });

  if (!cart) {
    throw new Error("Cart not found");
  }
  // Once balances are held, the live cart total no longer reflects them: price from the hold.
  const existingHold = await findGiftCardHold(sudoContext.prisma, cartId);
  if (existingHold) {
    cart.giftCardAllocation = existingHold.body;
    cart.rawTotal = existingHold.body.due;
  }

  // The cart/order relationship is the local recovery anchor. Complete any
  // post-provider local records before returning a previously created order.
  if (cart.order?.id) {
    const existingAttempt = await sudoContext.prisma.idempotencyKey.findUnique({
      where: { idempotencyKey: checkoutKey(cartId) },
    });
    if (paymentSessionId && !cart.order.payments?.length) {
      const selectedSession = cart.paymentCollection?.paymentSessions?.find(
        (session: any) => session.id === paymentSessionId
      );
      const paymentResult = existingAttempt?.responseBody?.paymentResult;
      if (!selectedSession || !paymentResult || existingAttempt.recoveryPoint !== 'payment_confirmed') {
        throw new Error('Checkout requires payment reconciliation');
      }
      await createPaymentRecord(paymentResult, selectedSession, cart.order, cart, sudoContext);
    } else if (!paymentSessionId && !cart.order.account?.id && !existingHold) {
      if (!user) throw new Error('Checkout requires account reconciliation');
      const accounts = await sudoContext.query.Account.findMany({
        where: {
          user: { id: { equals: user } },
          accountType: { equals: 'business' },
          status: { equals: 'active' },
        },
        take: 1,
        query: 'id',
      });
      if (!accounts[0]) throw new Error('Checkout requires account reconciliation');
      await addOrderToAccount(accounts[0].id, cart.order, sudoContext);
    }
    await commitGiftCardHold(sudoContext.prisma, cartId, cart.order, cart.region.currency.code, resolveOrderCustomer(cart).userId);
    if (existingAttempt) {
      await updateCheckoutAttempt(
        sudoContext.prisma,
        existingAttempt.id,
        'completed',
        { orderId: cart.order.id },
        200
      );
    }
    return sudoContext.query.Order.findOne({
      where: { id: cart.order.id },
      query: 'id status displayId secretKey shippingAddress { country { iso2 } }',
    });
  }
  const attempt = await getOrCreateCheckoutAttempt(
    sudoContext.prisma,
    cartId,
    paymentSessionId
  );
  if (attempt.recoveryPoint === 'completed' && attempt.responseBody?.orderId) {
    return sudoContext.query.Order.findOne({
      where: { id: attempt.responseBody.orderId },
      query: 'id status displayId secretKey shippingAddress { country { iso2 } }',
    });
  }

  const allocation = cart.giftCardAllocation as GiftCardAllocation | null;
  const giftCardsApplied = !!allocation?.applied?.length;
  const coveredByGiftCards = giftCardsApplied && allocation!.due === 0;
  if (giftCardsApplied && paymentSessionId && !coveredByGiftCards && allocation!.due !== cart.rawTotal) {
    if (attempt.recoveryPoint === 'started') {
      await sudoContext.prisma.idempotencyKey.updateMany({
        where: { id: attempt.id, recoveryPoint: 'started' },
        data: { lockedAt: null },
      });
    }
    throw shopperError("Order total changed; review your order and try again", "PAYMENT_SESSION_STALE");
  }

  let inventoryReserved = attempt.recoveryPoint !== 'started';
  let discountsReserved = [
    'resources_reserved',
    'payment_unknown',
    'order_created',
    'payment_confirmed',
  ].includes(attempt.recoveryPoint);
  try {
    if (!inventoryReserved) {
      // Pre-order limits count earlier orders, so a second cart can't get around them.
      for (const line of cart.lineItems || []) {
        await assertPreorderLimit(sudoContext.prisma, {
          cartId,
          variantId: line.productVariant.id,
          quantity: line.quantity,
        });
      }
      await reserveCartInventory(
        sudoContext.prisma,
        cart.lineItems,
        checkoutKey(cartId),
        attempt.id
      );
      inventoryReserved = true;
      attempt.recoveryPoint = 'stock_reserved';
    }
    if (!discountsReserved) {
      await reserveDiscountUsage(
        sudoContext.prisma,
        cart.discounts || [],
        attempt.id
      );
      discountsReserved = true;
      attempt.recoveryPoint = 'resources_reserved';
    }
    if (giftCardsApplied) await holdGiftCards(sudoContext.prisma, cartId, allocation!);

    const order = coveredByGiftCards
      ? await handleGiftCardOrder(cart, sudoContext, attempt)
      : !paymentSessionId
        ? await handleAccountOrder(cart, user as string, sudoContext, attempt)
        : await handlePaidOrder(cart, paymentSessionId, sudoContext, attempt);
    if (giftCardsApplied) {
      await commitGiftCardHold(sudoContext.prisma, cartId, order, cart.region.currency.code, resolveOrderCustomer(cart).userId);
    }

    await updateCheckoutAttempt(
      sudoContext.prisma,
      attempt.id,
      'completed',
      { orderId: order.id },
      200
    );
    return order;
  } catch (error) {
    // Before an external payment succeeds, stock can be safely released. Once
    // payment is confirmed the durable attempt remains recoverable and a retry
    // completes the local order without charging again.
    if (
      inventoryReserved &&
      !['payment_unknown', 'order_created', 'payment_confirmed'].includes(attempt.recoveryPoint)
    ) {
      await releaseCheckoutResources(
        sudoContext.prisma,
        cart.lineItems,
        discountsReserved ? (cart.discounts || []) : [],
        checkoutKey(cartId),
        attempt.id,
        error instanceof Error ? error.message : 'Checkout failed'
      );
      await releaseGiftCardHold(sudoContext.prisma, cartId, error instanceof Error ? error.message : 'Checkout failed');
    } else if (!inventoryReserved) {
      // Nothing was held: unlock so the shopper can retry at once.
      await sudoContext.prisma.idempotencyKey.updateMany({
        where: { id: attempt.id, recoveryPoint: 'started' },
        data: { lockedAt: null },
      });
    }
    throw error;
  }
}

// Gift cards / store credit cover the whole order: no card processor is involved.
async function handleGiftCardOrder(cart: any, sudoContext: any, attempt: any) {
  const hold = await findGiftCardHold(sudoContext.prisma, cart.id);
  if (!hold || hold.body.due !== 0) throw new Error('Gift card hold is missing');
  await updateCheckoutAttempt(sudoContext.prisma, attempt.id, 'payment_confirmed', { paymentResult: { status: 'gift_card' } });
  attempt.recoveryPoint = 'payment_confirmed';
  const order = await createOrderFromCartAtomically(cart, sudoContext, attempt.id);
  await issuePurchasedGiftCards(sudoContext, order.id);
  return order;
}

// Handle orders that go to accounts (Openship customer token flow)
async function handleAccountOrder(cart: any, user: string, sudoContext: any, attempt: any) {
  if (!user) {
    throw new Error('Authentication required for account orders');
  }
  
  // Get cart currency for account matching
  const cartCurrency = cart.region?.currency?.code;
  if (!cartCurrency) {
    throw new Error('Cart region or currency not found');
  }
  
  // Find the user's business account (single account approach)
  const accounts = await sudoContext.query.Account.findMany({
    where: { 
      user: { id: { equals: user } },
      accountType: { equals: 'business' },
      status: { equals: 'active' }
    },
    query: `
      id
      totalAmount
      paidAmount
      creditLimit
      currency {
        id
        code
        noDivisionCurrency
      }
      user {
        id
        email
      }
    `
  });
  
  const activeAccount = accounts[0];
  
  if (!activeAccount) {
    throw new Error(`No active business account found. Contact administrator to set up business account access.`);
  }
  
  // Cross-currency credit requires an owner-approved rate source and accounting
  // policy. The bounded launch fails closed instead of using an approximation.
  if (cartCurrency !== activeAccount.currency.code) {
    throw new Error('Cross-currency account orders are outside the supported launch boundary');
  }
  const orderInAccountCurrency = cart.rawTotal;
  
  // Create order without payment processing
  const order = await createOrderFromCartAtomically(cart, sudoContext, attempt.id);
  await updateCheckoutAttempt(
    sudoContext.prisma,
    attempt.id,
    'order_created',
    { orderId: order.id }
  );
  attempt.recoveryPoint = 'order_created';
  
  // Add order to account with transaction safety
  await addOrderToAccount(activeAccount.id, order, sudoContext);
  
  return order;
}

// Handle orders with payment processing (regular storefront)
async function handlePaidOrder(cart: any, paymentSessionId: string, sudoContext: any, attempt: any) {
  // Find the specific payment session by ID
  const selectedSession = cart.paymentCollection?.paymentSessions?.find(
    (session: any) => session.id === paymentSessionId
  );

  if (!selectedSession) {
    throw new Error(`Payment session not found. Looking for session ID: ${paymentSessionId}`);
  }
  
  if (!selectedSession.paymentProvider) {
    throw new Error("Payment provider not found in session");
  }
  
  if (!selectedSession.paymentProvider.code) {
    throw new Error("Payment provider code is missing");
  }
  if (selectedSession.amount !== cart.rawTotal) {
    throw shopperError("Payment session amount no longer matches cart total", "PAYMENT_SESSION_STALE");
  }

  let paymentResult = attempt.responseBody?.paymentResult;
  if (
    (attempt.recoveryPoint !== 'payment_confirmed' || !paymentResult) &&
    isManualPaymentProvider(selectedSession.paymentProvider.code)
  ) {
    // Manual tender (bank transfer): nothing is charged here. The order is created
    // with a pending payment that a manager records once the funds arrive.
    paymentResult = { status: 'manual_pending', paymentIntentId: null };
    await updateCheckoutAttempt(
      sudoContext.prisma,
      attempt.id,
      'payment_confirmed',
      { paymentResult }
    );
    attempt.recoveryPoint = 'payment_confirmed';
    attempt.responseBody = { paymentResult };
  }
  if (attempt.recoveryPoint !== 'payment_confirmed' || !paymentResult) {
    try {
      paymentResult = await settlePaymentSession(selectedSession, cart);
    } catch (error) {
      // Ask the provider once more: a definite "not paid" takes the failed path,
      // which releases the card, instead of holding it with no way out.
      const notPaid = await providerSaysNotPaid(selectedSession);
      if (notPaid) {
        paymentResult = { status: 'failed', paymentIntentId: notPaid.paymentId, error: `Payment status: ${notPaid.status}` };
      } else {
        await updateCheckoutAttempt(
          sudoContext.prisma,
          attempt.id,
          'payment_unknown',
          { error: error instanceof Error ? error.message : String(error) }
        );
        attempt.recoveryPoint = 'payment_unknown';
        throw error;
      }
    }
    if (paymentResult.status !== 'succeeded') {
      await updateCheckoutAttempt(
        sudoContext.prisma,
        attempt.id,
        'resources_reserved',
        { paymentResult }
      );
      attempt.recoveryPoint = 'resources_reserved';
      throw new Error(`Payment failed: ${paymentResult.error || paymentResult.status}`);
    }
    await updateCheckoutAttempt(
      sudoContext.prisma,
      attempt.id,
      'payment_confirmed',
      { paymentResult }
    );
    attempt.recoveryPoint = 'payment_confirmed';
    attempt.responseBody = { paymentResult };
  }

  // Create order and payment record
  const order = await createOrderFromCartAtomically(cart, sudoContext, attempt.id);
  await createPaymentRecord(paymentResult, selectedSession, order, cart, sudoContext);
  if (paymentResult?.status !== 'manual_pending') await issuePurchasedGiftCards(sudoContext, order.id);

  return order;
}

function sessionPaymentId(session: any): string | undefined {
  return (
    session.data?.paymentIntentId ||
    session.data?.clientSecret?.split('_secret_')[0] ||
    session.data?.orderId
  );
}

// Statuses that mean money was taken, is being taken, or can still be captured.
const MAYBE_PAID_STATUSES = [
  'succeeded', 'completed', 'captured', 'processing',
  'requires_capture', 'approved', 'authorized', 'pending',
];

async function providerSaysNotPaid(session: any): Promise<{ paymentId: string; status: string } | null> {
  const paymentId = sessionPaymentId(session);
  if (!paymentId) return null;
  try {
    const result = await getPaymentStatus({ provider: session.paymentProvider, paymentId });
    const status = String(result?.status || '').toLowerCase();
    if (!status || MAYBE_PAID_STATUSES.includes(status)) return null;
    return { paymentId, status };
  } catch {
    return null;
  }
}

async function settlePaymentSession(session: any, cart: any) {
  const provider = session.paymentProvider;
  if (provider.code === 'pp_system_default') {
    throw new Error('Manual tender cannot complete storefront checkout');
  }

  const paymentId = sessionPaymentId(session);
  if (!paymentId) throw new Error('Payment provider reference is missing');

  let result = await getPaymentStatus({ provider, paymentId });
  const normalizedStatus = String(result.status || '').toLowerCase();
  if (['requires_capture', 'approved', 'authorized'].includes(normalizedStatus)) {
    result = await capturePayment({
      provider,
      paymentId,
      amount: cart.rawTotal,
      currency: cart.region.currency.code,
      idempotencyKey: checkoutKey(cart.id),
    });
  }

  const finalStatus = String(result.status || '').toLowerCase();
  const succeeded = ['succeeded', 'completed', 'captured'].includes(finalStatus);
  const resultAmount = Number(result.amount);
  const expectedCurrency = String(cart.region.currency.code).toUpperCase();
  const resultCurrency = result.currency.toUpperCase();

  if (!succeeded) {
    return { status: 'failed', paymentIntentId: paymentId, error: `Payment status: ${result.status}` };
  }
  if (!Number.isInteger(resultAmount) || resultAmount !== cart.rawTotal) {
    throw new Error('Provider payment amount does not match cart total');
  }
  if (resultCurrency !== expectedCurrency) {
    throw new Error('Provider payment currency does not match cart currency');
  }

  return {
    status: 'succeeded',
    paymentIntentId: paymentId,
    amount: resultAmount,
    currency: resultCurrency,
    data: result.data,
  };
}

// Helper function to add order to account
async function addOrderToAccount(accountId: string, order: any, sudoContext: any) {
  const orderDetails = await sudoContext.query.Order.findOne({
    where: { id: order.id },
    query: `
      id
      displayId
      rawTotal
      region {
        id
        name
        currency {
          code
        }
      }
      currency {
        code
      }
      lineItems {
        id
      }
    `
  });

  // There is no accepted FX conversion contract. Account postings retain currency.

  // Use atomic transaction to ensure data consistency
  try {
    await sudoContext.prisma.$transaction(async (tx: any) => {
      const existing = await tx.accountLineItem.findUnique({
        where: { orderKey: order.id },
        select: { id: true, accountId: true },
      });
      if (existing && existing.accountId !== accountId) {
        throw new Error('Order is already posted to a different account');
      }

      if (!existing) {
        const amount = orderDetails.rawTotal || 0;
        // Lock the account before evaluating and consuming credit so concurrent
        // checkouts cannot both spend the same available balance.
        const accountRows = await tx.$queryRaw<Array<{
          id: string;
          status: string;
          totalAmount: number;
          paidAmount: number;
          creditLimit: number;
          currencyId: string | null;
        }>>`SELECT id, status, "totalAmount", "paidAmount", "creditLimit", "currency" AS "currencyId" FROM "Account" WHERE id = ${accountId} FOR UPDATE`;
        const account = accountRows[0];
        if (!account || account.status !== 'active') {
          throw new Error('Business account is not active');
        }
        const currency = account.currencyId ? await tx.currency.findUnique({ where: { id: account.currencyId }, select: { code: true } }) : null;
        if (!currency?.code || currency.code.toUpperCase() !== orderDetails.currency?.code?.toUpperCase()) throw new Error('Account and order currencies must match');
        if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Invalid accepted order amount');
        const availableCredit = account.creditLimit - ((account.totalAmount || 0) - (account.paidAmount || 0));
        if (amount > availableCredit) throw new Error('Insufficient account credit');
        await tx.account.update({
          where: { id: accountId },
          data: { totalAmount: { increment: amount } },
        });
        await tx.accountLineItem.create({
          data: {
            accountId,
            orderId: order.id,
            orderKey: order.id,
            regionId: orderDetails.region.id,
            description: `Order #${orderDetails.displayId} - ${orderDetails.lineItems?.length || 0} items`,
            amount,
            orderDisplayId: String(orderDetails.displayId),
            itemCount: orderDetails.lineItems?.length || 0,
            paymentStatus: 'unpaid',
          }
        });
      }

      await tx.order.update({
        where: { id: order.id },
        data: { accountId }
      });
    }, { isolationLevel: 'Serializable' });

    console.log(`Order #${orderDetails.displayId} added to account ${accountId} for ${orderDetails.rawTotal} ${orderDetails.currency.code}`);
    
  } catch (error) {
    console.error('Error adding order to account:', error);
    throw new Error(
      `Failed to add order to account: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

// Helper function to create payment record
async function createPaymentRecord(
  paymentResult: any,
  selectedSession: any,
  order: any,
  cart: any,
  sudoContext: any
) {
  if (paymentResult?.status === 'manual_pending') {
    await createPendingManualPayment(selectedSession, order, cart, sudoContext);
    return;
  }
  const paymentWebhookEndpointIds = await subscribedWebhookEndpointIds(
    sudoContext,
    'payment.captured'
  );
  await sudoContext.prisma.$transaction(async (tx: any) => {
    const existing = await tx.payment.findFirst({
      where: { orderId: order.id, paymentCollectionId: cart.paymentCollection.id },
    });
    if (existing) return;
    const payment = await tx.payment.create({
      data: {
        status: 'captured',
        amount: cart.rawTotal,
        currencyCode: cart.region.currency.code,
        data: paymentRecordData({
          ...selectedSession.data,
          ...paymentResult.data,
          paymentProviderId: selectedSession.paymentProvider.id,
          paymentIntentId: paymentResult.paymentIntentId,
        }),
        metadata: { checkoutIdempotencyKey: checkoutKey(cart.id) },
        idempotencyKey: checkoutKey(cart.id),
        capturedAt: new Date(),
        paymentCollectionId: cart.paymentCollection.id,
        orderId: order.id,
        userId: resolveOrderCustomer(cart).userId || null,
      },
    });
    await tx.capture.create({
      data: {
        amount: cart.rawTotal,
        paymentId: payment.id,
        providerCaptureKey: providerCaptureKey(selectedSession.paymentProvider.id, paymentResult.paymentIntentId),
        metadata: {
          paymentProviderId: selectedSession.paymentProvider.id,
          paymentIntentId: paymentResult.paymentIntentId,
        },
        createdBy: 'checkout',
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'PAYMENT_CAPTURED',
        data: {
          paymentId: payment.id,
          amount: cart.rawTotal,
          currencyCode: cart.region.currency.code,
          source: 'checkout',
        },
      },
    });
    await enqueueWebhookOutbox(
      tx,
      paymentWebhookEndpointIds,
      'payment.captured',
      'Payment',
      payment.id,
      { id: payment.id, orderId: order.id, amount: cart.rawTotal, currencyCode: cart.region.currency.code }
    );
  });
}

// Manual tender: a pending payment for the full total, with no capture. A manager
// records it as received with confirmManualPayment.
async function createPendingManualPayment(selectedSession: any, order: any, cart: any, sudoContext: any) {
  await sudoContext.prisma.$transaction(async (tx: any) => {
    const existing = await tx.payment.findFirst({
      where: { orderId: order.id, paymentCollectionId: cart.paymentCollection.id },
    });
    if (existing) return;
    const payment = await tx.payment.create({
      data: {
        status: 'pending',
        amount: cart.rawTotal,
        currencyCode: cart.region.currency.code,
        data: paymentRecordData({
          ...selectedSession.data,
          paymentProviderId: selectedSession.paymentProvider.id,
          paymentProviderCode: selectedSession.paymentProvider.code,
          manual: true,
        }),
        metadata: { checkoutIdempotencyKey: checkoutKey(cart.id) },
        idempotencyKey: checkoutKey(cart.id),
        paymentCollectionId: cart.paymentCollection.id,
        orderId: order.id,
        userId: resolveOrderCustomer(cart).userId || null,
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'PAYMENT_STATUS_CHANGE',
        data: {
          paymentId: payment.id,
          status: 'pending',
          amount: cart.rawTotal,
          currencyCode: cart.region.currency.code,
          source: 'checkout',
          method: 'manual',
        },
      },
    });
  });
}

export default completeActiveCart;
