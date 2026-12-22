import type { EngineTermsAcceptance, OrderType } from '@/lib/terms-acceptance';

/**
 * The owner's gate for sending customer photographs to an outside AI provider (Anthropic), per order type.
 *
 * Recorded checkout acceptance is necessary but not sufficient. A type is switched on here only after the owner
 * has signed off, for that type, the lawful basis (direct orders) or processor authorisation (photographer
 * orders), the provider contract and the international-transfer assessment, and the Privacy Policy states it.
 * While a type is off, the engine feed carries no `terms_acceptance` for its orders, which the engine reads as
 * "not authorised: keep the photographs local". The acceptance itself stays recorded on the order.
 * Changing a value is a deliberate, versioned code change, pinned by a test; never a runtime setting.
 */
export const externalAiAuthorisation: Readonly<Record<OrderType, boolean>> = { direct: false, photographer: false };

/** The acceptance the engine may act on: the record itself when its order type is authorised, otherwise null. */
export function authorisedAcceptance(acceptance: EngineTermsAcceptance | null, authorisation: Readonly<Record<OrderType, boolean>> = externalAiAuthorisation): EngineTermsAcceptance | null {
  return acceptance && authorisation[acceptance.order_type] === true ? acceptance : null;
}
