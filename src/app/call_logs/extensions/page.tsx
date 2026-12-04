'use client';

/**
 * Admin: link collection officers to TelVoIP SIP extensions.
 * Lists the extensions on the TelVoIP account (Voice - Users & Extensions) and lets an
 * admin link an existing one to an officer, unlink it, or provision a new one.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link2, Link2Off, Plus, RefreshCw } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { apiClient } from '@/lib/api';
import { apiErrorMessage } from '@/types/telephony';

interface OfficerLink {
  id: string;
  officer: number;
  officer_details: { id: number; username: string; first_name: string; last_name: string; email: string };
  extension: string;
  display_name: string;
  is_active: boolean;
  linked_by_username: string | null;
  updated_at: string;
}

interface TelvoipExtension {
  extension: string;
  display_name: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  domain: string | null;
  user: { id: number; first_name: string | null; last_name: string | null; email: string | null } | null;
  linked_officer: OfficerLink | null;
}

interface Officer {
  id: number;
  username: string;
  first_name?: string;
  last_name?: string;
  email?: string;
}

const officerName = (o: { first_name?: string; last_name?: string; username: string }) =>
  `${o.first_name || ''} ${o.last_name || ''}`.trim() || o.username;

export default function PhoneExtensionsPage() {
  const [extensions, setExtensions] = useState<TelvoipExtension[]>([]);
  const [links, setLinks] = useState<OfficerLink[]>([]);
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyExt, setBusyExt] = useState<string | null>(null);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [provisionOfficer, setProvisionOfficer] = useState('');
  const [provisionMsisdn, setProvisionMsisdn] = useState('');
  const [provisioning, setProvisioning] = useState(false);

  const client = apiClient.getClient();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ext, off] = await Promise.all([
        client.get<{ extensions: TelvoipExtension[]; links: OfficerLink[] }>('/loan-processor/telephony/extensions/'),
        client.get('/users/?role=collection_officer&page_size=100'),
      ]);
      setExtensions(ext.data.extensions);
      setLinks(ext.data.links);
      setOfficers(off.data?.results || off.data || []);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load extensions'));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => { load(); }, [load]);

  const linkedOfficerIds = useMemo(() => new Set(links.map((l) => l.officer)), [links]);
  const unlinkedOfficers = officers.filter((o) => !linkedOfficerIds.has(o.id));

  const linkExtension = async (extension: string) => {
    const officer = selection[extension];
    if (!officer) return;
    setBusyExt(extension);
    setError(null);
    try {
      await client.post('/loan-processor/telephony/officer-extensions/', { officer: Number(officer), extension });
      setSelection((s) => ({ ...s, [extension]: '' }));
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not link extension'));
    } finally {
      setBusyExt(null);
    }
  };

  const unlink = async (link: OfficerLink) => {
    if (!window.confirm(`Unlink extension ${link.extension} from ${officerName(link.officer_details)}? They will no longer be able to use the dialer.`)) return;
    setBusyExt(link.extension);
    try {
      await client.delete(`/loan-processor/telephony/officer-extensions/${link.officer}/`);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not unlink extension'));
    } finally {
      setBusyExt(null);
    }
  };

  const provision = async () => {
    setProvisioning(true);
    setError(null);
    try {
      await client.post('/loan-processor/telephony/officer-extensions/provision/', {
        officer: Number(provisionOfficer), msisdn: provisionMsisdn,
      });
      setProvisionOpen(false);
      setProvisionOfficer('');
      setProvisionMsisdn('');
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not provision extension'));
    } finally {
      setProvisioning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Phone Extensions</h1>
          <p className="text-sm text-gray-500">Link each collection officer to the TelVoIP extension they dial from.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh
          </Button>
          <Button className="bg-blue-600 hover:bg-blue-700" onClick={() => setProvisionOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />New extension
          </Button>
        </div>
      </div>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <Card>
        <CardContent className="p-4">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b text-left text-gray-500">
                <tr>
                  <th className="py-2 pr-4">Extension</th>
                  <th className="py-2 pr-4">TelVoIP name</th>
                  <th className="py-2 pr-4">TelVoIP user</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Linked officer</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {extensions.length === 0 && !loading && (
                  <tr><td colSpan={6} className="py-6 text-center text-gray-500">No extensions on the TelVoIP account.</td></tr>
                )}
                {extensions.map((e) => (
                  <tr key={e.extension} className="border-b last:border-0">
                    <td className="py-2 pr-4 font-mono">{e.extension}</td>
                    <td className="py-2 pr-4">{e.display_name || '—'}</td>
                    <td className="py-2 pr-4">{e.user ? `${e.user.first_name || ''} ${e.user.last_name || ''}`.trim() || e.user.email : <span className="text-gray-400">Unassigned</span>}</td>
                    <td className="py-2 pr-4">
                      <span className={`rounded-full px-2 py-0.5 text-xs ${e.status === 'ACTIVE' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>{e.status}</span>
                    </td>
                    <td className="py-2 pr-4">
                      {e.linked_officer ? (
                        <span className="font-medium">{officerName(e.linked_officer.officer_details)}</span>
                      ) : (
                        <select
                          value={selection[e.extension] || ''}
                          onChange={(ev) => setSelection((s) => ({ ...s, [e.extension]: ev.target.value }))}
                          disabled={e.status !== 'ACTIVE'}
                          className="rounded-md border border-gray-300 px-2 py-1"
                        >
                          <option value="">Select officer…</option>
                          {unlinkedOfficers.map((o) => <option key={o.id} value={o.id}>{officerName(o)}</option>)}
                        </select>
                      )}
                    </td>
                    <td className="py-2">
                      {e.linked_officer ? (
                        <Button size="sm" variant="outline" onClick={() => unlink(e.linked_officer!)} disabled={busyExt === e.extension}>
                          <Link2Off className="mr-1 h-4 w-4" />Unlink
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => linkExtension(e.extension)}
                                disabled={!selection[e.extension] || busyExt === e.extension}>
                          <Link2 className="mr-1 h-4 w-4" />Link
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Modal isOpen={provisionOpen} onClose={() => setProvisionOpen(false)} title="New extension" size="sm" isLoading={provisioning}>
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Creates a TelVoIP user with a new SIP extension for the officer and links it.
            This uses a seat on your TelVoIP subscription.
          </p>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Officer</span>
            <select value={provisionOfficer} onChange={(e) => setProvisionOfficer(e.target.value)}
                    className="w-full rounded-md border border-gray-300 px-3 py-2">
              <option value="">Select officer…</option>
              {unlinkedOfficers.map((o) => <option key={o.id} value={o.id}>{officerName(o)}{o.email ? '' : ' (no email)'}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">Officer phone number (MSISDN)</span>
            <input value={provisionMsisdn} onChange={(e) => setProvisionMsisdn(e.target.value)} placeholder="2547XXXXXXXX"
                   className="w-full rounded-md border border-gray-300 px-3 py-2" />
          </label>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setProvisionOpen(false)} disabled={provisioning}>Cancel</Button>
            <Button className="bg-blue-600 hover:bg-blue-700" onClick={provision}
                    disabled={!provisionOfficer || !provisionMsisdn || provisioning}>
              {provisioning ? 'Creating…' : 'Create & link'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
