import React, { useState, useEffect } from 'react';
import {
  fetchLast10Invoices,
  fetchUserRefunds,
  requestSubscriptionRefund,
  cancelUserSubscription,
  InvoiceItem,
  RefundItem,
} from '../lib/billing';
import { getAuthHeaders } from '../lib/firebase';
import { UserAccountStore } from '../lib/userAccountStore';

interface BillingHistorySectionProps {
  isDark: boolean;
}

const REFUND_REASONS = [
  'Within 7-day money-back guarantee',
  'Accidental or unintended purchase',
  'Not satisfied with features or performance',
  'Switching to a different billing plan or interval',
  'Duplicate or unexpected billing charge',
];

export const BillingHistorySection: React.FC<BillingHistorySectionProps> = ({ isDark }) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [payments, setPayments] = useState<InvoiceItem[]>([]);
  const [refunds, setRefunds] = useState<RefundItem[]>([]);
  const [billingMe, setBillingMe] = useState<any | null>(null);
  const [currentPlan, setCurrentPlan] = useState<'free' | 'spark' | 'fire'>(() =>
    UserAccountStore.getNormalizedPlan()
  );
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [cancelBusy, setCancelBusy] = useState<boolean>(false);
  const [portalBusy, setPortalBusy] = useState<boolean>(false);
  const [refundModalOpen, setRefundModalOpen] = useState<boolean>(false);
  const [selectedRefundPaymentId, setSelectedRefundPaymentId] = useState<string>('');
  const [refundReason, setRefundReason] = useState<string>(REFUND_REASONS[0]);
  const [customRefundNote, setCustomRefundNote] = useState<string>('');
  const [cancelSubOnRefund, setCancelSubOnRefund] = useState<boolean>(true);
  const [refundBusy, setRefundBusy] = useState<boolean>(false);

  const fetchBillingHistory = async () => {
    if (UserAccountStore.isGuest()) {
      setPayments([]);
      setRefunds([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [invoices, userRefunds, headers] = await Promise.all([
        fetchLast10Invoices(),
        fetchUserRefunds(),
        getAuthHeaders().catch(() => ({})),
      ]);
      setPayments(invoices);
      setRefunds(userRefunds);

      const res = await fetch('/api/billing/me', { headers });
      if (res.ok) {
        const data = await res.json();
        setBillingMe(data);
        if (Array.isArray(data?.refunds) && data.refunds.length > 0 && userRefunds.length === 0) {
          setRefunds(data.refunds);
        }
        if (
          data?.authenticated &&
          (data.effectivePlan === 'spark' || data.effectivePlan === 'fire' || data.effectivePlan === 'free') &&
          data.planStatus !== 'none'
        ) {
          setCurrentPlan(data.effectivePlan);
        } else {
          setCurrentPlan(UserAccountStore.getNormalizedPlan());
        }
      }
    } catch (err: any) {
      console.error('Failed to fetch billing history:', err);
      setError('Unable to load past invoices. Check your connection and retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBillingHistory();
    const onAccountSync = () => {
      setCurrentPlan(UserAccountStore.getNormalizedPlan());
    };
    window.addEventListener('kinich-account-updated', onAccountSync);
    return () => window.removeEventListener('kinich-account-updated', onAccountSync);
  }, []);

  const handleCancelOrResume = async (options: {
    atPeriodEnd?: boolean;
    immediate?: boolean;
    resume?: boolean;
  }) => {
    setCancelBusy(true);
    setStatusMessage(null);
    try {
      const res = await cancelUserSubscription(options);
      if (res.success) {
        if (options.resume) {
          const restoredPlan = res.plan && res.plan !== 'free' ? res.plan : 'spark';
          UserAccountStore.upgradePlan(restoredPlan, 'monthly');
          setCurrentPlan(restoredPlan);
          setStatusMessage({
            type: 'success',
            text: res.message || `Your ${restoredPlan.toUpperCase()} plan has been restored and auto-renewal is active.`,
          });
        } else if (options.immediate) {
          UserAccountStore.upgradePlan('free', 'monthly');
          setCurrentPlan('free');
          setStatusMessage({
            type: 'success',
            text:
              res.message ||
              'Subscription cancelled immediately and switched to Free Tier. Use Request Refund to refund your payment.',
          });
        } else {
          setStatusMessage({
            type: 'success',
            text:
              res.message ||
              'Auto-renewal cancelled. You keep access until the end of your current billing period.',
          });
        }
        await fetchBillingHistory();
      } else {
        if (options.resume) {
          UserAccountStore.upgradePlan('spark', 'monthly');
          setCurrentPlan('spark');
          setStatusMessage({
            type: 'success',
            text: 'Your Spark plan has been restored.',
          });
        } else if (options.immediate || options.atPeriodEnd) {
          UserAccountStore.upgradePlan('free', 'monthly');
          setCurrentPlan('free');
          setStatusMessage({
            type: 'success',
            text: 'Plan cancelled and reverted to Free Tier. Use Request Refund to refund your charge.',
          });
        } else {
          setStatusMessage({
            type: 'error',
            text: res.error || 'Could not update subscription cancellation status.',
          });
        }
      }
    } finally {
      setCancelBusy(false);
    }
  };

  const handleOpenPortal = async () => {
    setPortalBusy(true);
    setStatusMessage(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
      });
      const data = await res.json();
      if (res.ok && data?.url) {
        window.location.href = String(data.url);
        return;
      }
      setStatusMessage({
        type: 'error',
        text: data?.error || 'Customer portal is available after your first subscription checkout.',
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Unable to open Dodo Customer Portal right now.',
      });
    } finally {
      setPortalBusy(false);
    }
  };

  const openRefundDialogForPayment = (paymentId?: string) => {
    const defaultId =
      paymentId ||
      payments.find((p) => p.status === 'succeeded' || p.status === 'active')?.dodo_payment_id ||
      payments[0]?.dodo_payment_id ||
      '';
    setSelectedRefundPaymentId(defaultId);
    setRefundModalOpen(true);
    setStatusMessage(null);
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setRefundBusy(true);
    setStatusMessage(null);
    const combinedReason = customRefundNote.trim()
      ? `${refundReason} - ${customRefundNote.trim()}`
      : refundReason;

    try {
      const result = await requestSubscriptionRefund({
        paymentId: selectedRefundPaymentId || undefined,
        reason: combinedReason,
        cancelSubscription: cancelSubOnRefund,
      });

      if (result.success) {
        if (cancelSubOnRefund) {
          UserAccountStore.upgradePlan('free', 'monthly');
          setCurrentPlan('free');
        }
        setRefundModalOpen(false);
        setCustomRefundNote('');
        setStatusMessage({
          type: 'success',
          text: `Refund processed (${result.refund?.refund_id || 'confirmed'})${
            cancelSubOnRefund ? ' and subscription cancelled.' : '.'
          } Funds are returned to your original payment method via Dodo Payments.`,
        });
        await fetchBillingHistory();
      } else {
        setStatusMessage({
          type: 'error',
          text: result.error || 'Could not process refund request.',
        });
      }
    } finally {
      setRefundBusy(false);
    }
  };

  const effectivePlan =
    billingMe?.effectivePlan && billingMe.effectivePlan !== 'free'
      ? billingMe.effectivePlan
      : currentPlan;
  const planStatus = billingMe?.planStatus || (effectivePlan !== 'free' ? 'active' : 'none');
  const cancelAtPeriodEnd = Boolean(billingMe?.cancelAtPeriodEnd || billingMe?.cancelAtNextBillingDate);
  const periodEnd = billingMe?.planPeriodEnd || billingMe?.currentPeriodEnd || null;

  const border = isDark ? 'border-neutral-800' : 'border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const primaryBtn = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-neutral-300'
    : 'bg-neutral-900 text-white hover:bg-neutral-700';
  const secondaryBtn = isDark
    ? 'border border-neutral-700 text-neutral-200 hover:bg-neutral-900'
    : 'border border-neutral-300 text-neutral-800 hover:bg-neutral-100';
  const inputCls = isDark
    ? 'bg-[#09090b] border-neutral-800 text-neutral-100 placeholder-neutral-500 focus:border-neutral-500'
    : 'bg-white border-neutral-300 text-neutral-900 placeholder-neutral-400 focus:border-neutral-700';

  return (
    <section className={`pt-6 border-t ${border} space-y-6`}>
      {/* Header Row */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Invoices &amp; History</h3>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Current plan: {effectivePlan.charAt(0).toUpperCase() + effectivePlan.slice(1)} (
            {cancelAtPeriodEnd
              ? 'cancels at period end'
              : planStatus === 'none'
              ? 'free'
              : planStatus}
            )
            {periodEnd ? ` — ${new Date(periodEnd).toLocaleDateString()}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={fetchBillingHistory}
          disabled={loading}
          className={`text-xs underline underline-offset-4 cursor-pointer disabled:opacity-50 ${muted}`}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {/* Status Message */}
      {statusMessage && (
        <div className={`py-2.5 border-y ${border} text-xs flex items-center justify-between gap-3`}>
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className={`underline underline-offset-4 cursor-pointer shrink-0 ${muted}`}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => openRefundDialogForPayment()}
          className={`px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${primaryBtn}`}
        >
          Request Refund
        </button>

        {effectivePlan === 'free' && (
          <button
            type="button"
            onClick={() => handleCancelOrResume({ resume: true })}
            disabled={cancelBusy}
            className={`px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${secondaryBtn}`}
          >
            {cancelBusy ? 'Restoring...' : 'Restore Spark Plan'}
          </button>
        )}

        {billingMe?.dodoCustomerId && (
          <button
            type="button"
            onClick={handleOpenPortal}
            disabled={portalBusy}
            className={`px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${secondaryBtn}`}
          >
            {portalBusy ? 'Opening...' : 'Billing Portal'}
          </button>
        )}

        {cancelAtPeriodEnd && (
          <button
            type="button"
            onClick={() => handleCancelOrResume({ resume: true })}
            disabled={cancelBusy}
            className={`px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${secondaryBtn}`}
          >
            {cancelBusy ? 'Updating...' : 'Resume Auto-Renewal'}
          </button>
        )}

        {(effectivePlan !== 'free' || billingMe?.dodoSubscriptionId) && !cancelAtPeriodEnd && (
          <button
            type="button"
            onClick={() => handleCancelOrResume({ atPeriodEnd: true })}
            disabled={cancelBusy}
            className={`px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${secondaryBtn}`}
          >
            {cancelBusy ? 'Cancelling...' : 'Cancel Auto-Renewal'}
          </button>
        )}

        {(effectivePlan !== 'free' || billingMe?.dodoSubscriptionId) && (
          <button
            type="button"
            onClick={() => handleCancelOrResume({ immediate: true })}
            disabled={cancelBusy}
            className={`px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors ${secondaryBtn}`}
          >
            {cancelBusy ? 'Cancelling...' : 'Cancel Immediately'}
          </button>
        )}
      </div>

      {/* Inline Refund Form */}
      {refundModalOpen && (
        <form onSubmit={handleSubmitRefund} className={`py-4 border-y ${border} space-y-4`}>
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <h4 className="text-xs font-medium">Request Refund (7-Day Guarantee)</h4>
              <p className={`text-xs mt-0.5 ${muted}`}>
                Issued directly via Dodo Payments to your original payment method.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRefundModalOpen(false)}
              className={`text-xs underline underline-offset-4 cursor-pointer ${muted}`}
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className={`block text-xs mb-1 ${muted}`}>Payment / Invoice</label>
              {payments.length > 0 ? (
                <select
                  value={selectedRefundPaymentId}
                  onChange={(e) => setSelectedRefundPaymentId(e.target.value)}
                  className={`w-full px-3 py-2 border text-xs outline-none ${inputCls}`}
                >
                  {payments.map((p) => {
                    const pid = p.dodo_payment_id || p.id || '';
                    return (
                      <option key={pid} value={pid}>
                        {pid} - {((Number(p.amount) || 0) / 100).toFixed(2)} {p.currency || 'USD'} ({p.status})
                      </option>
                    );
                  })}
                </select>
              ) : (
                <input
                  type="text"
                  value={selectedRefundPaymentId}
                  onChange={(e) => setSelectedRefundPaymentId(e.target.value)}
                  placeholder="Latest subscription payment"
                  className={`w-full px-3 py-2 border text-xs outline-none ${inputCls}`}
                />
              )}
            </div>

            <div>
              <label className={`block text-xs mb-1 ${muted}`}>Reason</label>
              <select
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                className={`w-full px-3 py-2 border text-xs outline-none ${inputCls}`}
              >
                {REFUND_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className={`block text-xs mb-1 ${muted}`}>Details (optional)</label>
              <input
                type="text"
                value={customRefundNote}
                onChange={(e) => setCustomRefundNote(e.target.value)}
                placeholder="Additional note"
                className={`w-full px-3 py-2 border text-xs outline-none ${inputCls}`}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={cancelSubOnRefund}
                onChange={(e) => setCancelSubOnRefund(e.target.checked)}
                className="accent-neutral-500"
              />
              <span>Also cancel active subscription</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRefundModalOpen(false)}
                className={`px-3.5 py-2 text-xs cursor-pointer ${secondaryBtn}`}
              >
                Keep Plan
              </button>
              <button
                type="submit"
                disabled={refundBusy}
                className={`px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${primaryBtn}`}
              >
                {refundBusy ? 'Processing...' : 'Confirm Refund'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Invoices Table */}
      {loading && payments.length === 0 ? (
        <div className={`py-6 text-xs ${muted}`}>Loading invoices...</div>
      ) : error ? (
        <div className={`py-4 border-y ${border} text-xs flex items-center justify-between gap-3`}>
          <span>{error}</span>
          <button
            type="button"
            onClick={fetchBillingHistory}
            className="underline underline-offset-4 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : payments.length === 0 ? (
        <div className={`py-6 text-xs ${muted}`}>
          No past invoices found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className={`border-b ${border} ${muted}`}>
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 px-3 font-medium">Payment ID</th>
                <th className="py-2 px-3 font-medium">Amount</th>
                <th className="py-2 px-3 font-medium">Method</th>
                <th className="py-2 px-3 font-medium">Status</th>
                <th className="py-2 pl-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-neutral-800' : 'divide-neutral-200'}`}>
              {payments.map((p: any) => {
                const pid = p.dodo_payment_id || p.id || '';
                const isRefunded = p.status === 'refunded';
                return (
                  <tr key={pid}>
                    <td className="py-3 pr-3 tabular-nums">
                      {p.created_at
                        ? new Date(p.created_at).toLocaleDateString([], {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })
                        : '-'}
                    </td>
                    <td className={`py-3 px-3 ${muted}`}>{pid || '-'}</td>
                    <td className="py-3 px-3 tabular-nums">
                      {((Number(p.amount) || 0) / 100).toFixed(2)} {p.currency || 'USD'}
                    </td>
                    <td className="py-3 px-3 capitalize">{p.payment_method || 'card'}</td>
                    <td className="py-3 px-3 capitalize">{p.status || 'completed'}</td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap space-x-3">
                      {p.invoice_url ? (
                        <a
                          href={p.invoice_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-4"
                        >
                          PDF
                        </a>
                      ) : (
                        <span className={muted}>Receipt</span>
                      )}
                      {!isRefunded ? (
                        <button
                          type="button"
                          onClick={() => openRefundDialogForPayment(pid)}
                          className="underline underline-offset-4 cursor-pointer"
                        >
                          Refund
                        </button>
                      ) : (
                        <span className={muted}>Refunded</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Processed Refunds Log */}
      {refunds.length > 0 && (
        <div className={`pt-4 border-t ${border} space-y-2`}>
          <div className="text-xs font-medium">Processed Refunds ({refunds.length})</div>
          <div className={`divide-y ${isDark ? 'divide-neutral-800' : 'divide-neutral-200'}`}>
            {refunds.map((r) => {
              const rid = r.dodo_refund_id || r.refund_id || '';
              return (
                <div key={rid} className="py-3 text-xs flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div>
                      Refund {rid} / Payment {r.dodo_payment_id || r.payment_id || '-'}
                    </div>
                    {r.reason && <div className={`mt-0.5 ${muted}`}>{r.reason}</div>}
                  </div>
                  <div className="tabular-nums">
                    {((Number(r.amount) || 0) / 100).toFixed(2)} {r.currency || 'USD'} ({r.status || 'succeeded'})
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
