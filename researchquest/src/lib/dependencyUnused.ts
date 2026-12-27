/**
 * Stand-ins for modules that dependencies always import but the app never
 * reaches (aliased in vite.config.ts by the path the dependency uses).
 */

/**
 * `./lib/svg.js` of `property-information`: the attribute names of SVG, looked
 * up when a rendered note contains an `<svg>`. Notes are sanitized with a list
 * of elements that has none, so the empty table is never read.
 */
export const svg = { property: {}, normal: {} };

/**
 * `./lib/webauthn` of `@supabase/auth-js`: passkeys. Sign-in here is by email
 * and password. Delete the alias before adding passkeys or security keys.
 */
export class WebAuthnApi {}

/** auth-js asks this first and answers "not supported" itself. */
export const browserSupportsWebAuthn = () => false;

function notBundled(): never {
  throw new Error("Passkeys are not bundled. Remove the ./lib/webauthn alias in vite.config.ts to use them.");
}
export const createCredential = notBundled;
export const getCredential = notBundled;
export const deserializeCredentialCreationOptions = notBundled;
export const deserializeCredentialRequestOptions = notBundled;
export const serializeCredentialCreationResponse = notBundled;
export const serializeCredentialRequestResponse = notBundled;
export const webAuthnAbortService = { createNewAbortSignal: notBundled };
