// components/telephony/CallOptionsModal.tsx
'use client';

/**
 * "Call Log" chooser on the loan details page:
 *   - Call with dialer: dials the loan's phone number through TelVoIP; when the call
 *     ends the "Record call log" popup opens pre-filled.
 *   - Record call log only: the existing manual form.
 */
import React, { useEffect, useState } from 'react';
import { ClipboardList, Loader2, PhoneCall, PhoneOff } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { useTelephony } from './TelephonyProvider';
import type { DialerLoanContext } from '@/types/telephony';

interface InstallmentOption {
  id?: string;
  installment_id: number;
  due_date?: string | null;
  balance?: number | string;
}

interface CallOptionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRecordOnly: () => void;
  loan: DialerLoanContext;
  installments: InstallmentOption[];
  defaultInstallmentId?: string | null;
}

export default function CallOptionsModal({
  isOpen, onClose, onRecordOnly, loan, installments, defaultInstallmentId,
}: CallOptionsModalProps) {
  const { me, phase, busy, error: dialerError, startLoanCall } = useTelephony();
  const [mode, setMode] = useState<'choose' | 'dial'>('choose');
  const [phone, setPhone] = useState(loan.phone_number || '');
  const [installmentId, setInstallmentId] = useState<string>(defaultInstallmentId || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode('choose');
      setPhone(loan.phone_number || '');
      setInstallmentId(defaultInstallmentId || '');
      setError(null);
    }
  }, [isOpen, loan.phone_number, defaultInstallmentId]);

  const dialerBlockedReason = !me
    ? 'Checking dialer…'
    : !me.configured
      ? 'The dialer is not configured on the server yet.'
      : !me.has_extension
        ? 'No phone extension is linked to your account. Ask an administrator to link one.'
        : busy
          ? 'You are already on a call.'
          : null;

  const handleCall = async () => {
    if (!phone.trim()) {
      setError('Phone number is required');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await startLoanCall({ loan, installmentId: installmentId || null, phoneNumber: phone.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the call');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Call Log" size="sm" isLoading={submitting}>
      {mode === 'choose' ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            {loan.customer_name} · Loan {loan.loan_id}
          </p>

          <button
            type="button"
            disabled={!!dialerBlockedReason}
            onClick={() => setMode('dial')}
            className="flex w-full items-start gap-3 rounded-lg border border-gray-200 p-4 text-left transition hover:border-emerald-400 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-gray-200 disabled:hover:bg-transparent"
          >
            {dialerBlockedReason ? (
              <PhoneOff className="mt-0.5 h-5 w-5 text-gray-400" />
            ) : (
              <PhoneCall className="mt-0.5 h-5 w-5 text-emerald-600" />
            )}
            <span>
              <span className="block font-medium text-gray-900">Call with dialer</span>
              <span className="block text-sm text-gray-600">
                {dialerBlockedReason || `Dial ${loan.phone_number || 'the customer'} from your extension ${me?.extension}. The call log opens pre-filled when the call ends.`}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => { onClose(); onRecordOnly(); }}
            className="flex w-full items-start gap-3 rounded-lg border border-gray-200 p-4 text-left transition hover:border-blue-400 hover:bg-blue-50"
          >
            <ClipboardList className="mt-0.5 h-5 w-5 text-blue-600" />
            <span>
              <span className="block font-medium text-gray-900">Record call log only</span>
              <span className="block text-sm text-gray-600">
                Log a call made outside the system (e.g. from a mobile phone).
              </span>
            </span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Phone number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2"
            />
            <p className="mt-1 text-xs text-gray-500">Taken from the loan. Change it only to call an alternative number.</p>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Installment</label>
            <select
              value={installmentId}
              onChange={(e) => setInstallmentId(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2"
            >
              <option value="">Current month installment (default)</option>
              {installments.filter((i) => i.id).map((i) => (
                <option key={i.id} value={i.id}>
                  #{i.installment_id}
                  {i.due_date ? ` · due ${new Date(i.due_date).toLocaleDateString()}` : ''}
                  {i.balance !== undefined ? ` · bal KSh ${Number(i.balance).toLocaleString()}` : ''}
                </option>
              ))}
            </select>
          </div>

          {phase === 'connecting' && (
            <p className="flex items-center gap-2 text-sm text-gray-600">
              <Loader2 className="h-4 w-4 animate-spin" /> Connecting softphone…
            </p>
          )}
          {(error || dialerError) && <p className="text-sm text-red-600">{error || dialerError}</p>}
          <p className="text-xs text-gray-500">Your browser will ask for microphone access the first time.</p>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setMode('choose')} disabled={submitting}>
              Back
            </Button>
            <Button
              type="button"
              className="bg-emerald-600 hover:bg-emerald-700"
              onClick={handleCall}
              disabled={submitting || !!dialerBlockedReason}
            >
              <PhoneCall className="mr-2 h-4 w-4" />
              {submitting ? 'Starting…' : 'Call'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
