'use client';

/**
 * Call-center analytics for the TelVoIP dialer + call logs.
 * Admins: whole call center, officer leaderboard, TelVoIP account figures; pick an
 * officer to drill in. Officers: their own numbers (the backend enforces this).
 */
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { PhoneCall, PhoneIncoming, PhoneOutgoing, PhoneMissed, Clock, AlertTriangle, RefreshCw, Users, Handshake, Timer } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/api';
import { apiErrorMessage, formatSeconds } from '@/types/telephony';

interface DialerBlock {
  outbound_calls: number; outbound_answered: number; outbound_answer_rate: number;
  inbound_calls: number; inbound_answered: number; inbound_missed: number; inbound_answer_rate: number;
  inbound_linked_to_loan: number; technical_failures?: number;
  total_calls: number; answered: number; no_answer: number; busy: number; rejected: number;
  cancelled: number; failed: number; in_progress: number; unlogged_calls: number; answer_rate: number;
  total_talk_seconds: number; total_talk_minutes: number; avg_talk_seconds: number;
  avg_ring_seconds: number; unique_loans_called: number;
}
interface CallLogBlock {
  total_logs: number; dialer_logs: number; manual_logs: number; successful_contacts: number;
  contact_rate: number; promises_to_pay: number; promise_rate: number; follow_ups_set: number;
  avg_logged_duration_seconds: number;
  outcome_breakdown: { outcome: string; label: string; count: number; percentage: number }[];
  payment_promises: { count: number; amount: number; kept: number; kept_rate: number };
}
interface OfficerRow {
  officer_id: number; username: string; full_name: string; dialer_calls: number; answered: number;
  answer_rate: number; talk_minutes: number; avg_talk_seconds: number; unlogged_calls: number;
  calls_placed: number; calls_received: number; calls_missed: number;
  loans_called: number; call_logs: number; contacts: number; promises: number; contact_rate: number;
}
interface TelvoipBlock {
  configured: boolean;
  summary?: Record<string, number | string | null> | null;
  billed_minutes?: string; summary_error?: string; usage_error?: string;
}
interface Analytics {
  period: { start: string; end: string };
  officer_id: number | null;
  dialer: DialerBlock;
  call_logs: CallLogBlock;
  daily_trend: { date: string; dialer_calls: number; answered: number; talk_minutes: number; call_logs: number }[];
  hourly_distribution: { hour: number; label: string; calls: number; answered: number }[];
  officers?: OfficerRow[];
  top_loans?: { main_loan__loan_id: string; main_loan__customer_name: string; calls: number; answered: number; talk: number }[];
  recent_calls?: {
    id: string; initiated_at: string; direction: 'in' | 'out'; status: string; duration_seconds: number; phone_number: string;
    main_loan__loan_id: string | null; main_loan__customer_name: string | null; installment__installment_id: number | null;
    call_log_id: string | null;
  }[];
  telvoip?: TelvoipBlock;
  officer?: { id: number; username: string; full_name: string; extension: string | null };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

function Kpi({ icon: Icon, label, value, sub, tone = 'text-gray-900' }: {
  icon: React.ElementType; label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-sm text-gray-500"><Icon className="h-4 w-4" />{label}</div>
        <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
        {sub && <div className="mt-0.5 text-xs text-gray-500">{sub}</div>}
      </CardContent>
    </Card>
  );
}

function CallCenterAnalytics() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const officerParam = searchParams.get('officer') || '';

