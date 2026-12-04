// types/telephony.ts -- TelVoIP dialer integration

export interface TelephonyMe {
  configured: boolean;
  has_extension: boolean;
  extension: string | null;
  display_name: string | null;
  is_admin: boolean;
}

/** Shape expected by @telvoip/webphone-react's WebphoneProvider `credentials` prop. */
export interface WebphoneCredentials {
  sipUsername: string;
  sipPassword: string;
  sipDomain: string;
  sipWsUrl: string;
  sipDisplayName?: string;
  sipIceServers?: RTCIceServer[];
  sipIceTransportPolicy?: RTCIceTransportPolicy;
}

export type DialerCallStatus =
  | 'initiated' | 'answered' | 'no_answer' | 'busy' | 'rejected' | 'failed' | 'cancelled';

export interface DialerCall {
  id: string;
  officer: number;
  officer_details?: { id: number; username: string; first_name: string; last_name: string; email: string };
  /** null for an inbound call not yet linked to a loan */
  main_loan: string | null;
  loan_id: string | null;
  customer_name: string | null;
  installment: string | null;
  installment_number: number | null;
  phone_number: string;
  extension: string;
  direction: 'in' | 'out';
  direction_display: string;
  status: DialerCallStatus;
  status_display: string;
  initiated_at: string;
  answered_at: string | null;
  ended_at: string | null;
  duration_seconds: number;
  ring_seconds: number | null;
  sip_status_code: number | null;
  end_cause: string;
  failure_kind: string;
  provider_call_id: string;
  telvoip_log_id: number | null;
  is_logged: boolean;
  call_log_id: string | null;
  suggested_outcome: string | null;
}

/** Loan context the dialer keeps so the wrap-up popup can be shown on any page. */
export interface DialerLoanContext {
  id: string;
  loan_id: string;
  customer_name: string;
  phone_number: string;
  total_outstanding?: number;
  [key: string]: unknown;
}

export interface StartLoanCallParams {
  loan: DialerLoanContext;
  installmentId?: string | null;
  phoneNumber: string;
}

export const formatSeconds = (total: number | null | undefined): string => {
  const s = Math.max(0, Math.round(total || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};

/** Best-effort user-facing message from an axios/DRF error. */
export const apiErrorMessage = (err: unknown, fallback: string): string => {
  const e = err as { response?: { data?: { error?: string; detail?: string } }; message?: string } | null;
  return e?.response?.data?.error || e?.response?.data?.detail || e?.message || fallback;
};

/** A loan returned by /telephony/lookup/ (incoming caller ID / linking an inbound call). */
export interface LookupLoan {
  id: string;
  loan_id: string;
  customer_name: string;
  phone_number: string;
  total_outstanding: number;
  status_text: string;
  is_active: boolean;
  assigned_officer: string | null;
  current_installment_id: string | null;
  installments: {
    id: string;
    installment_id: number;
    due_date: string | null;
    balance: number;
    is_current_month: boolean;
    paid_off: boolean;
  }[];
}

export interface LookupResponse {
  phone: string;
  normalized: string;
  results: LookupLoan[];
}

/** Digits of a SIP URI / display string ('sip:+254712...@pbx' -> '254712...'). */
export const numberFromSip = (value?: string | null): string => {
  if (!value) return '';
  const m = /sips?:([^@;>]+)/i.exec(value);
  return (m ? m[1] : value).replace(/\D/g, '');
};

