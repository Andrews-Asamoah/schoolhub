/** A delivery that has not reached the provider yet, so its status is still going to change. */
const IN_FLIGHT = new Set(["PENDING", "SENDING"]);

export const hasInFlightDelivery = (items: readonly { status: string }[] | undefined) =>
  !!items?.some((item) => IN_FLIGHT.has(item.status));

/** Poll while something is still being sent; once everything has settled, polling only adds load. */
export const deliveryRefetchInterval = (items: readonly { status: string }[] | undefined) => (hasInFlightDelivery(items) ? 15_000 : false);
