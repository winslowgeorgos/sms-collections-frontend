// components/telephony/WebphoneShell.tsx
// Loaded client-side only (next/dynamic, ssr:false) -- JsSIP/WebRTC need `window`.
'use client';

import React, { useEffect, useRef } from 'react';
import {
  Dialer,
  WebphoneProvider,
  useSip,
  type SipCallSummary,
  type SipCredentialsInput,
} from '@telvoip/webphone-react';
import '@telvoip/webphone-react/style.css';
import { TELVOIP_DEFAULT_COUNTRY, TELVOIP_DIAL_FORMAT } from '@/lib/constants';

export interface DialRequest {
  nonce: number;
  target: string;
}

export interface ShellCallState {
  registered: boolean;
  callStatus: string;
  /** 'in' | 'out' | null */
  direction: string | null;
  duration: number;
  lastError: string | null;
  /** Other party: SIP URI and display name (caller for inbound calls) */
  remoteUri: string | null;
  remoteName: string | null;
}

interface WebphoneShellProps {
  credentials: SipCredentialsInput;
  dialRequest: DialRequest | null;
  onDialStarted: (nonce: number) => void;
  onDialFailed: (nonce: number, error: string) => void;
  onCallSummary: (summary: SipCallSummary) => void;
  onStateChange: (state: ShellCallState) => void;
  onRegistrationFailed: (cause?: unknown) => void;
}

const NOT_READY = /not registered|reconnecting|not initialised|connection changed/i;
const DIAL_RETRIES = 6;
const DIAL_RETRY_MS = 500;

/** Places queued dial requests once registered and reports call state upward. */
function DialerBridge({
  dialRequest, onDialStarted, onDialFailed, onStateChange,
}: Pick<WebphoneShellProps, 'dialRequest' | 'onDialStarted' | 'onDialFailed' | 'onStateChange'>) {
  const sip = useSip();
  const handled = useRef<number | null>(null);

  const registered = !!sip?.state.registered;
  const callStatus = sip?.state.callStatus ?? 'idle';
  const direction = sip?.state.direction ?? null;
  const duration = sip?.state.duration ?? 0;
  const lastError = sip?.state.lastError ?? null;
  const remote = sip?.state.remoteIdentity || sip?.state.pendingCallRemote || null;
  const remoteUri = remote?.uri ?? null;
  const remoteName = remote?.displayName ?? null;

  useEffect(() => {
    onStateChange({ registered, callStatus, direction, duration, lastError, remoteUri, remoteName });
  }, [registered, callStatus, direction, duration, lastError, remoteUri, remoteName, onStateChange]);

  // The package's stable startCall() reads its client through a ref that is refreshed
  // in the provider's own effect, which runs AFTER this child effect. Calling it in the
  // same commit that flips `registered` hits the previous (unregistered) client and
  // throws "Webphone is not registered". So dial on the next tick, and retry briefly
  // while the package reports it is still (re)connecting.
  const actions = sip?.actions;
  useEffect(() => {
    if (!actions || !dialRequest || !registered) return;
    if (handled.current === dialRequest.nonce) return;
    handled.current = dialRequest.nonce;
    const { nonce, target } = dialRequest;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const attempt = (triesLeft: number) => {
      timer = setTimeout(() => {
        if (cancelled) return;
        actions
          .startCall(target)
          .then(() => onDialStarted(nonce))
          .catch((err: unknown) => {
            const message = err instanceof Error ? err.message : String(err);
            if (!cancelled && triesLeft > 0 && NOT_READY.test(message)) {
              attempt(triesLeft - 1);
            } else {
              onDialFailed(nonce, message);
            }
          });
      }, triesLeft === DIAL_RETRIES ? 0 : DIAL_RETRY_MS);
    };
    attempt(DIAL_RETRIES);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [actions, dialRequest, registered, onDialStarted, onDialFailed]);

  return null;
}

export default function WebphoneShell(props: WebphoneShellProps) {
  return (
    <WebphoneProvider
      credentials={props.credentials}
      onCallSummary={props.onCallSummary}
      onRegistrationFailed={props.onRegistrationFailed}
      dialTargetFormat={TELVOIP_DIAL_FORMAT}
      defaultCallingCountry={TELVOIP_DEFAULT_COUNTRY}
    >
      <DialerBridge
        dialRequest={props.dialRequest}
        onDialStarted={props.onDialStarted}
        onDialFailed={props.onDialFailed}
        onStateChange={props.onStateChange}
      />
      <Dialer draggable corner="bottom-right" />
    </WebphoneProvider>
  );
}
