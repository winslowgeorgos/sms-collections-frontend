// components/telephony/TelephonyProvider.tsx
'use client';

/**
 * App-wide TelVoIP softphone.
 *
 * - Lives in the root layout so a call survives navigation between pages.
 * - Officers with a linked extension are connected automatically so they can RECEIVE
 *   calls; the "Phone" chip lets them go On Break (disconnects) / Available.
 * - SIP credentials come from our backend and are kept in memory only.
 *
 * Outbound: the call is registered with the backend before dialling (who / loan /
 *   installment), finished with the softphone's end-of-call summary, then the
 *   "Record call log" popup opens pre-filled.
 * Inbound: the caller's number is looked up against loans while it rings; when the
 *   call ends it is recorded against the officer who received it, and (if answered)
 *   the officer links it to a loan + installment and records the call log.
 */
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { SipCallSummary } from '@telvoip/webphone-react';
import { Coffee, Phone, PhoneCall, PhoneIncoming, PhoneMissed, PhoneOff } from 'lucide-react';
import { apiClient } from '@/lib/api';
import { useAuth } from '@/context/auth-context';
import { TELVOIP_REGISTER_TIMEOUT_MS } from '@/lib/constants';
import CreateCallLogModal from '@/components/call_logs/CreateCallLogModal';
import type { LoanDetails } from '@/app/loans/[id]/page';
import { apiErrorMessage as errorMessage, numberFromSip } from '@/types/telephony';
import type {
  DialerCall, DialerLoanContext, LookupLoan, LookupResponse, StartLoanCallParams, TelephonyMe,
  WebphoneCredentials,
} from '@/types/telephony';
import type { DialRequest, ShellCallState } from './WebphoneShell';
import InboundLinkModal from './InboundLinkModal';

const WebphoneShell = dynamic(() => import('./WebphoneShell'), { ssr: false });

export const CALL_LOGGED_EVENT = 'telephony:call-logged';

type Phase = 'unavailable' | 'idle' | 'connecting' | 'ready' | 'error';

interface ActiveCall {
  call: DialerCall;
  loan: DialerLoanContext;
}

/** A finished call waiting for its call log. loan=null: inbound, not linked yet. */
interface WrapUp {
  call: DialerCall;
  loan: DialerLoanContext | null;
  installmentId: string | null;
}

/** Incoming call in progress (tracked from the softphone state). */
interface InboundTrack {
  number: string;
  name: string | null;
  receivedAt: string;
  answered: boolean;
  duration: number;
  sawLive: boolean;
}

interface TelephonyContextValue {
  me: TelephonyMe | null;
  phase: Phase;
  error: string | null;
  /** True while an outbound dialer call is being set up or is in progress. */
  busy: boolean;
  shell: ShellCallState | null;
  /** Connected and able to receive calls. */
  online: boolean;
  /** Unlogged call waiting for its call log (popup closed without saving). */
  pendingWrapUp: WrapUp | null;
  startLoanCall: (params: StartLoanCallParams) => Promise<void>;
  setAvailable: (available: boolean) => Promise<void>;
  openWrapUp: () => void;
  refreshMe: () => Promise<void>;
}

const TelephonyContext = createContext<TelephonyContextValue | null>(null);

export const useTelephony = () => {
  const ctx = useContext(TelephonyContext);
  if (!ctx) throw new Error('useTelephony must be used within TelephonyProvider');
  return ctx;
};

const LIVE = ['dialing', 'ringing', 'connecting', 'in-call', 'incoming'];
const DONE = ['ended', 'failed', 'idle'];

