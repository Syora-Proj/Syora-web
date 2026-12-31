/**
 * SYORA — Ecommerce Analytics (GA4 via GTM + Meta Pixel)
 *
 * Fires standard GA4 ecommerce events (dataLayer, for GTM) AND the matching
 * Meta Pixel standard events (AddToCart, Purchase) at the correct touchpoints.
 * Import and call these functions from components — never inline.
 *
 * IMPORTANT:
 * - GA4 side requires GTM configured (see GTM-N6WQ7C7D) with GA4 Event tags
 *   reading "Send Ecommerce Data: Data layer"
 * - Meta Pixel side requires the base code in index.html (fbq) — fbTrack()
 *   no-ops safely if it isn't present, so this file works either way
 * - Does NOT send PII (names, emails, card data) to either destination
 * - Purchase event (both destinations) is guarded against double-firing on
 *   page refresh via the same sessionStorage key
 */

/* ─────────────────────────────────────────────────────────────
   Safe dataLayer push helper
───────────────────────────────────────────────────────────── */

function push(event) {
  if (typeof window === 'undefined') return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ ecommerce: null }); // Clear previous ecommerce data
  window.dataLayer.push(event);
}

/* ─────────────────────────────────────────────────────────────
   Safe Meta Pixel helper — no-ops if the Pixel base code (index.html)
   hasn't loaded yet, so this module works with or without it present.
───────────────────────────────────────────────────────────── */

function fbTrack(eventName, params) {
  if (typeof window === 'undefined' || typeof window.fbq !== 'function') return;
  window.fbq('track', eventName, params);
}

/* ─────────────────────────────────────────────────────────────
   Item shape builder
───────────────────────────────────────────────────────────── */

function buildItem(product, variant = null, quantity = 1, index = 0) {
  return {
    item_id:         variant?.id    || product.shopifyId || product.id,
    item_name:       product.name   || product.title,
    item_variant:    variant?.title || undefined,
    item_category:   product.universeId ? `SYORA / ${product.universeId.toUpperCase()}` : undefined,
    price:           variant ? parseFloat(variant.price?.amount || 0) : (product.price || 0),
    currency:        'INR',
    quantity,
    index,
  };
}

/* ─────────────────────────────────────────────────────────────
   Public event functions
───────────────────────────────────────────────────────────── */

/** Fire when a product detail page loads. */
export function trackViewItem(product) {
  if (!product) return;
  push({
    event: 'view_item',
    ecommerce: {
      currency: 'INR',
      value:    product.price || 0,
      items:    [buildItem(product)],
    },
  });
}

/** Fire when a collection / universe page loads. */
export function trackViewItemList(products = [], listName = 'Collection') {
  if (!products.length) return;
  push({
    event: 'view_item_list',
    ecommerce: {
      item_list_name: listName,
      items: products.map((p, i) => buildItem(p, null, 1, i)),
    },
  });
}

/** Fire when a user clicks a product card. */
export function trackSelectItem(product, listName = 'Collection', index = 0) {
  if (!product) return;
  push({
    event: 'select_item',
    ecommerce: {
      item_list_name: listName,
      items: [buildItem(product, null, 1, index)],
    },
  });
}

/** Fire when a variant is added to cart. */
export function trackAddToCart(product, variant, quantity = 1) {
  if (!product) return;
  const item = buildItem(product, variant, quantity);
  const value = parseFloat(variant?.price?.amount || product.price || 0) * quantity;

  push({
    event: 'add_to_cart',
    ecommerce: { currency: 'INR', value, items: [item] },
  });

  fbTrack('AddToCart', {
    content_ids:   [item.item_id],
    content_type:  'product',
    content_name:  item.item_name,
    contents:      [{ id: item.item_id, quantity: item.quantity }],
    value,
    currency: 'INR',
  });
}

/** Fire when a line item is removed from cart. */
export function trackRemoveFromCart(product, variant, quantity = 1) {
  if (!product) return;
  push({
    event: 'remove_from_cart',
    ecommerce: {
      currency: 'INR',
      value:    parseFloat(variant?.price?.amount || 0) * quantity,
      items:    [buildItem(product, variant, quantity)],
    },
  });
}

/** Fire when the cart drawer opens. */
export function trackViewCart(cart) {
  if (!cart) return;
  push({
    event: 'view_cart',
    ecommerce: {
      currency: 'INR',
      value:    parseFloat(cart.subtotal?.amount || 0),
      items: (cart.lines || []).map((line, i) =>
        buildItem(
          { shopifyId: line.variant?.product?.id, name: line.variant?.product?.title, universeId: null },
          line.variant,
          line.quantity,
          i
        )
      ),
    },
  });
}

/** Fire when the user initiates checkout (clicks "Go to Checkout"). */
export function trackBeginCheckout(cart) {
  if (!cart) return;
  push({
    event: 'begin_checkout',
    ecommerce: {
      currency: 'INR',
      value:    parseFloat(cart.subtotal?.amount || 0),
      items: (cart.lines || []).map((line, i) =>
        buildItem(
          { shopifyId: line.variant?.product?.id, name: line.variant?.product?.title },
          line.variant,
          line.quantity,
          i
        )
      ),
    },
  });
}

/**
 * Fire a purchase event once per order.
 *
 * IMPORTANT: This must only be called ONCE per transaction ID.
 * The OrderConfirmation page must guard against re-firing on refresh
 * by storing the orderId in sessionStorage after firing.
 *
 * Do not call this until you can verify the order data from Shopify.
 *
 * @param {Object} orderData - { orderId, total, subtotal, currency, items }
 */
export function trackPurchase(orderData) {
  const { orderId, total, currency = 'INR', items = [] } = orderData;
  if (!orderId) return;

  // Guard: only fire once per order ID in this session
  const firedKey = `purchase_fired_${orderId}`;
  if (sessionStorage.getItem(firedKey)) {
    console.info('[SYORA Analytics] Purchase event already fired for order', orderId);
    return;
  }

  push({
    event: 'purchase',
    ecommerce: {
      transaction_id: orderId,
      value:          total,
      currency,
      items,
    },
  });

  fbTrack('Purchase', {
    content_ids:  items.map((i) => i.item_id).filter(Boolean),
    content_type: 'product',
    contents:     items.map((i) => ({ id: i.item_id, quantity: i.quantity })),
    value:        total,
    currency,
  });

  sessionStorage.setItem(firedKey, '1');
}
