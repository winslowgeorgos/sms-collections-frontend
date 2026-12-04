export const API_BASE_URL = 'http://localhost:8000/api/collections';
//export const API_BASE_URL = 'http://br.choice-bank.com:8000/api/collections';

export const OUT_API_BASE_URL = 'http://localhost:8000/api/collections';
export const NOTIFY_BASE_URL = 'http://localhost:8000/api/notifications'; // Default to internal API URL
export const OUT_NOTIFY_BASE_URL = 'http://localhost:8000/api/notifications'; // Default to internal API URL


export const AUTH_TOKEN_KEY = 'auth_tokens';
export const USER_KEY = 'user';
export const USER_DETAILS_KEY = 'user_details'; // Add this line
// ---- TelVoIP dialer ----
// How numbers are sent to the PBX: 'e164' (+254712345678), 'national' (0712345678) or 'preserve'.
export const TELVOIP_DIAL_FORMAT: 'e164' | 'national' | 'preserve' = 'e164';
// Country used to interpret local numbers such as 0712... / 712...
export const TELVOIP_DEFAULT_COUNTRY = 'KE' as const;
// If the softphone hasn't registered this long after "Call", the attempt is marked failed.
export const TELVOIP_REGISTER_TIMEOUT_MS = 20_000;