/** Map the webphone's end-of-call summary to our backend payload. */
function summaryToPayload(s: SipCallSummary) {
  const duration = Math.round(s.durationSeconds ?? 0);
  const timeline = (s.timeline || {}) as Record<string, string | null>;
  return {
    session_id: s.sessionId,
    provider_call_id: s.callSid,
    status: s.status,
    answered: duration > 0 || !!timeline.accepted || !!timeline.confirmed,
    ended_at: s.endedAt,
    duration_seconds: duration,
    sip_status_code: s.sip?.statusCode ?? null,
    end_cause: s.sip?.cause ?? null,
    failure_kind: s.sip?.failureKind ? String(s.sip.failureKind) : null,
    raw_summary: {
      status: s.status,
      direction: s.direction,
      durationSeconds: s.durationSeconds,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      remoteIdentity: s.remoteIdentity,
      sip: { cause: s.sip?.cause, statusCode: s.sip?.statusCode, reason: s.sip?.reason, failureKind: s.sip?.failureKind },
      timeline: s.timeline,
      lastError: s.lastError,
    },
  };
}

const loanContext = (l: LookupLoan): DialerLoanContext => ({
  id: l.id,
  loan_id: l.loan_id,
  customer_name: l.customer_name,
  phone_number: l.phone_number,
  total_outstanding: l.total_outstanding,
});

export function TelephonyProvider({ children }: { children: React.ReactNode }) {
  const { userDetails } = useAuth();
  const userId = userDetails?.user?.id ?? null;
  // Keyed by user: logging out / switching user discards credentials and call state.
  return (
    <TelephonyInner key={userId ?? 'anonymous'} userId={userId}>
      {children}
    </TelephonyInner>
  );
}

