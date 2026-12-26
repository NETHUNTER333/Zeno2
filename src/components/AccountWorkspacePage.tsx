import React, { useState, useEffect, Suspense, lazy } from 'react';
import { ModelSettingsPanel } from './ModelSettingsPanel';
import { MonidFreeToolsPanel } from './MonidFreeToolsPanel';
import {
  getStoredLocationPref,
  clearStoredLocationPref,
  searchCities,
  setManualLocationPlace,
  setLocationDisabled,
  setLocationMode,
  setPersistPreciseLocation,
  requestPreciseLocation,
  fetchClientApproximateIpLocation,
  getEffectiveLocationPayload,
  type GeocodedCityPlace,
  type LocationPreferenceMode,
} from '../lib/locationStore';
import {
  UserAccountStore,
  DailyStreakData,
  EvaluatedBadge,
} from '../lib/userAccountStore';
import { SUPPORTED_STUDY_LANGUAGES } from '../lib/studyLoopStore';
import { UserProfile, KinichReferralStatus } from '../types';
import { ModelOption } from './GrokModelPicker';
import { ChatThread } from './Sidebar';
import { DeleteAccountButton } from './DeleteAccountButton';
import { Skeleton, ModalSkeleton } from './Skeleton';
import {
  fetchUserReferralDashboard,
  ReferralDashboardResponse,
} from '../lib/referralClient';
import {
  fetchMyReferralStatus,
  REFERRAL_8_REWARD_TIERS,
  getEightReferralTrackerState,
  claimEightReferralTier,
  EightReferralTrackerState,
} from '../lib/growthStore';

const PricingModal = lazy(() =>
  import('./PricingModal').then((m) => ({ default: m.PricingModal }))
);
const BillingHistorySection = lazy(() =>
  import('./BillingHistorySection').then((m) => ({ default: m.BillingHistorySection }))
);
import { cancelUserSubscription, requestSubscriptionRefund } from '../lib/billing';
import { getAuthHeaders } from '../lib/firebase';
import { SiteFooter } from './LegalAndInfoPages';
import {
  BackgroundGradientMode,
  setStoredBackgroundGradientMode,
} from '../lib/modelGradients';

export type AccountTab =
  | 'profile'
  | 'models'
  | 'tools'
  | 'billing'
  | 'pricing'
  | 'chats_projects'
  | 'preferences'
  | 'database';

const CANCELLATION_SURVEY_REASONS = [
  { id: 'too_expensive', label: "Too expensive / pricing doesn't fit my current budget" },
  { id: 'not_using_enough', label: 'Not using Kinich frequently enough to justify a monthly plan' },
  { id: 'missing_features', label: 'Missing specific features, integrations, or workflows I need' },
  { id: 'found_alternative', label: 'Switched to a different AI research or chat platform' },
  { id: 'technical_issues', label: 'Experienced technical, latency, or billing issues' },
  { id: 'project_completed', label: 'Completed my project / only needed temporary access' },
];

function getSimpleClasses(isDark: boolean) {
  return {
    border: isDark ? 'border-neutral-800' : 'border-neutral-200',
    divide: isDark ? 'divide-neutral-800' : 'divide-neutral-200',
    muted: isDark ? 'text-neutral-400' : 'text-neutral-500',
    primaryBtn: isDark
      ? 'bg-neutral-100 text-neutral-950 hover:bg-neutral-300'
      : 'bg-neutral-900 text-white hover:bg-neutral-700',
    secondaryBtn: isDark
      ? 'border border-neutral-700 text-neutral-200 hover:bg-neutral-900'
      : 'border border-neutral-300 text-neutral-800 hover:bg-neutral-100',
    input: isDark
      ? 'bg-transparent border-neutral-800 text-neutral-100 placeholder-neutral-500 focus:border-neutral-500'
      : 'bg-transparent border-neutral-300 text-neutral-900 placeholder-neutral-400 focus:border-neutral-700',
    select: isDark
      ? 'bg-[#09090b] border-neutral-800 text-neutral-100'
      : 'bg-white border-neutral-300 text-neutral-900',
  };
}

