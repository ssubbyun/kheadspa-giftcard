'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardList,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Unlock,
  UserPlus,
} from 'lucide-react';
import { getErrorMessage } from '@/lib/barcode';
import type {
  AdminClientView,
  AdminLocationSummary,
  ScalpChartRecord,
  ScalpType,
} from '@/types/admin';
import type { BranchId } from '@/types/booking';

interface ClientsChartPanelProps {
  authHeaders: Record<string, string>;
  locations: AdminLocationSummary[];
  canReadClientPii: boolean;
  canWriteClients: boolean;
  lang: 'ko' | 'en';
}

export default function ClientsChartPanel({
  authHeaders,
  locations,
  canReadClientPii,
  canWriteClients,
  lang,
}: ClientsChartPanelProps) {
  const [clients, setClients] = useState<AdminClientView[]>([]);
  const [locationFilter, setLocationFilter] = useState<'all' | BranchId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Create Client drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLocationId, setNewLocationId] = useState<BranchId>(
    locations[0]?.id || 'manhattan'
  );
  const [newAllergies, setNewAllergies] = useState('');
  const [newScalpSummary, setNewScalpSummary] = useState('');
  const [newPackageCredits, setNewPackageCredits] = useState(0);
  const [creating, setCreating] = useState(false);

  // Selected client detail & charts
  const [selectedClient, setSelectedClient] = useState<AdminClientView | null>(null);
  const [charts, setCharts] = useState<ScalpChartRecord[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Editable clinical attributes
  const [editAllergies, setEditAllergies] = useState('');
  const [editScalpSummary, setEditScalpSummary] = useState('');
  const [editNoShowCount, setEditNoShowCount] = useState(0);
  const [editBlocked, setEditBlocked] = useState(false);
  const [editCredits, setEditCredits] = useState(0);
  const [savingEdit, setSavingEdit] = useState(false);

  // Add SOAP chart form
  const [chartScalpType, setChartScalpType] = useState<ScalpType>('normal');
  const [chartRedness, setChartRedness] = useState<0 | 1 | 2 | 3>(0);
  const [chartS, setChartS] = useState('');
  const [chartO, setChartO] = useState('');
  const [chartA, setChartA] = useState('');
  const [chartP, setChartP] = useState('');
  const [chartProducts, setChartProducts] = useState('');
  const [savingChart, setSavingChart] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams();
    if (locationFilter !== 'all') qs.set('locationId', locationFilter);
    if (searchQuery.trim()) qs.set('search', searchQuery.trim());

    fetch(`/api/admin/clients?${qs.toString()}`, {
      cache: 'no-store',
      headers: authHeaders,
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) {
          setErrorMsg(
            typeof data.error === 'string' ? data.error : 'Failed to load clients.'
          );
          setLoading(false);
          return;
        }
        setErrorMsg('');
        setClients(Array.isArray(data.clients) ? (data.clients as AdminClientView[]) : []);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg(lang === 'ko' ? '고객 목록 조회 네트워크 오류' : 'Network error loading clients');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authHeaders, locationFilter, searchQuery, reloadTick, lang]);

  const loadClientDetail = async (clientId: string) => {
    setDetailLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/admin/clients/${encodeURIComponent(clientId)}`, {
        cache: 'no-store',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to load client detail.'
        );
      }
      const cli = data.client as AdminClientView;
      setSelectedClient(cli);
      setCharts(Array.isArray(data.charts) ? (data.charts as ScalpChartRecord[]) : []);
      setEditAllergies((cli.allergies || []).join(', '));
      setEditScalpSummary(cli.scalpSummary || '');
      setEditNoShowCount(cli.noShowCount || 0);
      setEditBlocked(Boolean(cli.onlineBookingBlocked));
      setEditCredits(cli.packageCredits || 0);
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, 'Failed to load client detail'));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/clients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          fullName: newName.trim(),
          email: newEmail.trim() || undefined,
          phone: newPhone.trim() || undefined,
          homeLocationId: newLocationId,
          allergies: newAllergies
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          scalpSummary: newScalpSummary.trim(),
          packageCredits: Number(newPackageCredits) || 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to create client.'
        );
      }
      setCreateOpen(false);
      setNewName('');
      setNewEmail('');
      setNewPhone('');
      setNewAllergies('');
      setNewScalpSummary('');
      setNewPackageCredits(0);
      setSuccessMsg(
        lang === 'ko' ? '고객 프로필이 등록되었습니다.' : 'Client profile created.'
      );
      setReloadTick((t) => t + 1);
      if (data.client?.id) {
        await loadClientDetail(String(data.client.id));
      }
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, 'Failed to create client'));
    } finally {
      setCreating(false);
    }
  };

  const handleSaveClientClinical = async () => {
    if (!selectedClient) return;
    setSavingEdit(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(
        `/api/admin/clients/${encodeURIComponent(selectedClient.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({
            allergies: editAllergies
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            scalpSummary: editScalpSummary.trim(),
            noShowCount: Number(editNoShowCount) || 0,
            onlineBookingBlocked: editBlocked,
            packageCredits: Number(editCredits) || 0,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to update client.'
        );
      }
      setSelectedClient(data.client as AdminClientView);
      setSuccessMsg(
        lang === 'ko' ? '고객 임상·크레딧 정보가 저장되었습니다.' : 'Client clinical details updated.'
      );
      setReloadTick((t) => t + 1);
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, 'Failed to update client'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateSoapChart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return;
    setSavingChart(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(
        `/api/admin/clients/${encodeURIComponent(selectedClient.id)}/charts`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({
            locationId: selectedClient.homeLocationId,
            scalpType: chartScalpType,
            rednessLevel: chartRedness,
            subjective: chartS.trim(),
            objective: chartO.trim(),
            assessment: chartA.trim(),
            plan: chartP.trim(),
            productRecommendations: chartProducts
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to save scalp chart.'
        );
      }
      setChartS('');
      setChartO('');
      setChartA('');
      setChartP('');
      setChartProducts('');
      setSuccessMsg(
        lang === 'ko' ? '두피 SOAP 차트가 저장되었습니다.' : 'Scalp SOAP chart saved.'
      );
      await loadClientDetail(selectedClient.id);
      setReloadTick((t) => t + 1);
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, 'Failed to save scalp chart'));
    } finally {
      setSavingChart(false);
    }
  };

  return (
    <section
      data-testid="admin-clients-panel"
      className="bg-white rounded-3xl border border-[#ece0d8] p-5 sm:p-6 shadow-sm space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#775a19]">
            Phase 2 · CRM &amp; Scalp SOAP Charts
          </span>
          <h2 className="font-serif-luxury text-2xl text-[#061910]">
            {lang === 'ko' ? '고객 CRM 및 두피 차트' : 'Clients & Scalp Charts'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="clients-pii-policy-badge"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${
              canReadClientPii
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-amber-50 text-amber-800 border border-amber-200'
            }`}
          >
            {canReadClientPii ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>
              {canReadClientPii
                ? lang === 'ko'
                  ? '실명·연락처 열람 허용'
                  : 'Contact PII Unmasked'
                : lang === 'ko'
                  ? '개인정보 마스킹 보호중'
                  : 'Contact PII Masked'}
            </span>
          </span>

          {canWriteClients && (
            <button
              type="button"
              data-testid="clients-new-btn"
              onClick={() => setCreateOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#061910] text-white text-xs font-semibold cursor-pointer hover:bg-[#1b2e24]"
            >
              <UserPlus className="w-3.5 h-3.5 text-[#ffdea5]" />
              <span>{lang === 'ko' ? '신규 고객 등록' : 'New Client'}</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* New Client Form */}
      {createOpen && canWriteClients && (
        <form
          onSubmit={handleCreateClient}
          data-testid="clients-create-form"
          className="p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs"
        >
          <div>
            <label className="block font-semibold mb-1 text-[#061910]">
              {lang === 'ko' ? '고객 성함 *' : 'Full Name *'}
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Jane Kim"
              className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1 text-[#061910]">
              {lang === 'ko' ? '이메일' : 'Email'}
            </label>
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="jane@example.com"
              className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1 text-[#061910]">
              {lang === 'ko' ? '휴대폰 번호' : 'Phone'}
            </label>
            <input
              type="text"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="5513054770"
              className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1 text-[#061910]">
              {lang === 'ko' ? '주 방문 지점' : 'Home Studio'}
            </label>
            <select
              value={newLocationId}
              onChange={(e) => setNewLocationId(e.target.value as BranchId)}
              className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
            >
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {lang === 'ko' ? loc.nameKo : loc.nameEn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1 text-[#061910]">
              {lang === 'ko' ? '알레르기 / 주의 성분 (쉼표 구분)' : 'Allergies (comma separated)'}
            </label>
            <input
              type="text"
              value={newAllergies}
              onChange={(e) => setNewAllergies(e.target.value)}
              placeholder="Tea Tree, Rosemary"
              className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1 text-[#061910]">
              {lang === 'ko' ? '초기 패키지 크레딧' : 'Package Credits'}
            </label>
            <input
              type="number"
              min={0}
              max={500}
              value={newPackageCredits}
              onChange={(e) => setNewPackageCredits(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold mb-1 text-[#061910]">
              {lang === 'ko' ? '초기 두피·컨디션 요약' : 'Initial Scalp Summary'}
            </label>
            <input
              type="text"
              value={newScalpSummary}
              onChange={(e) => setNewScalpSummary(e.target.value)}
              placeholder={lang === 'ko' ? '지성 두피, 목/어깨 긴장' : 'Oily crown, neck tension'}
              className="w-full px-3 py-2 rounded-lg border border-[#d6c9bf] bg-white"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={creating}
              className="flex-1 py-2 px-4 rounded-lg bg-[#061910] text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {creating ? (lang === 'ko' ? '저장 중...' : 'Saving...') : lang === 'ko' ? '고객 저장' : 'Save Client'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#7a827d] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setLoading(true);
              setSearchQuery(e.target.value);
            }}
            placeholder={
              canReadClientPii
                ? lang === 'ko'
                  ? '성함, 이메일, 연락처, 알레르기 검색...'
                  : 'Search name, email, phone, allergy...'
                : lang === 'ko'
                  ? '마스킹 라벨, 두피 요약, 알레르기 검색...'
                  : 'Search masked label, scalp summary, allergy...'
            }
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#d6c9bf] bg-[#fff8f5] text-xs"
          />
        </div>
        <select
          value={locationFilter}
          onChange={(e) => {
            setLoading(true);
            setLocationFilter(e.target.value as 'all' | BranchId);
          }}
          className="px-3 py-2 rounded-xl border border-[#d6c9bf] bg-white text-xs font-semibold"
        >
          <option value="all">{lang === 'ko' ? '허용 지점 전체' : 'All Scoped Studios'}</option>
          {locations.map((loc) => (
            <option key={loc.id} value={loc.id}>
              {lang === 'ko' ? loc.nameKo : loc.nameEn}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setReloadTick((t) => t + 1);
          }}
          className="p-2 rounded-xl border border-[#d6c9bf] bg-white hover:bg-[#fef1e9] cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_1.35fr] gap-5 items-start">
        {/* Client Directory List */}
        <div className="space-y-2.5">
          {clients.length === 0 ? (
            <div className="p-8 rounded-2xl border border-dashed border-[#d6c9bf] text-center text-xs text-[#737874]">
              {lang === 'ko'
                ? '조건에 맞는 고객 프로필이 없습니다.'
                : 'No matching client profiles found.'}
            </div>
          ) : (
            clients.map((cli) => {
              const isSelected = selectedClient?.id === cli.id;
              return (
                <button
                  key={cli.id}
                  type="button"
                  data-testid={`client-card-${cli.id}`}
                  onClick={() => loadClientDetail(cli.id)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'border-[#061910] bg-[#fef1e9]'
                      : 'border-[#ece0d8] bg-white hover:border-[#775a19]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#061910]">
                      {cli.contact?.fullName || cli.maskedLabel}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="px-2 py-0.5 rounded bg-stone-100 text-[10px] font-semibold text-stone-700">
                        {cli.homeLocationId}
                      </span>
                      {cli.onlineBookingBlocked && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                          <Ban className="w-2.5 h-2.5" />
                          {lang === 'ko' ? '예약차단' : 'Blocked'}
                        </span>
                      )}
                      {cli.packageCredits > 0 && (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                          {cli.packageCredits} {lang === 'ko' ? '크레딧' : 'Credits'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-[#5c6560]">
                    {cli.contact
                      ? `${cli.contact.email || '—'} · ${cli.contact.phone || '—'}`
                      : `${cli.maskedEmail} · ${cli.maskedPhone}`}
                  </div>
                  {(cli.allergies.length > 0 || cli.scalpSummary) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
                      {cli.allergies.map((alg) => (
                        <span
                          key={alg}
                          className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 font-semibold"
                        >
                          ⚠ {alg}
                        </span>
                      ))}
                      {cli.scalpSummary && (
                        <span className="text-[#775a19] truncate">{cli.scalpSummary}</span>
                      )}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Selected Client Detail & Scalp SOAP Charts */}
        <div className="rounded-2xl border border-[#ece0d8] bg-[#fffaf6] p-4 sm:p-5 space-y-5">
          {detailLoading ? (
            <div className="py-10 text-center text-xs text-[#737874]">
              {lang === 'ko' ? '고객 상세·차트 불러오는 중...' : 'Loading client & charts...'}
            </div>
          ) : !selectedClient ? (
            <div className="py-10 text-center text-xs text-[#737874]">
              {lang === 'ko'
                ? '왼쪽 목록에서 고객을 선택하면 알레르기, 노쇼·예약 차단, 패키지 크레딧 및 두피 SOAP 차트를 관리할 수 있습니다.'
                : 'Select a client on the left to view or add Scalp SOAP Charts, allergies, credits, and no-show flags.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#ece0d8]">
                <div>
                  <h3 className="text-base font-bold text-[#061910]">
                    {selectedClient.contact?.fullName || selectedClient.maskedLabel}
                  </h3>
                  <p className="text-xs text-[#5c6560]">
                    {selectedClient.contact
                      ? `${selectedClient.contact.email || '—'} · ${selectedClient.contact.phone || '—'}`
                      : `${selectedClient.maskedEmail} · ${selectedClient.maskedPhone}`}
                  </p>
                </div>
                <div className="text-right text-[11px] text-[#5c6560]">
                  <div>
                    {lang === 'ko' ? '총 방문' : 'Visits'}:{' '}
                    <strong className="text-[#061910]">{selectedClient.totalVisits}</strong>
                  </div>
                  <div>
                    {lang === 'ko' ? '노쇼' : 'No-Shows'}:{' '}
                    <strong className="text-rose-700">{selectedClient.noShowCount}</strong>
                  </div>
                </div>
              </div>

              {/* Clinical Flags & Credits Editor (Front Desk / Manager / Owner / HQ only) */}
              {canWriteClients ? (
                <div className="p-3.5 rounded-xl bg-white border border-[#ece0d8] space-y-3 text-xs">
                  <div className="font-bold text-[#061910] flex items-center gap-1.5">
                    <ClipboardList className="w-3.5 h-3.5 text-[#775a19]" />
                    <span>{lang === 'ko' ? '임상 주의·노쇼·크레딧 관리' : 'Clinical & Account Controls'}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        {lang === 'ko' ? '알레르기 (쉼표 구분)' : 'Allergies'}
                      </label>
                      <input
                        type="text"
                        value={editAllergies}
                        onChange={(e) => setEditAllergies(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        {lang === 'ko' ? '두피 요약' : 'Scalp Summary'}
                      </label>
                      <input
                        type="text"
                        value={editScalpSummary}
                        onChange={(e) => setEditScalpSummary(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        {lang === 'ko' ? '패키지 크레딧' : 'Package Credits'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={editCredits}
                        onChange={(e) => setEditCredits(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        {lang === 'ko' ? '누적 노쇼 횟수' : 'No-Show Count'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={editNoShowCount}
                        onChange={(e) => setEditNoShowCount(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="inline-flex items-center gap-2 font-semibold text-rose-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editBlocked}
                        onChange={(e) => setEditBlocked(e.target.checked)}
                      />
                      <span>
                        {lang === 'ko'
                          ? '온라인 셀프 예약 차단 (전화 문의만 허용)'
                          : 'Block Online Self-Booking'}
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={handleSaveClientClinical}
                      className="px-3.5 py-1.5 rounded-lg bg-[#061910] text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {savingEdit
                        ? lang === 'ko'
                          ? '저장 중...'
                          : 'Saving...'
                        : lang === 'ko'
                          ? '프로필 저장'
                          : 'Update Client'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  {lang === 'ko'
                    ? '시술자(TECHNICIAN) 계정은 고객 개인정보 마스킹 및 두피 SOAP 차트 기록 모드로 동작합니다.'
                    : 'Technician view: client PII is masked and SOAP chart logging is enabled.'}
                </div>
              )}

              {/* Add Scalp SOAP Chart Form (Enabled for ALL roles including TECHNICIAN) */}
              <form
                onSubmit={handleCreateSoapChart}
                data-testid="clients-soap-form"
                className="p-3.5 rounded-xl bg-white border border-[#ece0d8] space-y-2.5 text-xs"
              >
                <div className="font-bold text-[#061910] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#775a19]" />
                  <span>{lang === 'ko' ? '신규 두피 SOAP 차트 기록' : 'Add Scalp SOAP Chart'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={chartScalpType}
                    onChange={(e) => setChartScalpType(e.target.value as ScalpType)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                  >
                    <option value="normal">{lang === 'ko' ? '두피 타입: 정상' : 'Scalp: Normal'}</option>
                    <option value="oily">{lang === 'ko' ? '두피 타입: 지성' : 'Scalp: Oily'}</option>
                    <option value="dry">{lang === 'ko' ? '두피 타입: 건성' : 'Scalp: Dry'}</option>
                    <option value="sensitive">{lang === 'ko' ? '두피 타입: 민감성' : 'Scalp: Sensitive'}</option>
                    <option value="combination">{lang === 'ko' ? '두피 타입: 복합성' : 'Scalp: Combination'}</option>
                  </select>
                  <select
                    value={chartRedness}
                    onChange={(e) => setChartRedness(Number(e.target.value) as 0 | 1 | 2 | 3)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                  >
                    <option value={0}>{lang === 'ko' ? '발적 0 (없음)' : 'Redness 0 (None)'}</option>
                    <option value={1}>{lang === 'ko' ? '발적 1 (경미)' : 'Redness 1 (Mild)'}</option>
                    <option value={2}>{lang === 'ko' ? '발적 2 (보통)' : 'Redness 2 (Moderate)'}</option>
                    <option value={3}>{lang === 'ko' ? '발적 3 (높음)' : 'Redness 3 (High)'}</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={chartS}
                    onChange={(e) => setChartS(e.target.value)}
                    placeholder="S (Subjective / 고객 호소)"
                    className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                  />
                  <input
                    type="text"
                    value={chartO}
                    onChange={(e) => setChartO(e.target.value)}
                    placeholder="O (Objective / 관찰 소견)"
                    className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                  />
                  <input
                    type="text"
                    value={chartA}
                    onChange={(e) => setChartA(e.target.value)}
                    placeholder="A (Assessment / 평가)"
                    className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                  />
                  <input
                    type="text"
                    value={chartP}
                    onChange={(e) => setChartP(e.target.value)}
                    placeholder="P (Plan / 시술·홈케어 계획)"
                    className="px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={chartProducts}
                    onChange={(e) => setChartProducts(e.target.value)}
                    placeholder={lang === 'ko' ? '추천 제품 (쉼표 구분)' : 'Recommended products (comma separated)'}
                    className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-[#d6c9bf]"
                  />
                  <button
                    type="submit"
                    disabled={savingChart}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#775a19] text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{savingChart ? (lang === 'ko' ? '저장 중...' : 'Saving...') : lang === 'ko' ? '차트 저장' : 'Save Chart'}</span>
                  </button>
                </div>
              </form>

              {/* Charts Timeline */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold text-[#061910]">
                  {lang === 'ko' ? `누적 두피 SOAP 차트 (${charts.length}건)` : `Scalp SOAP Chart History (${charts.length})`}
                </div>
                {charts.length === 0 ? (
                  <p className="text-[11px] text-[#737874]">
                    {lang === 'ko' ? '아직 기록된 SOAP 차트가 없습니다.' : 'No SOAP charts recorded yet.'}
                  </p>
                ) : (
                  charts.map((ch) => (
                    <div
                      key={ch.id}
                      className="p-3 rounded-xl bg-white border border-[#ece0d8] text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#775a19] font-semibold">
                        <span>
                          {ch.technicianName} · {ch.locationId}
                          {ch.scalpType ? ` · ${ch.scalpType}` : ''}
                          {ch.rednessLevel !== undefined ? ` · Redness ${ch.rednessLevel}/3` : ''}
                        </span>
                        <span className="font-mono text-[#7a827d]">{ch.createdAt.slice(0, 10)}</span>
                      </div>
                      {ch.subjective && <div><strong>S:</strong> {ch.subjective}</div>}
                      {ch.objective && <div><strong>O:</strong> {ch.objective}</div>}
                      {ch.assessment && <div><strong>A:</strong> {ch.assessment}</div>}
                      {ch.plan && <div><strong>P:</strong> {ch.plan}</div>}
                      {ch.productRecommendations && ch.productRecommendations.length > 0 && (
                        <div className="text-[11px] text-emerald-800 font-medium pt-0.5">
                          Rx: {ch.productRecommendations.join(', ')}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
