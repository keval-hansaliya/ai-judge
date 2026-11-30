import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

let client = null;

/**
 * Verifies a Google Identity Services ID token (the `credential` the Sign in with Google button
 * returns) and returns the claims we use. Signature, expiry, issuer and audience are checked by
 * google-auth-library against Google's public keys.
 */
export async function verifyGoogleIdToken(idToken) {
  if (!env.GOOGLE_CLIENT_ID) {
    throw new ApiError(503, 'Google sign-in is not configured on this server');
  }
  client ??= new OAuth2Client(env.GOOGLE_CLIENT_ID);

  let payload;
  try {
    const ticket = await client.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError(401, 'Google sign-in failed: invalid or expired token');
  }

  if (!payload?.sub || !payload.email) {
    throw new ApiError(401, 'Google sign-in failed: account has no email');
  }
  if (!payload.email_verified) {
    throw new ApiError(401, 'Google sign-in failed: email address is not verified');
  }

  return {
    googleId: payload.sub,
    email: payload.email.trim().toLowerCase(),
    name: payload.name || payload.email.split('@')[0],
  };
}