const SimpleSwitch: React.FC<{
  checked: boolean;
  label: string;
  isDark: boolean;
  onClick: () => void;
}> = ({ checked, label, isDark, onClick }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onClick}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
      checked
        ? isDark
          ? 'bg-neutral-100 border-neutral-100'
          : 'bg-neutral-900 border-neutral-900'
        : isDark
        ? 'bg-transparent border-neutral-700'
        : 'bg-transparent border-neutral-300'
    }`}
  >
    <span
      className={`pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform ${
        checked
          ? isDark
            ? 'translate-x-[18px] bg-neutral-950'
            : 'translate-x-[18px] bg-white'
          : isDark
          ? 'translate-x-[2px] bg-neutral-500'
          : 'translate-x-[2px] bg-neutral-400'
      }`}
    />
  </button>
);

export const CancelSubscriptionSection: React.FC<{
  isDark: boolean;
  onSubscriptionUpdated?: () => void;
}> = ({ isDark, onSubscriptionUpdated }) => {
  const [currentPlan, setCurrentPlan] = useState<'free' | 'spark' | 'fire'>(() =>
    UserAccountStore.getNormalizedPlan()
  );
  const [billingMe, setBillingMe] = useState<any | null>(null);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [selectedSurveyReason, setSelectedSurveyReason] = useState<string>(
    CANCELLATION_SURVEY_REASONS[0].id
  );
  const [surveyComments, setSurveyComments] = useState<string>('');
  const [terminationMode, setTerminationMode] = useState<'period_end' | 'immediate'>('period_end');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);
  const [portalBusy, setPortalBusy] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadSubscriptionState = async () => {
    if (UserAccountStore.isGuest()) {
      setCurrentPlan('free');
      return;
    }
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/billing/me', { headers });
      if (res.ok) {
        const data = await res.json();
        setBillingMe(data);
        if (
          data?.authenticated &&
          (data.effectivePlan === 'spark' || data.effectivePlan === 'fire' || data.effectivePlan === 'free') &&
          (data.planStatus !== 'none' || (Array.isArray(data.refunds) && data.refunds.length > 0))
        ) {
          if (UserAccountStore.getNormalizedPlan() !== data.effectivePlan) {
            UserAccountStore.upgradePlan(
              data.effectivePlan,
              data.planInterval === 'yearly' ? 'yearly' : 'monthly'
            );
          }
          setCurrentPlan(data.effectivePlan);
        } else {
          setCurrentPlan(UserAccountStore.getNormalizedPlan());
        }
      }
    } catch {
      setCurrentPlan(UserAccountStore.getNormalizedPlan());
    }
  };

  useEffect(() => {
    loadSubscriptionState();
    const syncLocal = () => setCurrentPlan(UserAccountStore.getNormalizedPlan());
    window.addEventListener('kinich-account-updated', syncLocal);
    return () => window.removeEventListener('kinich-account-updated', syncLocal);
  }, []);

  const handleConfirmCancelSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingCancel(true);
    setFeedbackBanner(null);

    const reasonObj = CANCELLATION_SURVEY_REASONS.find((r) => r.id === selectedSurveyReason);
    const fullReason = surveyComments.trim()
      ? `${reasonObj?.label || selectedSurveyReason} - ${surveyComments.trim()}`
      : reasonObj?.label || selectedSurveyReason;

    try {
      const isImmediate = terminationMode === 'immediate';
      const result = await cancelUserSubscription({
        atPeriodEnd: !isImmediate,
        immediate: isImmediate,
        resume: false,
        reason: fullReason,
      });

      if (result.success || isImmediate) {
        if (isImmediate) {
          UserAccountStore.upgradePlan('free', 'monthly');
          setCurrentPlan('free');
        }
        setIsCancelModalOpen(false);
        setSurveyComments('');
        setFeedbackBanner({
          type: 'success',
          text:
            result.message ||
            (isImmediate
              ? 'Your subscription has been terminated and your account is now on the Free Tier.'
              : 'Your subscription cancellation is scheduled for the end of your current billing cycle.'),
        });
        await loadSubscriptionState();
        onSubscriptionUpdated?.();
      } else {
        setFeedbackBanner({
          type: 'error',
          text: result.error || 'Unable to terminate subscription. Please try again.',
        });
      }
    } catch (err: any) {
      setFeedbackBanner({
        type: 'error',
        text: err?.message || 'Network error while terminating subscription.',
      });
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  const handleRestoreSubscription = async () => {
    setIsSubmittingCancel(true);
    setFeedbackBanner(null);
    try {
      const result = await cancelUserSubscription({ resume: true });
      const restored = result.plan && result.plan !== 'free' ? result.plan : 'spark';
      UserAccountStore.upgradePlan(restored, 'monthly');
      setCurrentPlan(restored);
      setFeedbackBanner({
        type: 'success',
        text: result.message || `Your ${restored.toUpperCase()} subscription has been restored.`,
      });
      await loadSubscriptionState();
      onSubscriptionUpdated?.();
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  const handleOpenDodoPortal = async () => {
    setPortalBusy(true);
    setFeedbackBanner(null);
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
      setFeedbackBanner({
        type: 'error',
        text: data?.error || 'Billing portal is available after your first checkout.',
      });
    } catch {
      setFeedbackBanner({
        type: 'error',
        text: 'Could not open billing portal right now.',
      });
    } finally {
      setPortalBusy(false);
    }
  };

  const effectivePlan =
    billingMe?.effectivePlan && billingMe.effectivePlan !== 'free'
      ? billingMe.effectivePlan
      : currentPlan;

  const ui = getSimpleClasses(isDark);

  return (
    <section className={`pt-6 border-t ${ui.border} space-y-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Cancel Subscription</h3>
          <p className={`text-xs mt-0.5 ${ui.muted}`}>
            Current plan: {effectivePlan.charAt(0).toUpperCase() + effectivePlan.slice(1)}. Cancel at period end or immediately.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {effectivePlan === 'free' && (
            <button
              type="button"
              onClick={handleRestoreSubscription}
              disabled={isSubmittingCancel}
              className={`px-3.5 py-2 text-xs cursor-pointer ${ui.secondaryBtn}`}
            >
              {isSubmittingCancel ? 'Restoring...' : 'Restore Spark'}
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenDodoPortal}
            disabled={portalBusy}
            className={`px-3.5 py-2 text-xs cursor-pointer ${ui.secondaryBtn}`}
          >
            {portalBusy ? 'Opening...' : 'Billing Portal'}
          </button>
          <button
            type="button"
            onClick={() => {
              setFeedbackBanner(null);
              setIsCancelModalOpen(true);
            }}
            className={`px-3.5 py-2 text-xs cursor-pointer ${ui.secondaryBtn}`}
          >
            Cancel Subscription
          </button>
        </div>
      </div>

      {feedbackBanner && (
        <div className={`py-2.5 border-y ${ui.border} text-xs flex items-center justify-between gap-3`}>
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className={`underline underline-offset-4 cursor-pointer shrink-0 ${ui.muted}`}
          >
            Dismiss
          </button>
        </div>
      )}

      {isCancelModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-subscription-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <div
            className={`w-full max-w-lg border p-6 space-y-5 ${
              isDark ? 'bg-[#09090b] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 id="cancel-subscription-modal-title" className="text-sm font-medium">
                  Confirm Cancellation
                </h4>
                <p className={`text-xs mt-0.5 ${ui.muted}`}>
                  Current plan: {effectivePlan.toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCancelModalOpen(false)}
                className={`text-xs underline underline-offset-4 cursor-pointer ${ui.muted}`}
              >
                Close
              </button>
            </div>

            <form onSubmit={handleConfirmCancelSubscription} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium">Reason</label>
                <div className={`divide-y ${ui.divide} border-y ${ui.border} max-h-48 overflow-y-auto`}>
                  {CANCELLATION_SURVEY_REASONS.map((reason) => {
                    const checked = selectedSurveyReason === reason.id;
                    return (
                      <label key={reason.id} className="flex items-center gap-2.5 py-2.5 text-xs cursor-pointer">
                        <input
                          type="radio"
                          name="cancellation_survey_reason"
                          value={reason.id}
                          checked={checked}
                          onChange={() => setSelectedSurveyReason(reason.id)}
                          className="accent-neutral-500"
                        />
                        <span>{reason.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Additional Feedback (optional)</label>
                <textarea
                  rows={2}
                  value={surveyComments}
                  onChange={(e) => setSurveyComments(e.target.value)}
                  placeholder="Optional note"
                  className={`w-full px-3 py-2 border text-xs outline-none ${ui.input}`}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium">Effective Time</label>
                <div className={`grid grid-cols-1 sm:grid-cols-2 border ${ui.border}`}>
                  <button
                    type="button"
                    onClick={() => setTerminationMode('period_end')}
                    className={`p-3 text-left text-xs cursor-pointer ${
                      terminationMode === 'period_end' ? ui.primaryBtn : ui.muted
                    }`}
                  >
                    <div className="font-medium">End of billing period</div>
                    <div className="opacity-75 mt-0.5">Keep access until cycle ends.</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTerminationMode('immediate')}
                    className={`p-3 text-left text-xs cursor-pointer ${
                      terminationMode === 'immediate' ? ui.primaryBtn : ui.muted
                    }`}
                  >
                    <div className="font-medium">Immediately</div>
                    <div className="opacity-75 mt-0.5">Switch to Free right now.</div>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(false)}
                  className={`px-3.5 py-2 text-xs cursor-pointer ${ui.secondaryBtn}`}
                >
                  Keep Subscription
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCancel}
                  className={`px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${ui.primaryBtn}`}
                >
                  {isSubmittingCancel ? 'Cancelling...' : 'Confirm Cancellation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};

export const RefundPolicySection: React.FC<{
  isDark: boolean;
  onRefundProcessed?: () => void;
}> = ({ isDark, onRefundProcessed }) => {
  const [billingMe, setBillingMe] = useState<any | null>(null);
  const [currentPlan, setCurrentPlan] = useState<'free' | 'spark' | 'fire'>(() =>
    UserAccountStore.getNormalizedPlan()
  );
  const [refundReason, setRefundReason] = useState<string>(
    '7-Day Money-Back Guarantee - Customer requested full refund'
  );
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>('');
  const [refundBusy, setRefundBusy] = useState<boolean>(false);
  const [refundBanner, setRefundBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadRefundEligibility = async () => {
    if (UserAccountStore.isGuest()) {
      setCurrentPlan('free');
      return;
    }
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/billing/me', { headers });
      if (res.ok) {
        const data = await res.json();
        setBillingMe(data);
        if (
          data?.authenticated &&
          (data.effectivePlan === 'spark' || data.effectivePlan === 'fire' || data.effectivePlan === 'free') &&
          (data.planStatus !== 'none' || (Array.isArray(data.refunds) && data.refunds.length > 0))
        ) {
          if (UserAccountStore.getNormalizedPlan() !== data.effectivePlan) {
            UserAccountStore.upgradePlan(
              data.effectivePlan,
              data.planInterval === 'yearly' ? 'yearly' : 'monthly'
            );
          }
          setCurrentPlan(data.effectivePlan);
        }
        const defaultPay =
          data?.latestRefundablePayment?.dodo_payment_id ||
          data?.payments?.find((p: any) => p.status !== 'refunded')?.dodo_payment_id ||
          '';
        if (defaultPay) setSelectedPaymentId(defaultPay);
      }
    } catch {}
    setCurrentPlan(UserAccountStore.getNormalizedPlan());
  };

  useEffect(() => {
    loadRefundEligibility();
    const syncLocal = () => setCurrentPlan(UserAccountStore.getNormalizedPlan());
    window.addEventListener('kinich-account-updated', syncLocal);
    return () => window.removeEventListener('kinich-account-updated', syncLocal);
  }, []);

  const handleTriggerRefundRequest = async () => {
    setRefundBusy(true);
    setRefundBanner(null);
    try {
      const res = await requestSubscriptionRefund({
        paymentId: selectedPaymentId || undefined,
        reason: refundReason,
        cancelSubscription: true,
      });

      if (res.success) {
        UserAccountStore.upgradePlan('free', 'monthly');
        setCurrentPlan('free');
        setRefundBanner({
          type: 'success',
          text:
            res.message ||
            `Refund processed (${res.refund?.refund_id || 'confirmed'}). Funds are returning to your original payment method.`,
        });
        await loadRefundEligibility();
        onRefundProcessed?.();
      } else {
        setRefundBanner({
          type: 'error',
          text: res.error || 'Could not process refund request.',
        });
      }
    } catch (err: any) {
      setRefundBanner({
        type: 'error',
        text: err?.message || 'Network error while requesting refund.',
      });
    } finally {
      setRefundBusy(false);
    }
  };

  const latestRefunded =
    Array.isArray(billingMe?.refunds) && billingMe.refunds.length > 0 ? billingMe.refunds[0] : null;
  const refundablePayments = Array.isArray(billingMe?.payments)
    ? billingMe.payments.filter((p: any) => p.status !== 'refunded')
    : [];

  const ui = getSimpleClasses(isDark);

  return (
    <section className={`pt-6 border-t ${ui.border} space-y-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Refunds</h3>
          <p className={`text-xs mt-0.5 ${ui.muted}`}>
            {latestRefunded && refundablePayments.length === 0 && currentPlan === 'free'
              ? `Refund processed (${latestRefunded.dodo_refund_id}).`
              : '7-day money-back guarantee. Full refund back to your original payment method.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleTriggerRefundRequest}
          disabled={refundBusy}
          className={`px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 ${ui.primaryBtn}`}
        >
          {refundBusy ? 'Processing...' : 'Request Refund'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div>
          <label className={`block text-xs mb-1 ${ui.muted}`}>Charge / Invoice</label>
          <select
            value={selectedPaymentId}
            onChange={(e) => setSelectedPaymentId(e.target.value)}
            className={`w-full px-3 py-2 border text-xs outline-none ${ui.select}`}
          >
            {refundablePayments.length > 0 ? (
              refundablePayments.map((p: any) => (
                <option key={p.dodo_payment_id} value={p.dodo_payment_id}>
                  {p.dodo_payment_id} - {((Number(p.amount) || 0) / 100).toFixed(2)} {p.currency || 'USD'}
                </option>
              ))
            ) : (
              <option value="">Most recent charge ({currentPlan.toUpperCase()})</option>
            )}
          </select>
        </div>

        <div>
          <label className={`block text-xs mb-1 ${ui.muted}`}>Reason</label>
          <select
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
            className={`w-full px-3 py-2 border text-xs outline-none ${ui.select}`}
          >
            <option value="7-Day Money-Back Guarantee - Customer requested full refund">
              7-Day Money-Back Guarantee
            </option>
            <option value="Cancelled subscription and requesting money back">
              Cancelled subscription
            </option>
            <option value="Accidental purchase or wrong billing interval">
              Accidental purchase
            </option>
            <option value="Duplicate subscription charge">Duplicate charge</option>
          </select>
        </div>
      </div>

      {refundBanner && (
        <div className={`py-2.5 border-y ${ui.border} text-xs flex items-center justify-between gap-3`}>
          <span>{refundBanner.text}</span>
          <button
            type="button"
            onClick={() => setRefundBanner(null)}
            className={`underline underline-offset-4 cursor-pointer shrink-0 ${ui.muted}`}
          >
            Dismiss
          </button>
        </div>
      )}
    </section>
  );
};

export const ReferralsAndRewardsSection: React.FC<{
  isDark: boolean;
}> = ({ isDark }) => {
  const [dashboardData, setDashboardData] = useState<ReferralDashboardResponse | null>(null);
  const [referralStatus, setReferralStatus] = useState<KinichReferralStatus | null>(null);
  const [eightRefState, setEightRefState] = useState<EightReferralTrackerState>(() =>
    getEightReferralTrackerState()
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [claimNotice, setClaimNotice] = useState<string | null>(null);

  const loadReferralsAndRewards = async () => {
    setLoading(true);
    try {
      const [dash, status] = await Promise.all([
        fetchUserReferralDashboard().catch(() => null),
        fetchMyReferralStatus().catch(() => null),
      ]);
      if (dash) setDashboardData(dash);
      if (status) setReferralStatus(status);
      setEightRefState(getEightReferralTrackerState());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReferralsAndRewards();
    const handleSync = () => {
      setEightRefState(getEightReferralTrackerState());
      void loadReferralsAndRewards();
    };
    window.addEventListener('kinich-growth-updated', handleSync);
    window.addEventListener('kinich-account-updated', handleSync);
    return () => {
      window.removeEventListener('kinich-growth-updated', handleSync);
      window.removeEventListener('kinich-account-updated', handleSync);
    };
  }, []);

  const referralList = Array.isArray(dashboardData?.referrals) ? dashboardData!.referrals : [];
  const serverRewards = Array.isArray(dashboardData?.rewards) ? dashboardData!.rewards : [];

  const successfulReferralsCount = Math.max(
    Number(dashboardData?.stats?.qualified ?? 0),
    Number(referralStatus?.qualifiedActionsCount ?? 0),
    Number(referralStatus?.validatedSignupsCount ?? 0),
    eightRefState.count,
    referralList.filter((r) => r.status === 'qualified' || r.status === 'rewarded').length
  );

  const totalInvitedCount = Math.max(
    Number(dashboardData?.stats?.invited ?? 0),
    successfulReferralsCount,
    referralList.length
  );

  const pendingReferralsCount = Math.max(
    0,
    totalInvitedCount - successfulReferralsCount,
    referralList.filter((r) => r.status !== 'qualified' && r.status !== 'rewarded').length
  );

  const pendingMilestoneTiers = REFERRAL_8_REWARD_TIERS.filter(
    (tier) => !eightRefState.claimedTiers.includes(tier.targetReferrals)
  );

  const inviteUrl =
    dashboardData?.link || referralStatus?.referralUrl || eightRefState.inviteUrl;
  const referralCode =
    dashboardData?.code || referralStatus?.referralCode || eightRefState.code;

  const ui = getSimpleClasses(isDark);

  return (
    <section
      data-testid="account-referrals-rewards-section"
      className={`pt-6 border-t ${ui.border} space-y-5`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Referrals</h3>
          <p className={`text-xs mt-0.5 ${ui.muted}`}>
            Code: {referralCode}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadReferralsAndRewards()}
            disabled={loading}
            className={`text-xs underline underline-offset-4 cursor-pointer ${ui.muted}`}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(inviteUrl).catch(() => {});
              setCopiedLink(true);
              setTimeout(() => setCopiedLink(false), 2000);
            }}
            className={`px-3.5 py-2 text-xs font-medium cursor-pointer ${ui.primaryBtn}`}
          >
            {copiedLink ? 'Copied' : 'Copy Invite Link'}
          </button>
        </div>
      </div>

      {/* Plain Summary Row */}
      <div className="grid grid-cols-3 gap-4 text-xs">
        <div>
          <div className={ui.muted}>Successful</div>
          <div className="text-base font-medium tabular-nums mt-0.5">{successfulReferralsCount}</div>
        </div>
        <div>
          <div className={ui.muted}>Pending</div>
          <div className="text-base font-medium tabular-nums mt-0.5">{pendingReferralsCount}</div>
        </div>
        <div>
          <div className={ui.muted}>Unclaimed Tiers</div>
          <div className="text-base font-medium tabular-nums mt-0.5">{pendingMilestoneTiers.length}</div>
        </div>
      </div>

      {claimNotice && (
        <div className={`py-2 border-y ${ui.border} text-xs flex items-center justify-between gap-2`}>
          <span>{claimNotice}</span>
          <button
            type="button"
            onClick={() => setClaimNotice(null)}
            className={`underline underline-offset-4 cursor-pointer ${ui.muted}`}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Milestones */}
      <div className={`divide-y ${ui.divide} border-y ${ui.border}`}>
        {REFERRAL_8_REWARD_TIERS.map((tier) => {
          const isClaimed = eightRefState.claimedTiers.includes(tier.targetReferrals);
          const isUnlocked = successfulReferralsCount >= tier.targetReferrals;
          const remaining = Math.max(0, tier.targetReferrals - successfulReferralsCount);
          return (
            <div key={tier.targetReferrals} className="py-3 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-medium">
                  {tier.targetReferrals} {tier.targetReferrals === 1 ? 'referral' : 'referrals'}
                </div>
                <div className={`${ui.muted} mt-0.5`}>
                  +{tier.bonusMessages} prompts, +{tier.bonusUploads} uploads, +{tier.bonusQuizzes} quizzes
                </div>
              </div>
              {isClaimed ? (
                <span className={ui.muted}>Claimed</span>
              ) : isUnlocked ? (
                <button
                  type="button"
                  onClick={() => {
                    const res = claimEightReferralTier(tier.targetReferrals);
                    setEightRefState(res.state);
                    setClaimNotice(res.message);
                    setTimeout(() => setClaimNotice(null), 4000);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium cursor-pointer shrink-0 ${ui.primaryBtn}`}
                >
                  Claim
                </button>
              ) : (
                <span className={`${ui.muted} shrink-0`}>{remaining} more</span>
              )}
            </div>
          );
        })}

        {serverRewards.map((rw) => (
          <div key={rw.id} className="py-3 flex items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <div className="font-medium truncate">{rw.reason || 'Referral bonus'}</div>
              <div className={ui.muted}>+{rw.days || 7} days access</div>
            </div>
            <span className={`${ui.muted} shrink-0`}>Credited</span>
          </div>
        ))}
      </div>

      {referralList.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium">Invited Signups ({referralList.length})</div>
          <div className={`divide-y ${ui.divide} border-y ${ui.border}`}>
            {referralList.map((ref) => {
              const isQualified =
                ref.status === 'qualified' ||
                ref.status === 'rewarded' ||
                Boolean(ref.qualifiedAt);
              return (
                <div key={ref.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <span>User {ref.referredUserId ? ref.referredUserId.slice(0, 12) : ref.id.slice(0, 10)}</span>
                  <span className={ui.muted}>{isQualified ? 'Qualified' : 'Pending'}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

interface AccountWorkspacePageProps {
  onBackToChat: () => void;
  initialTab?: AccountTab;
  threads: ChatThread[];
  theme: 'dark' | 'light';
  onThemeChange: (theme: 'dark' | 'light') => void;
  selectedModel: ModelOption;
  onSelectModel: (model: ModelOption) => void;
  webSearchDefault: boolean;
  onToggleWebSearchDefault: (enabled: boolean) => void;
  nsfwMode?: boolean;
  onToggleNsfwMode?: (enabled: boolean) => void;
  onClearAllHistory: () => void;
  onSelectThread?: (threadId: string) => void;
  onDeleteThread?: (threadId: string) => void;
  bgGradientMode?: BackgroundGradientMode;
  onSelectBgGradientMode?: (mode: BackgroundGradientMode) => void;
  onOpenPricing?: (highlightPlan?: 'spark' | 'fire', reason?: string) => void;
}

export const AccountWorkspacePage: React.FC<AccountWorkspacePageProps> = ({
  onBackToChat,
  initialTab = 'profile',
  threads,
  theme,
  onThemeChange,
  selectedModel,
  onSelectModel,
  webSearchDefault,
  onToggleWebSearchDefault,
  onClearAllHistory,
  onSelectThread,
  onDeleteThread,
  bgGradientMode = 'dynamic-model',
  onSelectBgGradientMode,
  onOpenPricing,
}) => {
  const [activeTab, setActiveTab] = useState<AccountTab>(initialTab);
  const [profile, setProfile] = useState<UserProfile>(() => UserAccountStore.getProfile());
  const [streak, setStreak] = useState<DailyStreakData>(() =>
    UserAccountStore.getDailyStreak(threads)
  );
  const [badges, setBadges] = useState<EvaluatedBadge[]>(() =>
    UserAccountStore.getEvaluatedBadges(threads)
  );
  const [backendSyncedAt, setBackendSyncedAt] = useState<number | null>(null);
  const [syncingBackend, setSyncingBackend] = useState<boolean>(false);
  const [savedSuccessAlert, setSavedSuccessAlert] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const refreshFromStore = () => {
      setProfile(UserAccountStore.getProfile());
      setStreak(UserAccountStore.getDailyStreak(threads));
      setBadges(UserAccountStore.getEvaluatedBadges(threads));
    };
    window.addEventListener('kinich-account-updated', refreshFromStore);
    return () => window.removeEventListener('kinich-account-updated', refreshFromStore);
  }, [threads]);

  useEffect(() => {
    if (UserAccountStore.isGuest()) return;
    let cancelled = false;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/user/profile-backend', { headers });
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (data?.syncedAt) setBackendSyncedAt(data.syncedAt);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBackToChat();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBackToChat]);

  const triggerSuccessAlert = (msg: string) => {
    setSavedSuccessAlert(msg);
    setTimeout(() => setSavedSuccessAlert(null), 3000);
  };

  const isDark = theme === 'dark';
  const ui = getSimpleClasses(isDark);

  const [locPref, setLocPref] = useState(() => getStoredLocationPref());
  const [citySearchQuery, setCitySearchQuery] = useState('');
  const [citySearchResults, setCitySearchResults] = useState<GeocodedCityPlace[]>([]);
  const [isSearchingCities, setIsSearchingCities] = useState(false);
  const [isDetectingLoc, setIsDetectingLoc] = useState(false);
  const [locStatusMessage, setLocStatusMessage] = useState<string | null>(null);
  const [studyLanguage, setStudyLanguage] = useState<string>(() =>
    UserAccountStore.getPreferredStudyLanguage()
  );

  useEffect(() => {
    const syncLoc = () => setLocPref(getStoredLocationPref());
    window.addEventListener('kinich-location-updated', syncLoc);
    return () => window.removeEventListener('kinich-location-updated', syncLoc);
  }, []);

  useEffect(() => {
    const trimmed = citySearchQuery.trim();
    if (trimmed.length < 2) {
      setCitySearchResults([]);
      setIsSearchingCities(false);
      return;
    }
    let cancelled = false;
    setIsSearchingCities(true);
    const timer = setTimeout(() => {
      searchCities(trimmed, 6)
        .then((results) => {
          if (!cancelled) {
            setCitySearchResults(results);
            setIsSearchingCities(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCitySearchResults([]);
            setIsSearchingCities(false);
          }
        });
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [citySearchQuery]);

  const handleSelectStudyLanguage = (lang: string) => {
    UserAccountStore.setPreferredStudyLanguage(lang);
    setStudyLanguage(lang);
    const matched = SUPPORTED_STUDY_LANGUAGES.find((l) => l.id === lang);
    triggerSuccessAlert(`Language set to ${matched ? matched.nativeLabel : lang}`);
  };

  const isAuthenticatedUser = Boolean(!UserAccountStore.isGuest());

  const navItems: { id: AccountTab; label: string }[] = [
    { id: 'profile', label: 'Profile' },
    { id: 'models', label: 'Models' },
    { id: 'tools', label: 'Tools' },
    { id: 'billing', label: 'Billing' },
    { id: 'pricing', label: 'Plans' },
    { id: 'preferences', label: 'Preferences' },
    { id: 'chats_projects', label: 'History' },
  ];

  const syncWithProfileBackend = async (extra?: Record<string, any>) => {
    setSyncingBackend(true);
    const resp = await UserAccountStore.syncProfileAndSettingsWithBackend({
      preferences: {
        selectedModelId: selectedModel.id,
        selectedModelName: selectedModel.name,
        webSearchDefault,
        nsfwMode: false,
        theme,
      },
      ...(extra || {}),
    });
    if (resp?.syncedAt) {
      setBackendSyncedAt(resp.syncedAt);
    } else {
      setBackendSyncedAt(Date.now());
    }
    setSyncingBackend(false);
  };

  const handleSaveProfile = (updates: Partial<UserProfile>) => {
    const updated = { ...profile, ...updates };
    setProfile(updated);
    UserAccountStore.saveProfile(updated);
    syncWithProfileBackend({ profile: updated });
    triggerSuccessAlert('Saved');
  };

  const handleExportAll = () => {
    const exportData = {
      profile: {
        displayName: profile.displayName,
        username: profile.username,
        email: profile.email,
      },
      exportedAt: new Date().toISOString(),
      threadCount: threads.length,
      threads: threads.map((t) => ({
        id: t.id,
        title: t.title,
        createdAt: t.createdAt,
      })),
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kinich_chat_export_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerSuccessAlert('Exported');
  };

  const currentTabItem = navItems.find((n) => n.id === activeTab) || navItems[0];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number, prefix: string) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = navItems[(idx + 1) % navItems.length];
      setActiveTab(next.id);
      document.getElementById(`${prefix}-${next.id}`)?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = navItems[(idx - 1 + navItems.length) % navItems.length];
      setActiveTab(prev.id);
      document.getElementById(`${prefix}-${prev.id}`)?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab(navItems[0].id);
      document.getElementById(`${prefix}-${navItems[0].id}`)?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = navItems[navItems.length - 1];
      setActiveTab(last.id);
      document.getElementById(`${prefix}-${last.id}`)?.focus();
    }
  };

  return (
    <div
      className={`h-screen w-full flex flex-col overflow-hidden select-text ${
        isDark ? 'bg-[#09090b] text-neutral-100' : 'bg-white text-neutral-900'
      }`}
    >
      {/* Top Header */}
      <header className={`h-12 px-4 sm:px-6 border-b ${ui.border} flex items-center justify-between shrink-0`}>
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={onBackToChat}
            className="underline underline-offset-4 cursor-pointer"
          >
            Back to Chat
          </button>
          <span className={`hidden sm:inline ${ui.muted}`}>/</span>
          <span className={`hidden sm:inline ${ui.muted}`}>Settings</span>
          <span className={`hidden sm:inline ${ui.muted}`}>/</span>
          <span className="hidden sm:inline font-medium">{currentTabItem.label}</span>
        </div>

        <div className="flex items-center gap-4 text-xs">
          {savedSuccessAlert && <span className={ui.muted}>{savedSuccessAlert}</span>}
          <span className={ui.muted}>{profile.displayName || 'User'}</span>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Mobile Underline Tabs */}
        <div
          role="tablist"
          aria-label="Settings sections"
          className={`md:hidden flex items-center gap-5 px-4 border-b ${ui.border} shrink-0 overflow-x-auto scrollbar-none`}
        >
          {navItems.map((item, idx) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                id={`account-mobile-tab-${item.id}`}
                role="tab"
                aria-selected={isActive}
                aria-controls={`account-tabpanel-${item.id}`}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setActiveTab(item.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx, 'account-mobile-tab')}
                className={`py-3 text-xs whitespace-nowrap shrink-0 cursor-pointer border-b-2 -mb-px transition-colors ${
                  isActive
                    ? isDark
                      ? 'border-neutral-100 text-neutral-100 font-medium'
                      : 'border-neutral-900 text-neutral-900 font-medium'
                    : `border-transparent ${ui.muted}`
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Desktop Left Rail */}
        <aside className={`hidden md:flex flex-col w-52 shrink-0 border-r ${ui.border} p-5 justify-between`}>
          <nav role="tablist" aria-label="Settings navigation" className="space-y-1">
            {navItems.map((item, idx) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  id={`account-desktop-tab-${item.id}`}
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`account-tabpanel-${item.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveTab(item.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx, 'account-desktop-tab')}
                  className={`w-full text-left py-2 text-xs cursor-pointer transition-colors ${
                    isActive
                      ? isDark
                        ? 'text-neutral-100 font-medium underline underline-offset-4'
                        : 'text-neutral-900 font-medium underline underline-offset-4'
                      : `${ui.muted} hover:opacity-100`
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={onBackToChat}
            className={`text-left text-xs underline underline-offset-4 cursor-pointer ${ui.muted}`}
          >
            Back to Chat
          </button>
        </aside>

        {/* Content */}
        <main
          id={`account-tabpanel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`account-desktop-tab-${activeTab}`}
          className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 slim-scrollbar"
        >
          <div className={`${activeTab === 'pricing' ? 'max-w-6xl' : 'max-w-2xl'} mx-auto space-y-8 pb-16`}>
            {/* Models */}
            {activeTab === 'models' && (
              <ModelSettingsPanel
                isDark={isDark}
                selectedModel={selectedModel}
                onSelectModel={onSelectModel}
                webSearchDefault={webSearchDefault}
                onToggleWebSearchDefault={onToggleWebSearchDefault}
                onOpenPricing={onOpenPricing}
                onSaved={triggerSuccessAlert}
              />
            )}

            {/* Plans */}
            {activeTab === 'pricing' && (
              <Suspense fallback={<ModalSkeleton isDark={isDark} />}>
                <PricingModal isOpen={true} onClose={onBackToChat} isDark={isDark} embedded={true} />
              </Suspense>
            )}

            {/* Billing */}
            {activeTab === 'billing' && (
              <div className="space-y-8">
                <div className={`pb-4 border-b ${ui.border}`}>
                  <h2 className="text-lg font-medium">Billing</h2>
                  <p className={`text-xs mt-1 ${ui.muted}`}>
                    Subscription management, refunds, referrals, and invoices.
                  </p>
                </div>

                {isAuthenticatedUser ? (
                  <>
                    <ReferralsAndRewardsSection isDark={isDark} />
                    <RefundPolicySection isDark={isDark} />
                    <CancelSubscriptionSection isDark={isDark} />
                    <Suspense fallback={<Skeleton isDark={isDark} className="h-24 w-full" />}>
                      <BillingHistorySection isDark={isDark} />
                    </Suspense>
                  </>
                ) : (
                  <div className="space-y-6">
                    <ReferralsAndRewardsSection isDark={isDark} />
                    <div className={`pt-6 border-t ${ui.border} space-y-3`}>
                      <p className="text-xs font-medium">Sign in to manage billing</p>
                      <p className={`text-xs ${ui.muted}`}>
                        You are browsing as a guest. Sign in to view invoices, cancel plans, or request refunds.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          window.dispatchEvent(
                            new CustomEvent('kinich-open-auth', {
                              detail: { reason: 'Sign in to manage your account and billing' },
                            })
                          )
                        }
                        className={`px-4 py-2 text-xs font-medium cursor-pointer ${ui.primaryBtn}`}
                      >
                        Sign In
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Profile */}
            {activeTab === 'profile' && (
              <div className="space-y-8">
                <div className={`pb-4 border-b ${ui.border} flex flex-wrap items-baseline justify-between gap-3`}>
                  <div>
                    <h2 className="text-lg font-medium">Profile</h2>
                    <p className={`text-xs mt-1 ${ui.muted}`}>
                      Account details, reminders, location, and data.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      syncWithProfileBackend();
                      triggerSuccessAlert('Synced');
                    }}
                    className={`text-xs underline underline-offset-4 cursor-pointer ${ui.muted}`}
                  >
                    {syncingBackend
                      ? 'Syncing...'
                      : backendSyncedAt
                      ? `Synced ${new Date(backendSyncedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'Sync'}
                  </button>
                </div>

                {/* Identity fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={`block text-xs mb-1 ${ui.muted}`}>Display Name</label>
                    <input
                      type="text"
                      value={profile.displayName}
                      onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
                      onBlur={() => handleSaveProfile({ displayName: profile.displayName })}
                      className={`w-full px-3 py-2 border text-xs outline-none ${ui.input}`}
                      placeholder="Your name"
                    />
                  </div>
                  <div>
                    <label className={`block text-xs mb-1 ${ui.muted}`}>Username</label>
                    <input
                      type="text"
                      value={profile.username}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                        })
                      }
                      onBlur={() => handleSaveProfile({ username: profile.username })}
                      className={`w-full px-3 py-2 border text-xs outline-none ${ui.input}`}
                      placeholder="username"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={`block text-xs mb-1 ${ui.muted}`}>Email</label>
                    <input
                      type="email"
                      value={profile.email}
                      onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                      onBlur={() => handleSaveProfile({ email: profile.email })}
                      className={`w-full px-3 py-2 border text-xs outline-none ${ui.input}`}
                    />
                  </div>
                </div>

                {/* Plan / Auth quick action */}
                {isAuthenticatedUser ? (
                  <div className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3 text-xs`}>
                    <span>Subscription, invoices, and refunds</span>
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => setActiveTab('pricing')}
                        className="underline underline-offset-4 cursor-pointer"
                      >
                        Plans
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('billing')}
                        className="underline underline-offset-4 cursor-pointer"
                      >
                        Billing
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3`}>
                    <div>
                      <div className="text-xs font-medium">Guest session</div>
                      <div className={`text-xs mt-0.5 ${ui.muted}`}>
                        Sign in to sync your history and manage subscriptions.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('kinich-open-auth', {
                            detail: { reason: 'Sign in to keep this in your Vault' },
                          })
                        )
                      }
                      className={`px-4 py-2 text-xs font-medium cursor-pointer ${ui.primaryBtn}`}
                    >
                      Sign In
                    </button>
                  </div>
                )}

                <ReferralsAndRewardsSection isDark={isDark} />

                {/* Daily Streak Reminder */}
                <section className={`pt-6 border-t ${ui.border} space-y-4`}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">
                        Daily Streak Reminder ({streak.currentStreak} days)
                      </div>
                      <div className={`text-xs mt-0.5 ${ui.muted}`}>
                        Notify if you have not checked in by your scheduled time.
                      </div>
                    </div>
                    <SimpleSwitch
                      checked={Boolean(streak.reminderEnabled)}
                      label="Daily streak reminder"
                      isDark={isDark}
                      onClick={() => {
                        const updated = UserAccountStore.updateStreakReminderSettings({
                          reminderEnabled: !streak.reminderEnabled,
                        });
                        setStreak(updated);
                        triggerSuccessAlert(updated.reminderEnabled ? 'Reminder enabled' : 'Reminder paused');
                      }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={ui.muted}>Time (IST):</span>
                    {['09:00', '12:00', '18:00', '19:00', '21:00'].map((t) => {
                      const isAct = (streak.reminderTime || '19:00') === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            const updated = UserAccountStore.updateStreakReminderSettings({
                              reminderEnabled: true,
                              reminderTime: t,
                            });
                            setStreak(updated);
                            triggerSuccessAlert(`Reminder set to ${t}`);
                          }}
                          className={`px-2.5 py-1 text-xs cursor-pointer ${
                            isAct ? ui.primaryBtn : ui.secondaryBtn
                          }`}
                        >
                          {t}
                        </button>
                      );
                    })}
                    <input
                      type="time"
                      aria-label="Daily reminder time"
                      value={streak.reminderTime || '19:00'}
                      onChange={(e) => {
                        const updated = UserAccountStore.updateStreakReminderSettings({
                          reminderEnabled: true,
                          reminderTime: e.target.value,
                        });
                        setStreak(updated);
                      }}
                      className={`px-2 py-1 border text-xs outline-none ${ui.input}`}
                    />
                  </div>
                </section>

                {/* Study Language */}
                <section className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3`}>
                  <div>
                    <div className="text-sm font-medium">Language</div>
                    <div className={`text-xs mt-0.5 ${ui.muted}`}>
                      Preferred language for study summaries and explanations.
                    </div>
                  </div>
                  <select
                    value={studyLanguage}
                    onChange={(e) => handleSelectStudyLanguage(e.target.value)}
                    aria-label="Explanation and study language"
                    className={`px-3 py-2 border text-xs outline-none min-w-[160px] ${ui.select}`}
                  >
                    {SUPPORTED_STUDY_LANGUAGES.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.nativeLabel}
                      </option>
                    ))}
                  </select>
                </section>

                {/* Location */}
                {(() => {
                  const effectiveLoc = getEffectiveLocationPayload();
                  const isDisabled = !locPref.locationEnabled || locPref.mode === 'disabled';
                  const activeCityLabel = isDisabled
                    ? 'Disabled'
                    : effectiveLoc?.city
                    ? [effectiveLoc.city, effectiveLoc.region, effectiveLoc.country]
                        .filter(Boolean)
                        .join(', ')
                    : 'Not resolved';

                  const methodLabel =
                    locPref.mode === 'disabled' || !locPref.locationEnabled
                      ? 'Off'
                      : effectiveLoc?.detectionMethod === 'gps'
                      ? 'Precise GPS'
                      : effectiveLoc?.detectionMethod === 'manual'
                      ? 'Manual City'
                      : effectiveLoc?.detectionMethod === 'ip'
                      ? 'Approximate IP'
                      : locPref.mode === 'precise'
                      ? 'GPS'
                      : 'IP';

                  const handleSwitchMode = async (mode: LocationPreferenceMode) => {
                    setLocStatusMessage(null);
                    if (mode === 'disabled') {
                      setLocationDisabled(true);
                      setLocPref(getStoredLocationPref());
                      triggerSuccessAlert('Location disabled');
                      return;
                    }
                    if (mode === 'precise') {
                      setIsDetectingLoc(true);
                      const result = await requestPreciseLocation({ allowIpFallback: true });
                      setIsDetectingLoc(false);
                      setLocPref(getStoredLocationPref());
                      if (result.location && !result.usedFallback) {
                        setLocStatusMessage(`GPS updated to ${result.location.city}`);
                        triggerSuccessAlert(`Set to ${result.location.city}`);
                      } else if (result.errorMessage) {
                        setLocStatusMessage(result.errorMessage);
                      }
                      return;
                    }
                    if (mode === 'approximate') {
                      setLocationMode('approximate');
                      setIsDetectingLoc(true);
                      const ipLoc = await fetchClientApproximateIpLocation();
                      setIsDetectingLoc(false);
                      setLocPref(getStoredLocationPref());
                      if (ipLoc?.city) {
                        setLocStatusMessage(`Approximate city: ${ipLoc.city}`);
                        triggerSuccessAlert(`Updated to ${ipLoc.city}`);
                      } else {
                        setLocStatusMessage('Approximate IP city unavailable. Select a city manually below.');
                      }
                      return;
                    }
                    setLocationMode('manual');
                    setLocPref(getStoredLocationPref());
                    if (!locPref.manualLocation?.city) {
                      setLocStatusMessage('Search and select a city below.');
                    }
                  };

                  return (
                    <section
                      className={`pt-6 border-t ${ui.border} space-y-4`}
                      data-testid="settings-location-card"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="text-sm font-medium">Location ({methodLabel})</div>
                          <div className={`text-xs mt-0.5 ${ui.muted}`}>
                            Used only for location-dependent queries (weather, local time, nearby places).
                          </div>
                        </div>
                        <SimpleSwitch
                          checked={!isDisabled}
                          label={isDisabled ? 'Enable location' : 'Disable location'}
                          isDark={isDark}
                          onClick={() => handleSwitchMode(isDisabled ? 'approximate' : 'disabled')}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span>{activeCityLabel}</span>
                          {!isDisabled && effectiveLoc?.timezone && (
                            <span className={`ml-2 ${ui.muted}`}>{effectiveLoc.timezone}</span>
                          )}
                        </div>
                        {!isDisabled && (
                          <button
                            type="button"
                            disabled={isDetectingLoc}
                            onClick={() =>
                              handleSwitchMode(locPref.mode === 'precise' ? 'precise' : 'approximate')
                            }
                            className={`underline underline-offset-4 cursor-pointer disabled:opacity-50 ${ui.muted}`}
                          >
                            {isDetectingLoc ? 'Updating...' : 'Refresh'}
                          </button>
                        )}
                      </div>

                      <div className={`grid grid-cols-2 sm:grid-cols-4 border ${ui.border}`}>
                        {(
                          [
                            { id: 'precise', label: 'Precise GPS' },
                            { id: 'approximate', label: 'Approximate IP' },
                            { id: 'manual', label: 'Manual City' },
                            { id: 'disabled', label: 'Off' },
                          ] as const
                        ).map((opt) => {
                          const selected =
                            opt.id === 'disabled'
                              ? isDisabled
                              : !isDisabled && locPref.mode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isDetectingLoc}
                              onClick={() => handleSwitchMode(opt.id)}
                              className={`py-2 px-2 text-xs cursor-pointer disabled:opacity-50 ${
                                selected ? ui.primaryBtn : ui.muted
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {(locStatusMessage ||
                        locPref.lastError ||
                        locPref.permissionState === 'denied' ||
                        locPref.permissionState === 'insecure') && (
                        <div className={`text-xs ${ui.muted}`}>
                          {locStatusMessage ||
                            locPref.lastError ||
                            (locPref.permissionState === 'denied'
                              ? 'Browser location permission is blocked. Enable it in site settings or pick a city below.'
                              : 'Precise location requires HTTPS.')}
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <label htmlFor="kinich-home-city-input" className={ui.muted}>
                            Set city manually
                          </label>
                          {locPref.mode === 'manual' && locPref.manualLocation?.city && (
                            <span className={ui.muted}>Active: {locPref.manualLocation.city}</span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={citySearchQuery}
                          onChange={(e) => setCitySearchQuery(e.target.value)}
                          placeholder="Search city"
                          id="kinich-home-city-input"
                          className={`w-full px-3 py-2 border text-xs outline-none ${ui.input}`}
                        />
                        {(isSearchingCities || citySearchResults.length > 0) && (
                          <div className={`border ${ui.border} divide-y ${ui.divide}`}>
                            {isSearchingCities && citySearchResults.length === 0 ? (
                              <div className={`px-3 py-2 text-xs ${ui.muted}`}>Searching...</div>
                            ) : (
                              citySearchResults.map((place, idx) => (
                                <button
                                  key={`${place.name}-${place.latitude}-${place.longitude}-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    setManualLocationPlace(place);
                                    setLocPref(getStoredLocationPref());
                                    setCitySearchQuery('');
                                    setCitySearchResults([]);
                                    setLocStatusMessage(`Active city set to ${place.displayName}`);
                                    triggerSuccessAlert(`Location set to ${place.displayName}`);
                                  }}
                                  className="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer"
                                >
                                  <span className="truncate">{place.displayName}</span>
                                  {place.timezone && (
                                    <span className={`shrink-0 ${ui.muted}`}>{place.timezone}</span>
                                  )}
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(locPref.persistPreciseLocation)}
                            onChange={(e) => {
                              setPersistPreciseLocation(e.target.checked);
                              setLocPref(getStoredLocationPref());
                              triggerSuccessAlert(
                                e.target.checked ? 'GPS persistence enabled' : 'GPS restricted to session'
                              );
                            }}
                            className="accent-neutral-500"
                          />
                          <span>Save precise GPS across sessions</span>
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            await clearStoredLocationPref({ deleteRemote: true });
                            setLocPref(getStoredLocationPref());
                            setCitySearchQuery('');
                            setCitySearchResults([]);
                            setLocStatusMessage('All saved location data cleared.');
                            triggerSuccessAlert('Location data cleared');
                          }}
                          className={`underline underline-offset-4 cursor-pointer ${ui.muted}`}
                        >
                          Clear location data
                        </button>
                      </div>
                    </section>
                  );
                })()}

                {/* Badges */}
                <section className={`pt-6 border-t ${ui.border} space-y-4`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium">
                        Badges ({badges.filter((b) => b.isUnlocked).length}/{badges.length})
                      </div>
                      <div className={`text-xs mt-0.5 ${ui.muted}`}>
                        {streak.streakFreezes}/{streak.maxStreakFreezes || 3} streak shields available.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onBackToChat();
                        setTimeout(() => {
                          window.dispatchEvent(
                            new CustomEvent('kinich-open-streak-modal', {
                              detail: { tab: 'badges' },
                            })
                          );
                        }, 60);
                      }}
                      className={`text-xs underline underline-offset-4 cursor-pointer ${ui.muted}`}
                    >
                      Open Streak Center
                    </button>
                  </div>

                  <div className={`divide-y ${ui.divide} border-y ${ui.border}`}>
                    {badges.map((b) => (
                      <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium">
                            {b.title} ({Math.min(b.currentValue, b.targetValue)}/{b.targetValue})
                          </div>
                          <div className={`mt-0.5 ${ui.muted}`}>
                            +{b.bonusMessages} messages, +{b.bonusUploads} uploads
                            {b.bonusShields ? `, +${b.bonusShields} shield` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {b.isUnlocked && !b.isFeatured && (
                            <button
                              type="button"
                              onClick={() => {
                                UserAccountStore.setFeaturedBadge(b.id);
                                setBadges(UserAccountStore.getEvaluatedBadges(threads));
                                triggerSuccessAlert(`Equipped ${b.title}`);
                              }}
                              className="underline underline-offset-4 cursor-pointer"
                            >
                              Equip
                            </button>
                          )}
                          {b.isFeatured && <span className={ui.muted}>Equipped</span>}
                          {b.isClaimed ? (
                            <span className={ui.muted}>Claimed</span>
                          ) : b.isUnlocked ? (
                            <button
                              type="button"
                              onClick={() => {
                                const res = UserAccountStore.claimBadgeReward(b.id);
                                setBadges(UserAccountStore.getEvaluatedBadges(threads));
                                setStreak(UserAccountStore.getDailyStreak(threads));
                                if (res.rewarded) triggerSuccessAlert(`Claimed ${b.title}`);
                              }}
                              className={`px-3 py-1 text-xs font-medium cursor-pointer ${ui.primaryBtn}`}
                            >
                              Claim
                            </button>
                          ) : (
                            <span className={ui.muted}>{b.progressPct}%</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Data Export */}
                <section className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3`}>
                  <div>
                    <div className="text-sm font-medium">Export Data</div>
                    <div className={`text-xs mt-0.5 ${ui.muted}`}>
                      Download your profile and chat history as JSON.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportAll}
                    className={`px-3.5 py-2 text-xs cursor-pointer ${ui.secondaryBtn}`}
                  >
                    Export JSON
                  </button>
                </section>

                {/* Session & Account Removal */}
                {isAuthenticatedUser ? (
                  <div className="space-y-5">
                    <div className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3`}>
                      <div>
                        <div className="text-sm font-medium">Session</div>
                        <div className={`text-xs mt-0.5 ${ui.muted}`}>
                          Signed in via {profile.signinProvider === 'email' ? 'Email' : 'Google'} ({profile.email})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await UserAccountStore.signOutUser();
                          setProfile(UserAccountStore.getProfile());
                          triggerSuccessAlert('Signed out');
                        }}
                        className={`px-3.5 py-2 text-xs cursor-pointer ${ui.secondaryBtn}`}
                      >
                        Sign Out
                      </button>
                    </div>
                    <DeleteAccountButton
                      isDark={isDark}
                      onDeleted={() => {
                        setProfile(UserAccountStore.getProfile());
                        triggerSuccessAlert('Account deleted');
                      }}
                    />
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3`}>
                      <div>
                        <div className="text-sm font-medium">Guest Session</div>
                        <div className={`text-xs mt-0.5 ${ui.muted}`}>
                          Sign in to sync across devices.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await UserAccountStore.signOutUser();
                          window.location.href = '/login';
                        }}
                        className={`px-3.5 py-2 text-xs font-medium cursor-pointer ${ui.primaryBtn}`}
                      >
                        Sign In
                      </button>
                    </div>
                    <div className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3`}>
                      <div>
                        <div className="text-sm font-medium">Clear Guest Data</div>
                        <div className={`text-xs mt-0.5 ${ui.muted}`}>
                          Remove local chats, study sets, and storage keys from this browser.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClearAllHistory();
                          try {
                            localStorage.removeItem('kinich_threads_v2');
                            localStorage.removeItem('kinich_threads_v3');
                            localStorage.removeItem('kinich_threads');
                            localStorage.removeItem('kinich_knowledge_vault_v1');
                            localStorage.removeItem('kinich_user_profile_v1');
                          } catch {}
                          triggerSuccessAlert('Guest data cleared');
                        }}
                        className={`px-3.5 py-2 text-xs cursor-pointer ${ui.secondaryBtn}`}
                      >
                        Clear Data
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Free Tools */}
            {activeTab === 'tools' && <MonidFreeToolsPanel isDark={isDark} />}

            {/* History */}
            {activeTab === 'chats_projects' && (
              <div className="space-y-6">
                <div className={`pb-4 border-b ${ui.border} flex flex-wrap items-baseline justify-between gap-3`}>
                  <div>
                    <h2 className="text-lg font-medium">History</h2>
                    <p className={`text-xs mt-1 ${ui.muted}`}>
                      {threads.length} saved {threads.length === 1 ? 'conversation' : 'conversations'}.
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <button
                      type="button"
                      onClick={handleExportAll}
                      className="underline underline-offset-4 cursor-pointer"
                    >
                      Export JSON
                    </button>
                    {threads.length > 0 && !confirmClearHistory && (
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(true)}
                        className={`underline underline-offset-4 cursor-pointer ${ui.muted}`}
                      >
                        Clear All
                      </button>
                    )}
                    {threads.length > 0 && confirmClearHistory && (
                      <span className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            onClearAllHistory();
                            setConfirmClearHistory(false);
                            triggerSuccessAlert('History cleared');
                          }}
                          className={`px-2.5 py-1 text-xs font-medium cursor-pointer ${ui.primaryBtn}`}
                        >
                          Confirm ({threads.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearHistory(false)}
                          className={`underline underline-offset-4 cursor-pointer ${ui.muted}`}
                        >
                          Cancel
                        </button>
                      </span>
                    )}
                  </div>
                </div>

                {confirmClearHistory && threads.length > 0 && (
                  <p className={`text-xs ${ui.muted}`}>
                    This will permanently delete all {threads.length} saved conversations.
                  </p>
                )}

                <div className={`divide-y ${ui.divide} border-y ${ui.border}`}>
                  {threads.map((t) => (
                    <div key={t.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="truncate flex-1 min-w-0">{t.title}</div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`hidden sm:inline ${ui.muted}`}>
                          {new Date(t.createdAt).toLocaleDateString()}
                        </span>
                        {onSelectThread && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectThread(t.id);
                              onBackToChat();
                            }}
                            className="underline underline-offset-4 cursor-pointer"
                          >
                            Open
                          </button>
                        )}
                        {onDeleteThread && (
                          <button
                            type="button"
                            onClick={() => onDeleteThread(t.id)}
                            aria-label="Delete thread"
                            className={`underline underline-offset-4 cursor-pointer ${ui.muted}`}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {threads.length === 0 && (
                    <div className={`py-8 text-xs ${ui.muted}`}>No conversations yet.</div>
                  )}
                </div>
              </div>
            )}

            {/* Preferences */}
            {activeTab === 'preferences' && (
              <div className="space-y-8">
                <div className={`pb-4 border-b ${ui.border}`}>
                  <h2 className="text-lg font-medium">Preferences</h2>
                  <p className={`text-xs mt-1 ${ui.muted}`}>
                    Theme, language, background, search, and legal pages.
                  </p>
                </div>

                {/* Model Settings link */}
                <section className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">Model &amp; System Prompt</div>
                    <div className={`text-xs mt-0.5 ${ui.muted}`}>
                      Edit prompt instructions, temperature, and reasoning depth.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('models')}
                    className={`px-3.5 py-2 text-xs font-medium cursor-pointer ${ui.primaryBtn}`}
                  >
                    Open Models
                  </button>
                </section>

                {/* Theme */}
                <section className={`pt-6 border-t ${ui.border} space-y-3`}>
                  <div className="text-sm font-medium">Theme</div>
                  <div className={`grid grid-cols-2 border ${ui.border}`}>
                    <button
                      type="button"
                      onClick={() => onThemeChange('dark')}
                      className={`py-2.5 text-xs cursor-pointer ${isDark ? ui.primaryBtn : ui.muted}`}
                    >
                      Dark
                    </button>
                    <button
                      type="button"
                      onClick={() => onThemeChange('light')}
                      className={`py-2.5 text-xs cursor-pointer ${!isDark ? ui.primaryBtn : ui.muted}`}
                    >
                      Light
                    </button>
                  </div>
                </section>

                {/* Language */}
                <section className={`pt-6 border-t ${ui.border} flex flex-wrap items-center justify-between gap-3`}>
                  <div>
                    <div className="text-sm font-medium">Language</div>
                    <div className={`text-xs mt-0.5 ${ui.muted}`}>
                      Default language for explanations and study summaries.
                    </div>
                  </div>
                  <select
                    value={studyLanguage}
                    onChange={(e) => handleSelectStudyLanguage(e.target.value)}
                    aria-label="Language"
                    className={`px-3 py-2 border text-xs outline-none min-w-[160px] ${ui.select}`}
                  >
                    {SUPPORTED_STUDY_LANGUAGES.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.nativeLabel}
                      </option>
                    ))}
                  </select>
                </section>

                {/* Background Glow */}
                <section className={`pt-6 border-t ${ui.border} space-y-3`}>
                  <div>
                    <div className="text-sm font-medium">Background</div>
                    <div className={`text-xs mt-0.5 ${ui.muted}`}>
                      Ambient lighting style behind the chat screen.
                    </div>
                  </div>
                  <div className={`grid grid-cols-3 border ${ui.border}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBgGradientMode?.('dynamic-model');
                        setStoredBackgroundGradientMode('dynamic-model');
                        triggerSuccessAlert('Warm glow enabled');
                      }}
                      className={`py-2.5 text-xs cursor-pointer ${
                        bgGradientMode === 'dynamic-model' || bgGradientMode === 'exact-sunset'
                          ? ui.primaryBtn
                          : ui.muted
                      }`}
                    >
                      Warm
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBgGradientMode?.('subtle');
                        setStoredBackgroundGradientMode('subtle');
                        triggerSuccessAlert('Subtle glow enabled');
                      }}
                      className={`py-2.5 text-xs cursor-pointer ${
                        bgGradientMode === 'subtle' ? ui.primaryBtn : ui.muted
                      }`}
                    >
                      Subtle
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBgGradientMode?.('off');
                        setStoredBackgroundGradientMode('off');
                        triggerSuccessAlert('Solid base enabled');
                      }}
                      className={`py-2.5 text-xs cursor-pointer ${
                        bgGradientMode === 'off' ? ui.primaryBtn : ui.muted
                      }`}
                    >
                      Off
                    </button>
                  </div>
                </section>

                {/* Search & Safety */}
                <section className={`pt-6 border-t ${ui.border} divide-y ${ui.divide}`}>
                  <div className="pb-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">Web Search Grounding</div>
                      <div className={`text-xs mt-0.5 ${ui.muted}`}>
                        Enable real-time web search by default.
                      </div>
                    </div>
                    <SimpleSwitch
                      checked={webSearchDefault}
                      label="Web Search Grounding"
                      isDark={isDark}
                      onClick={() => onToggleWebSearchDefault(!webSearchDefault)}
                    />
                  </div>
                  <div className="pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium">SafeSearch &amp; Upload Guard</div>
                      <div className={`text-xs mt-0.5 ${ui.muted}`}>
                        Explicit media pulls and prohibited uploads are filtered automatically.
                      </div>
                    </div>
                    <span className={`text-xs shrink-0 ${ui.muted}`}>On</span>
                  </div>
                </section>

                {/* Legal */}
                <section className={`pt-6 border-t ${ui.border} space-y-3`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-sm font-medium">Legal</div>
                    <span className={`text-xs ${ui.muted}`}>DPDP Act 2023 / IT Act 2000</span>
                  </div>
                  <div className={`divide-y ${ui.divide} border-y ${ui.border}`}>
                    {[
                      { title: 'Terms of Service', path: '/terms', desc: 'Acceptable use, subscriptions & accounts' },
                      { title: 'Privacy Policy', path: '/privacy', desc: 'Data handling, DPDP & subprocessors' },
                      { title: 'Refund Policy', path: '/refund', desc: '7-day refund guarantee' },
                      { title: 'Acceptable Use Policy', path: '/acceptable-use', desc: 'Safety rules & upload guidelines' },
                      { title: 'Cookie Notice', path: '/cookies', desc: 'Essential storage & preference cookies' },
                      { title: 'Contact & Grievance', path: '/contact', desc: 'Support & Grievance Officer SLA' },
                    ].map((item) => (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => {
                          window.dispatchEvent(
                            new CustomEvent('kinich-navigate-route', { detail: { path: item.path } })
                          );
                        }}
                        className="w-full py-3 text-left flex items-baseline justify-between gap-3 cursor-pointer"
                      >
                        <span className="text-xs font-medium">{item.title}</span>
                        <span className={`text-xs truncate hidden sm:inline ${ui.muted}`}>{item.desc}</span>
                      </button>
                    ))}
                  </div>
                  <div className={`pt-1 text-xs flex flex-wrap items-center justify-between gap-2 ${ui.muted}`}>
                    <span>kinich.app@kinich.app</span>
                    <button
                      type="button"
                      onClick={() => {
                        window.dispatchEvent(
                          new CustomEvent('kinich-navigate-route', { detail: { path: '/legal' } })
                        );
                      }}
                      className="underline underline-offset-4 cursor-pointer"
                    >
                      Legal Hub
                    </button>
                  </div>
                </section>
              </div>
            )}

            <div className="pt-8">
              <SiteFooter
                isDark={isDark}
                onNavigate={(path) => {
                  window.dispatchEvent(new CustomEvent('kinich-navigate-route', { detail: { path } }));
                }}
              />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};
