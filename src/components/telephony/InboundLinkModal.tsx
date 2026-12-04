// components/telephony/InboundLinkModal.tsx
'use client';

/**
 * Wrap-up step for a RECEIVED call: the officer picks which loan and installment the
 * call was about (callers matching the loan phone number are listed first; any loan
 * can be searched), then the pre-filled "Record call log" form opens.
 */
import React, { useEffect, useState } from 'react';
import { PhoneIncoming, Search } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/api';
import {
  apiErrorMessage, formatSeconds, type DialerCall, type LookupLoan, type LookupResponse,
} from '@/types/telephony';

interface InboundLinkModalProps {
  isOpen: boolean;
  call: DialerCall;
  onClose: () => void;
  onContinue: (loan: LookupLoan, installmentId: string | null) => void;
}

export default function InboundLinkModal({ isOpen, call, onClose, onContinue }: InboundLinkModalProps) {
  const [matches, setMatches] = useState<LookupLoan[]>([]);
  const [results, setResults] = useState<LookupLoan[] | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<LookupLoan | null>(null);
  const [installmentId, setInstallmentId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = (loan: LookupLoan) => {
    setSelected(loan);
    const fromCall = loan.id === call.main_loan ? call.installment : null;
    setInstallmentId(fromCall || loan.current_installment_id || '');
  };

  // Loans whose phone number matches the caller
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    apiClient.getClient()
      .get<LookupResponse>('/loan-processor/telephony/lookup/', { params: { phone: call.phone_number } })
      .then((res) => {
        if (cancelled) return;
        setMatches(res.data.results);
        const preset = res.data.results.find((l) => l.id === call.main_loan)
          || (res.data.results.length === 1 ? res.data.results[0] : null);
        if (preset) choose(preset);
      })
      .catch((err) => !cancelled && setError(apiErrorMessage(err, 'Could not look up the caller')));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, call.id]);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getClient()
        .get<LookupResponse>('/loan-processor/telephony/lookup/', { params: { q: query.trim() } });
      setResults(res.data.results);
    } catch (err) {
      setError(apiErrorMessage(err, 'Search failed'));
    } finally {
      setLoading(false);
    }
  };

  const LoanRow = ({ loan }: { loan: LookupLoan }) => (
    <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${selected?.id === loan.id ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 hover:bg-gray-50'}`}>
      <input type="radio" name="loan" className="mt-1" checked={selected?.id === loan.id} onChange={() => choose(loan)} />
      <span className="flex-1">
        <span className="block font-medium text-gray-900">{loan.customer_name}</span>
        <span className="block text-gray-600">
          Loan {loan.loan_id} · {loan.phone_number} · KSh {loan.total_outstanding.toLocaleString()} outstanding
        </span>
        <span className="block text-xs text-gray-500">
          {loan.status_text}{loan.assigned_officer ? ` · assigned to ${loan.assigned_officer}` : ''}
        </span>
      </span>
    </label>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Link received call to a loan" size="md" isLoading={loading}>
      <div className="space-y-4">
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <p className="flex items-center gap-2 font-medium"><PhoneIncoming className="h-4 w-4" /> Call from {call.phone_number || 'unknown number'}</p>
          <p className="mt-1">
            Received by {call.officer_details?.username || 'you'} · {new Date(call.initiated_at).toLocaleString()} · talk time {formatSeconds(call.duration_seconds)}
          </p>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-gray-700">
            {matches.length ? 'Loans with this phone number' : 'No loan has this phone number — search below'}
          </p>
          <div className="space-y-2">
            {matches.map((l) => <LoanRow key={l.id} loan={l} />)}
          </div>
        </div>

        <form onSubmit={search} className="flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by loan ID, customer name, phone or ID number"
            className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
          <Button type="submit" variant="outline" disabled={loading || !query.trim()}>
            <Search className="mr-1 h-4 w-4" />Search
          </Button>
        </form>
        {results && (
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {results.length === 0 && <p className="text-sm text-gray-500">No loans found.</p>}
            {results.filter((l) => !matches.some((m) => m.id === l.id)).map((l) => <LoanRow key={l.id} loan={l} />)}
          </div>
        )}

        {selected && (
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Installment</label>
            <select value={installmentId} onChange={(e) => setInstallmentId(e.target.value)}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm">
              <option value="">No specific installment</option>
              {selected.installments.map((i) => (
                <option key={i.id} value={i.id}>
                  #{i.installment_id}
                  {i.due_date ? ` · due ${new Date(i.due_date).toLocaleDateString()}` : ''}
                  {` · bal KSh ${i.balance.toLocaleString()}`}
                  {i.is_current_month ? ' · current month' : ''}
                  {i.paid_off ? ' · paid' : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Later</Button>
          <Button type="button" className="bg-emerald-600 hover:bg-emerald-700" disabled={!selected}
                  onClick={() => selected && onContinue(selected, installmentId || null)}>
            Continue to call log
          </Button>
        </div>
      </div>
    </Modal>
  );
}