function TelephonyInner({ children, userId }: { children: React.ReactNode; userId: number | string | null }) {
  const [me, setMe] = useState<TelephonyMe | null>(null);
  const [phase, setPhase] = useState<Phase>('unavailable');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<WebphoneCredentials | null>(null);
  const [wantOnline, setWantOnline] = useState(true);
  const [dialRequest, setDialRequest] = useState<DialRequest | null>(null);
  const [active, setActiveState] = useState<ActiveCall | null>(null);
  const [wrapUp, setWrapUp] = useState<WrapUp | null>(null);
  const [wrapUpOpen, setWrapUpOpen] = useState(false);
  const [shell, setShell] = useState<ShellCallState | null>(null);
  const [callerMatches, setCallerMatches] = useState<{ number: string; loans: LookupLoan[] } | null>(null);

  const activeRef = useRef<ActiveCall | null>(null);
  const finishingRef = useRef<string | null>(null);
  const sawLiveCallRef = useRef(false);
  const lastDurationRef = useRef(0);
  const inboundRef = useRef<InboundTrack | null>(null);
  const lookedUpRef = useRef<string | null>(null);
  const registerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inboundTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep a ref in sync for callbacks that run outside render (SIP events, timers)
  const setActive = useCallback((value: ActiveCall | null) => {
    activeRef.current = value;
    setActiveState(value);
  }, []);

  // ---- who am I (dialer availability) ----
  const loadMe = useCallback(
    () => apiClient.getClient().get<TelephonyMe>('/loan-processor/telephony/me/').then(
      (res) => {
        setMe(res.data);
        setPhase((p) => (res.data.configured && res.data.has_extension ? (p === 'unavailable' ? 'idle' : p) : 'unavailable'));
      },
      () => {
        setMe(null);
        setPhase('unavailable');
      },
    ),
    [],
  );
  const refreshMe = useCallback(async () => { await loadMe(); }, [loadMe]);

  useEffect(() => {
    if (userId) void loadMe();
  }, [userId, loadMe]);

  const fetchCredentials = useCallback(async () => {
    const res = await apiClient.getClient().get<{ credentials: WebphoneCredentials }>(
      '/loan-processor/telephony/credentials/',
    );
    return res.data.credentials;
  }, []);

  // ---- stay connected so officers can receive calls ----
  const canConnect = !!me?.configured && !!me?.has_extension;
  useEffect(() => {
    if (!canConnect || !wantOnline || credentials) return;
    let cancelled = false;
    fetchCredentials().then(
      (c) => {
        if (cancelled) return;
        setCredentials(c);
        setPhase((p) => (p === 'ready' ? p : 'connecting'));
      },
      (err) => {
        if (cancelled) return;
        setPhase('error');
        setError(errorMessage(err, 'Could not load your phone credentials'));
      },
    );
    return () => { cancelled = true; };
  }, [canConnect, wantOnline, credentials, fetchCredentials]);

  // ---- outbound: finishing a call (summary, failure, or fallback) ----
  // showWrapUp=false for technical failures (softphone never connected / dial error):
  // nothing was said to the customer, so the officer isn't asked for a call log.
  const finishCall = useCallback(async (payload: Record<string, unknown>, showWrapUp = true) => {
    const current = activeRef.current;
    if (!current || finishingRef.current === current.call.id) return;
    finishingRef.current = current.call.id;
    if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
    if (registerTimer.current) clearTimeout(registerTimer.current);
    let finished: DialerCall = current.call;
    try {
      const res = await apiClient.getClient().post<DialerCall>(
        `/loan-processor/telephony/calls/${current.call.id}/end/`, payload,
      );
      finished = res.data;
    } catch (err) {
      console.error('Failed to record end of call', err);
    }
    setActive(null);
    setDialRequest(null);
    sawLiveCallRef.current = false;
    lastDurationRef.current = 0;
    if (showWrapUp) {
      setWrapUp({ call: finished, loan: current.loan, installmentId: finished.installment });
      setWrapUpOpen(true);
    }
  }, [setActive]);

  // ---- inbound: record the received call ----
  const recordInbound = useCallback(async (payload: Record<string, unknown>) => {
    const track = inboundRef.current;
    if (!track) return;
    inboundRef.current = null;
    lookedUpRef.current = null;
    if (inboundTimer.current) clearTimeout(inboundTimer.current);
    setCallerMatches(null);
    try {
      const res = await apiClient.getClient().post<DialerCall>('/loan-processor/telephony/calls/inbound/', {
        remote_number: track.number,
        remote_name: track.name,
        received_at: track.receivedAt,
        ...payload,
      });
      const call = res.data;
      if (call.status === 'answered') {
        setWrapUp({ call, loan: null, installmentId: null });
        setWrapUpOpen(true);
      } else {
        setNotice(`Missed call from ${call.customer_name ? `${call.customer_name} (${call.phone_number})` : call.phone_number || 'unknown number'}`);
      }
    } catch (err) {
      console.error('Failed to record incoming call', err);
    }
  }, []);

  const handleCallSummary = useCallback((summary: SipCallSummary) => {
    if (summary.direction === 'in') {
      if (!inboundRef.current) {
        inboundRef.current = {
          number: numberFromSip(summary.remoteIdentity?.uri) || summary.remoteIdentity?.displayName || '',
          name: summary.remoteIdentity?.displayName ?? null,
          receivedAt: summary.startedAt || summary.endedAt,
          answered: false, duration: 0, sawLive: true,
        };
      }
      const cause = `${summary.status || ''} ${summary.sip?.cause || ''}`;
      recordInbound({
        ...summaryToPayload(summary),
        rejected_by_officer: /reject|decline/i.test(cause) && !(summary.durationSeconds),
      });
      return;
    }
    if (!activeRef.current) return;
    finishCall(summaryToPayload(summary));
  }, [finishCall, recordInbound]);

  const handleShellState = useCallback((state: ShellCallState) => {
    setShell(state);
    if (state.registered && registerTimer.current) {
      clearTimeout(registerTimer.current);
      registerTimer.current = null;
    }
    if (state.registered) setPhase((p) => (p === 'connecting' || p === 'idle' || p === 'error' ? 'ready' : p));

    // ---- inbound tracking ----
    const inbound = state.direction === 'in' || state.callStatus === 'incoming';
    if (inbound && LIVE.includes(state.callStatus) && !activeRef.current) {
      if (!inboundRef.current) {
        inboundRef.current = {
          number: numberFromSip(state.remoteUri) || state.remoteName || '',
          name: state.remoteName,
          receivedAt: new Date().toISOString(),
          answered: false, duration: 0, sawLive: true,
        };
      }
      if (state.callStatus === 'in-call') {
        inboundRef.current.answered = true;
        inboundRef.current.duration = state.duration;
      }
      if (inboundTimer.current) clearTimeout(inboundTimer.current);
    } else if (inboundRef.current && DONE.includes(state.callStatus)) {
      // Safety net: record from live state if no summary arrives
      const track = inboundRef.current;
      if (inboundTimer.current) clearTimeout(inboundTimer.current);
      inboundTimer.current = setTimeout(() => {
        recordInbound({
          answered: track.answered,
          duration_seconds: Math.round(track.duration),
          ended_at: new Date().toISOString(),
          end_cause: state.lastError || state.callStatus,
        });
      }, 4000);
    }

    // ---- outbound tracking ----
    if (!activeRef.current) return;
    if (['dialing', 'ringing', 'connecting', 'in-call'].includes(state.callStatus)) {
      sawLiveCallRef.current = true;
      if (state.callStatus === 'in-call') lastDurationRef.current = state.duration;
    }
    if (sawLiveCallRef.current && DONE.includes(state.callStatus)) {
      if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
      const duration = lastDurationRef.current;
      fallbackTimer.current = setTimeout(() => {
        finishCall({
          answered: duration > 0,
          duration_seconds: Math.round(duration),
          ended_at: new Date().toISOString(),
          end_cause: state.lastError || state.callStatus,
          status: state.callStatus,
        });
      }, 4000);
    }
  }, [finishCall, recordInbound]);

  // ---- caller ID: look up the ringing number against loans ----
  const ringingNumber = shell && (shell.callStatus === 'incoming' || shell.direction === 'in') && LIVE.includes(shell.callStatus)
    ? numberFromSip(shell.remoteUri) || shell.remoteName || ''
    : '';
  useEffect(() => {
    if (!ringingNumber || lookedUpRef.current === ringingNumber) return;
    lookedUpRef.current = ringingNumber;
    let cancelled = false;
    apiClient.getClient()
      .get<LookupResponse>('/loan-processor/telephony/lookup/', { params: { phone: ringingNumber } })
      .then((res) => { if (!cancelled) setCallerMatches({ number: ringingNumber, loans: res.data.results }); })
      .catch(() => { if (!cancelled) setCallerMatches({ number: ringingNumber, loans: [] }); });
    return () => { cancelled = true; };
  }, [ringingNumber]);

  const handleDialFailed = useCallback((_nonce: number, message: string) => {
    setError(message || 'Could not place the call');
    finishCall({ answered: false, duration_seconds: 0, end_cause: message, failure_kind: 'dial_error', status: 'failed' }, false);
  }, [finishCall]);

  const handleDialStarted = useCallback(() => setError(null), []);

  const handleRegistrationFailed = useCallback((cause?: unknown) => {
    setPhase('error');
    setError(`Softphone registration failed${cause ? `: ${String(cause)}` : ''}`);
    // Credentials may have been rotated -- fetch fresh ones on the next attempt.
    setCredentials(null);
    setWantOnline(false);
    if (activeRef.current) {
      finishCall({ answered: false, duration_seconds: 0, end_cause: 'registration_failed', failure_kind: 'registration', status: 'failed' }, false);
    }
  }, [finishCall]);

  // ---- availability (receive calls) ----
  const setAvailable = useCallback(async (available: boolean) => {
    if (!available && (activeRef.current || inboundRef.current)) {
      setError('Finish the current call before going on break.');
      return;
    }
    setError(null);
    setWantOnline(available);
    if (!available) {
      setCredentials(null); // unmounts the softphone -> stops receiving calls
      setShell(null);
      setPhase('idle');
    }
    // Keep TelVoIP's call-center queue status in step (no-op for officers not in a queue)
    apiClient.getClient()
      .post('/loan-processor/telephony/agent-status/', { status: available ? 'Available' : 'On Break' })
      .catch(() => undefined);
  }, []);

  // ---- outbound: start a call from a loan ----
  const startLoanCall = useCallback(async ({ loan, installmentId, phoneNumber }: StartLoanCallParams) => {
    if (activeRef.current) throw new Error('You are already on a call. Hang up first.');
    if (inboundRef.current) throw new Error('You are on an incoming call.');
    if (!me?.configured) throw new Error('The dialer is not configured. Contact an administrator.');
    if (!me?.has_extension) throw new Error('No phone extension is linked to your account. Ask an administrator.');
    setError(null);

    if (!credentials) {
      setPhase('connecting');
      try {
        setCredentials(await fetchCredentials());
        setWantOnline(true);
      } catch (err) {
        setPhase('error');
        throw new Error(errorMessage(err, 'Could not load your phone credentials'));
      }
    }

    let call: DialerCall;
    try {
      const res = await apiClient.getClient().post<DialerCall>('/loan-processor/telephony/calls/start/', {
        main_loan: loan.id,
        installment: installmentId || null,
        phone_number: phoneNumber,
      });
      call = res.data;
    } catch (err) {
      throw new Error(errorMessage(err, 'Could not start the call'));
    }
    finishingRef.current = null;
    sawLiveCallRef.current = false;
    lastDurationRef.current = 0;
    setActive({ call, loan });
    setDialRequest({ nonce: Date.now(), target: phoneNumber });

    if (registerTimer.current) clearTimeout(registerTimer.current);
    registerTimer.current = setTimeout(() => {
      if (activeRef.current?.call.id === call.id && !sawLiveCallRef.current) {
        setError('The softphone could not connect. Check your network/microphone and try again.');
        finishCall({ answered: false, duration_seconds: 0, end_cause: 'register_timeout', failure_kind: 'registration', status: 'failed' }, false);
      }
    }, TELVOIP_REGISTER_TIMEOUT_MS);
  }, [me, credentials, fetchCredentials, finishCall, setActive]);

  useEffect(() => () => {
    [registerTimer, fallbackTimer, inboundTimer].forEach((t) => t.current && clearTimeout(t.current));
  }, []);

  const handleCallLogged = useCallback(() => {
    const loanId = wrapUp?.loan?.loan_id;
    setWrapUp(null);
    setWrapUpOpen(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(CALL_LOGGED_EVENT, { detail: { loanId } }));
    }
  }, [wrapUp]);

  const online = !!credentials && !!shell?.registered;

  const value = useMemo<TelephonyContextValue>(() => ({
    me,
    phase,
    error,
    busy: !!active,
    shell,
    online,
    pendingWrapUp: wrapUp,
    startLoanCall,
    setAvailable,
    openWrapUp: () => wrapUp && setWrapUpOpen(true),
    refreshMe,
  }), [me, phase, error, active, shell, online, wrapUp, startLoanCall, setAvailable, refreshMe]);

  const wrapUpLabel = wrapUp?.loan?.customer_name || wrapUp?.call.customer_name || wrapUp?.call.phone_number;

  return (
    <TelephonyContext.Provider value={value}>
      {children}

      {credentials && (
        <WebphoneShell
          credentials={credentials}
          dialRequest={dialRequest}
          onDialStarted={handleDialStarted}
          onDialFailed={handleDialFailed}
          onCallSummary={handleCallSummary}
          onStateChange={handleShellState}
          onRegistrationFailed={handleRegistrationFailed}
        />
      )}

      {/* Phone availability chip */}
      {canConnect && (
        <button
          type="button"
          onClick={() => setAvailable(!wantOnline)}
          title={wantOnline ? 'Click to go on break (stop receiving calls)' : 'Click to become available'}
          className={`fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium shadow ${
            !wantOnline ? 'bg-gray-200 text-gray-700'
              : online ? 'bg-emerald-600 text-white'
                : phase === 'error' ? 'bg-red-600 text-white' : 'bg-amber-500 text-white'}`}
        >
          {!wantOnline ? <Coffee className="h-3.5 w-3.5" /> : online ? <Phone className="h-3.5 w-3.5" /> : <PhoneOff className="h-3.5 w-3.5" />}
          {!wantOnline ? 'On break' : online ? `Available · ext ${me?.extension}` : phase === 'error' ? 'Phone offline' : 'Connecting…'}
        </button>
      )}

      {/* Caller ID while an incoming call rings / is in progress */}
      {ringingNumber && callerMatches?.number === ringingNumber && (
        <div className="fixed right-4 top-20 z-50 w-80 rounded-lg border border-sky-200 bg-white p-4 shadow-xl">
          <p className="flex items-center gap-2 text-sm font-semibold text-sky-900">
            <PhoneIncoming className="h-4 w-4" /> Incoming call · {ringingNumber}
          </p>
          {callerMatches.loans.length === 0 ? (
            <p className="mt-2 text-sm text-gray-600">No loan found for this number. You can link the call to a loan after it ends.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {callerMatches.loans.slice(0, 3).map((l) => (
                <li key={l.id} className="text-sm">
                  <Link href={`/loans/${l.loan_id}`} className="font-medium text-blue-600 hover:underline">{l.customer_name}</Link>
                  <span className="block text-xs text-gray-600">
                    Loan {l.loan_id} · KSh {l.total_outstanding.toLocaleString()} outstanding
                    {l.assigned_officer ? ` · ${l.assigned_officer}` : ''}
                  </span>
                </li>
              ))}
              {callerMatches.loans.length > 3 && <li className="text-xs text-gray-500">+{callerMatches.loans.length - 3} more</li>}
            </ul>
          )}
        </div>
      )}

      {/* Wrap-up: inbound calls first get linked to a loan + installment */}
      {wrapUp && !wrapUp.loan && (
        <InboundLinkModal
          key={`link-${wrapUp.call.id}`}
          isOpen={wrapUpOpen}
          call={wrapUp.call}
          onClose={() => setWrapUpOpen(false)}
          onContinue={(loan, installmentId) => setWrapUp({ call: wrapUp.call, loan: loanContext(loan), installmentId })}
        />
      )}

      {/* Wrap-up: auto-filled call log */}
      {wrapUp && wrapUp.loan && (
        <CreateCallLogModal
          key={`${wrapUp.call.id}-${wrapUp.loan.id}-${wrapUp.installmentId}`}
          isOpen={wrapUpOpen}
          onClose={() => setWrapUpOpen(false)}
          onSuccess={handleCallLogged}
          prefillLoanId={wrapUp.loan.id}
          prefillInstallmentId={wrapUp.installmentId || undefined}
          fullLoanDetails={wrapUp.loan as unknown as LoanDetails['main_loan']}
          dialerCall={wrapUp.call}
        />
      )}

      {/* Reminder pill when the wrap-up popup was closed without saving */}
      {wrapUp && !wrapUpOpen && (
        <button
          type="button"
          onClick={() => setWrapUpOpen(true)}
          className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 flex items-center gap-2 rounded-full bg-amber-500 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-amber-600"
        >
          <PhoneCall className="h-4 w-4" />
          Record call log{wrapUp.call.direction === 'in' ? ' (received call)' : ''} for {wrapUpLabel}
        </button>
      )}

      {/* Messages: dialer errors and missed calls */}
      {(error || notice) && !active && (
        <div className="fixed bottom-20 left-1/2 z-40 flex max-w-lg -translate-x-1/2 items-start gap-3 rounded-lg bg-gray-900 px-4 py-3 text-sm text-white shadow-lg">
          {notice && !error ? <PhoneMissed className="mt-0.5 h-4 w-4 text-amber-400" /> : null}
          <span>{error ? `Phone: ${error}` : notice}</span>
          <button type="button" onClick={() => { setError(null); setNotice(null); }} className="font-semibold underline">
            Dismiss
          </button>
        </div>
      )}
    </TelephonyContext.Provider>
  );
}