  const today = new Date();
  const [startDate, setStartDate] = useState(iso(new Date(today.getTime() - 29 * 86400000)));
  const [endDate, setEndDate] = useState(iso(today));
  const [data, setData] = useState<Analytics | null>(null);
  const [officers, setOfficers] = useState<OfficerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = apiClient.getClient();
      const params = new URLSearchParams({ start_date: startDate, end_date: endDate });
      const url = officerParam
        ? `/loan-processor/telephony/analytics/officers/${officerParam}/?${params}`
        : `/loan-processor/telephony/analytics/?${params}`;
      const res = await client.get<Analytics>(url);
      setData(res.data);
      if (res.data.officers) setOfficers(res.data.officers);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load analytics'));
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, officerParam]);

  useEffect(() => { load(); }, [load]);

  const setOfficer = (id: string) => {
    router.push(id ? `/call_logs/analytics?officer=${id}` : '/call_logs/analytics');
  };

  const statusBars = useMemo(() => data ? [
    { name: 'Answered', value: data.dialer.answered },
    { name: 'No answer', value: data.dialer.no_answer },
    { name: 'Busy', value: data.dialer.busy },
    { name: 'Rejected', value: data.dialer.rejected },
    { name: 'Cancelled', value: data.dialer.cancelled },
    { name: 'Failed', value: data.dialer.failed },
  ] : [], [data]);

  const tv = data?.telvoip;
  const tvs = tv?.summary || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">
            {data?.officer ? `Call Analytics — ${data.officer.full_name}` : 'Call Center Analytics'}
          </h1>
          <p className="text-sm text-gray-500">
            Dialer calls and call logs
            {data?.officer?.extension ? ` · extension ${data.officer.extension}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {officers.length > 0 && (
            <label className="text-sm">
              <span className="mb-1 block text-gray-600">Officer</span>
              <select value={officerParam} onChange={(e) => setOfficer(e.target.value)}
                      className="rounded-md border border-gray-300 px-3 py-2">
                <option value="">All officers</option>
                {officers.map((o) => <option key={o.officer_id} value={o.officer_id}>{o.full_name}</option>)}
              </select>
            </label>
          )}
          <label className="text-sm">
            <span className="mb-1 block text-gray-600">From</span>
            <input type="date" value={startDate} max={endDate} onChange={(e) => setStartDate(e.target.value)}
                   className="rounded-md border border-gray-300 px-3 py-2" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-gray-600">To</span>
            <input type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)}
                   className="rounded-md border border-gray-300 px-3 py-2" />
          </label>
          <Button variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh
          </Button>
        </div>
      </div>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {!data && loading && <div className="text-sm text-gray-500">Loading…</div>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Kpi icon={PhoneOutgoing} label="Calls placed" value={data.dialer.outbound_calls.toLocaleString()}
                 sub={`${data.dialer.outbound_answer_rate}% picked up · ${data.dialer.unique_loans_called} loans`} />
            <Kpi icon={PhoneIncoming} label="Calls received" value={data.dialer.inbound_answered.toLocaleString()}
                 sub={`${data.dialer.inbound_answer_rate}% of ${data.dialer.inbound_calls} incoming answered`} />
            <Kpi icon={PhoneMissed} label="Missed incoming" value={data.dialer.inbound_missed}
                 tone={data.dialer.inbound_missed > 0 ? 'text-red-600' : 'text-gray-900'}
                 sub={`${data.dialer.inbound_linked_to_loan} received calls linked to a loan`} />
            <Kpi icon={PhoneCall} label="All softphone calls" value={data.dialer.total_calls.toLocaleString()}
                 sub={`${data.dialer.answered} connected`} />
            <Kpi icon={Clock} label="Talk time" value={`${data.dialer.total_talk_minutes.toLocaleString()} min`}
                 sub={`avg ${formatSeconds(data.dialer.avg_talk_seconds)} · ring ${formatSeconds(data.dialer.avg_ring_seconds)}`} />
            <Kpi icon={AlertTriangle} label="Unlogged calls" value={data.dialer.unlogged_calls}
                 tone={data.dialer.unlogged_calls > 0 ? 'text-amber-600' : 'text-gray-900'}
                 sub="calls with no call log yet" />
            <Kpi icon={Users} label="Call logs" value={data.call_logs.total_logs.toLocaleString()}
                 sub={`${data.call_logs.dialer_logs} dialer · ${data.call_logs.manual_logs} manual`} />
            <Kpi icon={Users} label="Contact rate" value={`${data.call_logs.contact_rate}%`}
                 sub={`${data.call_logs.successful_contacts} customers reached`} />
            <Kpi icon={Handshake} label="Promises to pay" value={data.call_logs.payment_promises.count}
                 sub={`KSh ${data.call_logs.payment_promises.amount.toLocaleString()} · ${data.call_logs.payment_promises.kept_rate}% kept`} />
            <Kpi icon={Timer} label="Follow-ups set" value={data.call_logs.follow_ups_set} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardContent className="p-4">
                <h3 className="mb-3 font-medium">Daily activity</h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.daily_trend}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} fontSize={12} />
                      <YAxis allowDecimals={false} fontSize={12} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="dialer_calls" name="Dialer calls" stroke="#2563eb" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="answered" name="Answered" stroke="#059669" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="call_logs" name="Call logs" stroke="#d97706" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <h3 className="mb-3 font-medium">Dialer call results</h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={statusBars} layout="vertical" margin={{ left: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} fontSize={12} />
                      <YAxis type="category" dataKey="name" fontSize={12} width={80} />
                      <Tooltip />
                      <Bar dataKey="value" name="Calls" fill="#2563eb" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardContent className="p-4">
                <h3 className="mb-3 font-medium">Calls by hour of day</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.hourly_distribution}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" fontSize={11} interval={1} />
                      <YAxis allowDecimals={false} fontSize={12} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="calls" name="Calls" fill="#93c5fd" />
                      <Bar dataKey="answered" name="Answered" fill="#059669" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <h3 className="mb-3 font-medium">Call log outcomes</h3>
                {data.call_logs.outcome_breakdown.length === 0 ? (
                  <p className="text-sm text-gray-500">No call logs in this period.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.call_logs.outcome_breakdown.map((o) => (
                      <li key={o.outcome}>
                        <div className="flex justify-between text-sm">
                          <span>{o.label}</span>
                          <span className="tabular-nums text-gray-600">{o.count} · {o.percentage}%</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded bg-gray-100">
                          <div className="h-1.5 rounded bg-blue-500" style={{ width: `${o.percentage}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {data.officers && data.officers.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <h3 className="mb-3 font-medium">Collection officers</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="border-b text-left text-gray-500">
                      <tr>
                        <th className="py-2 pr-4">Officer</th>
                        <th className="py-2 pr-4 text-right">Placed</th>
                        <th className="py-2 pr-4 text-right">Pick-up rate</th>
                        <th className="py-2 pr-4 text-right">Received</th>
                        <th className="py-2 pr-4 text-right">Missed</th>
                        <th className="py-2 pr-4 text-right">Talk (min)</th>
                        <th className="py-2 pr-4 text-right">Avg talk</th>
                        <th className="py-2 pr-4 text-right">Loans</th>
                        <th className="py-2 pr-4 text-right">Call logs</th>
                        <th className="py-2 pr-4 text-right">Contact rate</th>
                        <th className="py-2 pr-4 text-right">Promises</th>
                        <th className="py-2 text-right">Unlogged</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.officers.map((o) => (
                        <tr key={o.officer_id} className="border-b last:border-0 hover:bg-gray-50">
                          <td className="py-2 pr-4">
                            <button className="font-medium text-blue-600 hover:underline" onClick={() => setOfficer(String(o.officer_id))}>
                              {o.full_name}
                            </button>
                          </td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.calls_placed}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.answer_rate}%</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.calls_received}</td>
                          <td className={`py-2 pr-4 text-right tabular-nums ${o.calls_missed ? 'text-red-600' : ''}`}>{o.calls_missed}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.talk_minutes}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{formatSeconds(o.avg_talk_seconds)}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.loans_called}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.call_logs}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.contact_rate}%</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{o.promises}</td>
                          <td className={`py-2 text-right tabular-nums ${o.unlogged_calls ? 'font-medium text-amber-600' : ''}`}>{o.unlogged_calls}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {data.recent_calls && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardContent className="p-4">
                  <h3 className="mb-3 font-medium">Recent calls</h3>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="border-b text-left text-gray-500">
                        <tr><th className="py-2 pr-4">Time</th><th className="py-2 pr-4">Type</th><th className="py-2 pr-4">Loan</th><th className="py-2 pr-4">Inst.</th>
                          <th className="py-2 pr-4">Result</th><th className="py-2 pr-4 text-right">Talk</th><th className="py-2">Logged</th></tr>
                      </thead>
                      <tbody>
                        {data.recent_calls.map((c) => (
                          <tr key={c.id} className="border-b last:border-0">
                            <td className="py-2 pr-4 whitespace-nowrap">{new Date(c.initiated_at).toLocaleString()}</td>
                            <td className="py-2 pr-4">{c.direction === 'in' ? 'Received' : 'Placed'}</td>
                            <td className="py-2 pr-4">
                              {c.main_loan__loan_id ? (
                                <>
                                  <Link href={`/loans/${c.main_loan__loan_id}`} className="text-blue-600 hover:underline">{c.main_loan__loan_id}</Link>
                                  <span className="block text-xs text-gray-500">{c.main_loan__customer_name}</span>
                                </>
                              ) : (
                                <span className="text-gray-500">{c.phone_number || 'Unknown'} · not linked</span>
                              )}
                            </td>
                            <td className="py-2 pr-4">{c.installment__installment_id ? `#${c.installment__installment_id}` : '—'}</td>
                            <td className="py-2 pr-4 capitalize">{c.status.replace('_', ' ')}</td>
                            <td className="py-2 pr-4 text-right tabular-nums">{formatSeconds(c.duration_seconds)}</td>
                            <td className="py-2">{c.call_log_id
                              ? <Link href={`/call_logs/${c.call_log_id}`} className="text-blue-600 hover:underline">View</Link>
                              : <span className="text-amber-600">No</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <h3 className="mb-3 font-medium">Most-called loans</h3>
                  <ul className="space-y-2 text-sm">
                    {(data.top_loans || []).map((l) => (
                      <li key={l.main_loan__loan_id} className="flex justify-between gap-2">
                        <span className="truncate">{l.main_loan__customer_name} <span className="text-gray-400">· {l.main_loan__loan_id}</span></span>
                        <span className="tabular-nums text-gray-600">{l.calls} ({l.answered} ans.)</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </div>
          )}

          {tv && tv.configured && (
            <Card>
              <CardContent className="p-4">
                <h3 className="mb-1 font-medium">TelVoIP account (all calls on the PBX)</h3>
                <p className="mb-3 text-xs text-gray-500">Reported by TelVoIP for the whole account, including calls not placed from this system.</p>
                {tv.summary_error && <p className="text-sm text-red-600">Analytics: {tv.summary_error}</p>}
                {tvs && (
                  <div className="grid grid-cols-2 gap-4 text-sm md:grid-cols-6">
                    <div><p className="text-gray-500">Total calls</p><p className="text-lg font-semibold tabular-nums">{String(tvs.total_calls ?? 0)}</p></div>
                    <div><p className="text-gray-500">Outbound</p><p className="text-lg font-semibold tabular-nums">{String(tvs.outbound_calls ?? 0)}</p></div>
                    <div><p className="text-gray-500">Answered</p><p className="text-lg font-semibold tabular-nums">{String(tvs.answered_calls ?? 0)}</p></div>
                    <div><p className="text-gray-500">Outbound missed</p><p className="text-lg font-semibold tabular-nums">{Math.round(Number(tvs.missed_rate_outbound ?? 0) * 100)}%</p></div>
                    <div><p className="text-gray-500">Avg duration</p><p className="text-lg font-semibold tabular-nums">{formatSeconds(Number(tvs.average_duration_seconds ?? 0))}</p></div>
                    <div><p className="text-gray-500">Billed minutes</p><p className="text-lg font-semibold tabular-nums">{tv.billed_minutes ?? '—'}</p></div>
                  </div>
                )}
                {tv.usage_error && <p className="mt-2 text-xs text-red-600">Usage: {tv.usage_error}</p>}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

export default function CallCenterAnalyticsPage() {
  // useSearchParams needs a Suspense boundary in the App Router
  return (
    <Suspense fallback={<div className="text-sm text-gray-500">Loading…</div>}>
      <CallCenterAnalytics />
    </Suspense>
  );
}
