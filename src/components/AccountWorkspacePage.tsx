import React, { useState, useEffect, Suspense, lazy } from 'react';
import {
  ArrowLeft,
  User,
  FolderOpen,
  SlidersHorizontal,
  Database,
  Check,
  ChevronRight,
  Download,
  AlertTriangle,
  Sun,
  Moon,
  CheckCircle2,
  MessageSquare,
  Trash2,
  Zap,
  Flame,
  Bell,
  Clock,
  RefreshCw,
  Award,
  Gift,
  Shield,
  MapPin,
  Navigation,
  Receipt,
  RotateCcw,
  XCircle,
  ExternalLink,
  ShieldCheck,
  Globe,
  X,
  Search,
  Cpu,
  Upload,
  Wrench,
} from 'lucide-react';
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
import { StudyLanguageDropdown } from './CustomSearchSelect';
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
import { auth, getAuthHeaders } from '../lib/firebase';
import { SiteFooter } from './LegalAndInfoPages';
import {
  BackgroundGradientMode,
  getModelGradientTheme,
  EXACT_SUNSET_ORANGE_THEME,
  setStoredBackgroundGradientMode,
} from '../lib/modelGradients';

export type AccountTab = 'profile' | 'models' | 'tools' | 'billing' | 'pricing' | 'chats_projects' | 'preferences' | 'database';

const CANCELLATION_SURVEY_REASONS = [
  {
    id: 'too_expensive',
    label: "Too expensive / pricing doesn't fit my current budget",
  },
  {
    id: 'not_using_enough',
    label: 'Not using Kinich frequently enough to justify a monthly plan',
  },
  {
    id: 'missing_features',
    label: 'Missing specific features, integrations, or workflows I need',
  },
  {
    id: 'found_alternative',
    label: 'Switched to a different AI research or chat platform',
  },
  {
    id: 'technical_issues',
    label: 'Experienced technical, latency, or billing issues',
  },
  {
    id: 'project_completed',
    label: 'Completed my project / only needed temporary access',
  },
];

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
      ? `${reasonObj?.label || selectedSurveyReason} — ${surveyComments.trim()}`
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
              ? 'Your subscription has been terminated via Dodo Payments and your account state is now Free Tier.'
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
        text: data?.error || 'Dodo Customer Portal is available after your first live subscription checkout.',
      });
    } catch {
      setFeedbackBanner({
        type: 'error',
        text: 'Could not open Dodo Customer Portal right now.',
      });
    } finally {
      setPortalBusy(false);
    }
  };

  const effectivePlan =
    billingMe?.effectivePlan && billingMe.effectivePlan !== 'free'
      ? billingMe.effectivePlan
      : currentPlan;

  return (
    <div
      className={`p-5 sm:p-6 rounded-2xl border space-y-4 transition-all ${
        isDark ? 'bg-white/[0.02] border-white/10 text-white' : 'bg-white border-black/15 text-[#18181b] shadow-xs'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-red-500/10 border border-red-500/25 flex items-center justify-center text-red-400">
            <XCircle className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold tracking-tight">
              Cancel Subscription &amp; Plan Termination
            </h3>
            <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
              Terminate your active Dodo Payments subscription at period end or immediately, or manage via the Dodo Portal.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {effectivePlan === 'free' && (
            <button
              type="button"
              onClick={handleRestoreSubscription}
              disabled={isSubmittingCancel}
              className="px-3.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-xs font-bold cursor-pointer transition-colors"
            >
              {isSubmittingCancel ? 'Restoring...' : 'Restore Spark Subscription'}
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenDodoPortal}
            disabled={portalBusy}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              isDark
                ? 'bg-white/5 hover:bg-white/10 border-white/15 text-neutral-200'
                : 'bg-neutral-100 hover:bg-neutral-200 border-black/15 text-neutral-800'
            }`}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{portalBusy ? 'Opening Portal...' : 'Dodo Billing Portal'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFeedbackBanner(null);
              setIsCancelModalOpen(true);
            }}
            className="px-4 py-2 rounded-xl border border-red-500/40 bg-red-500/15 hover:bg-red-500/25 text-red-400 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <XCircle className="w-3.5 h-3.5" />
            <span>Cancel Subscription</span>
          </button>
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedbackBanner.type === 'success'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/35 bg-red-500/10 text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-[11px] font-semibold opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Cancel Subscription Confirmation Modal with Reason-for-Cancellation Survey */}
      {isCancelModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-subscription-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
        >
          <div
            className={`w-full max-w-lg rounded-2xl border p-6 space-y-5 shadow-2xl ${
              isDark ? 'bg-[#121216] border-white/15 text-white' : 'bg-white border-black/15 text-[#18181b]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h4 id="cancel-subscription-modal-title" className="text-base font-bold">
                    Confirm Subscription Cancellation
                  </h4>
                  <p className={`text-xs ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
                    Current Active Plan: <strong>{effectivePlan.toUpperCase()}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCancelModalOpen(false)}
                className="p-1.5 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancelSubscription} className="space-y-4">
              {/* Reason-for-Cancellation Survey */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold opacity-80">
                  Reason for Cancellation Survey
                </label>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {CANCELLATION_SURVEY_REASONS.map((reason) => {
                    const checked = selectedSurveyReason === reason.id;
                    return (
                      <label
                        key={reason.id}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                          checked
                            ? 'border-[#FC4C01] bg-[#FC4C01]/10 font-semibold'
                            : isDark
                            ? 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                            : 'border-black/10 bg-neutral-50 hover:bg-neutral-100'
                        }`}
                      >
                        <input
                          type="radio"
                          name="cancellation_survey_reason"
                          value={reason.id}
                          checked={checked}
                          onChange={() => setSelectedSurveyReason(reason.id)}
                          className="accent-[#FC4C01]"
                        />
                        <span>{reason.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Additional Feedback */}
              <div>
                <label className="block text-xs font-semibold mb-1 opacity-80">
                  Additional Feedback (Optional)
                </label>
                <textarea
                  rows={2}
                  value={surveyComments}
                  onChange={(e) => setSurveyComments(e.target.value)}
                  placeholder="Tell us how we can improve Kinich..."
                  className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${
                    isDark
                      ? 'bg-black/40 border-white/15 text-white placeholder:text-neutral-500'
                      : 'bg-neutral-50 border-black/15 text-black placeholder:text-neutral-400'
                  }`}
                />
              </div>

              {/* Termination Mode Choice */}
              <div className="space-y-2 pt-1">
                <label className="block text-xs font-semibold opacity-80">
                  When should cancellation take effect?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTerminationMode('period_end')}
                    className={`p-3 rounded-xl border text-left text-xs cursor-pointer transition-all ${
                      terminationMode === 'period_end'
                        ? 'border-[#FC4C01] bg-[#FC4C01]/10'
                        : isDark
                        ? 'border-white/10 bg-white/[0.02]'
                        : 'border-black/10 bg-neutral-50'
                    }`}
                  >
                    <div className="font-bold">At End of Billing Period</div>
                    <div className="text-[11px] opacity-70 mt-0.5">
                      Keep {effectivePlan.toUpperCase()} features until your current cycle ends.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTerminationMode('immediate')}
                    className={`p-3 rounded-xl border text-left text-xs cursor-pointer transition-all ${
                      terminationMode === 'immediate'
                        ? 'border-red-500 bg-red-500/10'
                        : isDark
                        ? 'border-white/10 bg-white/[0.02]'
                        : 'border-black/10 bg-neutral-50'
                    }`}
                  >
                    <div className="font-bold text-red-400">Terminate Immediately</div>
                    <div className="text-[11px] opacity-70 mt-0.5">
                      End subscription right now and switch to Free Tier.
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-500/15">
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(false)}
                  className={`px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                    isDark ? 'border-white/15 text-neutral-300' : 'border-black/15 text-neutral-700'
                  }`}
                >
                  Keep My Subscription
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCancel}
                  className="px-4 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-white text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                >
                  {isSubmittingCancel ? 'Terminating via Dodo API...' : 'Confirm & Terminate Subscription'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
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
    '7-Day Money-Back Guarantee — Customer requested full refund'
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
            `Refund processed (${res.refund?.refund_id || 'confirmed'}) via Dodo Payments API! Funds are being returned to your original payment method.`,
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
        text: err?.message || 'Network error while calling Dodo Payments Refund API.',
      });
    } finally {
      setRefundBusy(false);
    }
  };

  const latestRefunded = Array.isArray(billingMe?.refunds) && billingMe.refunds.length > 0
    ? billingMe.refunds[0]
    : null;
  const refundablePayments = Array.isArray(billingMe?.payments)
    ? billingMe.payments.filter((p: any) => p.status !== 'refunded')
    : [];
  const isEligible = Boolean(
    billingMe?.refundEligible !== false || refundablePayments.length > 0 || currentPlan !== 'free'
  );

  return (
    <div
      className={`p-5 sm:p-6 rounded-2xl border space-y-4 transition-all ${
        isDark ? 'bg-white/[0.02] border-white/10 text-white' : 'bg-white border-black/15 text-[#18181b] shadow-xs'
      }`}
    >
      {/* Header & Eligibility Badge */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#FC4C01]/15 border border-[#FC4C01]/35 flex items-center justify-center text-[#FC4C01]">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold tracking-tight">
                Refund Policy &amp; 7-Day Money-Back Guarantee
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                  latestRefunded && refundablePayments.length === 0 && currentPlan === 'free'
                    ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                    : isEligible
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-neutral-500/15 text-neutral-400 border border-neutral-500/30'
                }`}
              >
                {latestRefunded && refundablePayments.length === 0 && currentPlan === 'free'
                  ? `Refund Processed (${latestRefunded.dodo_refund_id})`
                  : 'Eligible for 7-Day Full Refund'}
              </span>
            </div>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
              Transparent refund eligibility and one-click Dodo Payments API refund processing.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleTriggerRefundRequest}
          disabled={refundBusy}
          className="px-4 py-2 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs disabled:opacity-50"
        >
          <RotateCcw className={`w-3.5 h-3.5 ${refundBusy ? 'animate-spin' : ''}`} />
          <span>{refundBusy ? 'Processing Refund...' : 'Request Refund'}</span>
        </button>
      </div>

      {/* Refund Selector Bar */}
      <div
        className={`p-3.5 rounded-xl border grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs ${
          isDark ? 'bg-black/40 border-white/10' : 'bg-neutral-50 border-black/10'
        }`}
      >
        <div>
          <label className="block text-xs font-medium opacity-75 mb-1">
            Subscription Charge / Invoice
          </label>
          <select
            value={selectedPaymentId}
            onChange={(e) => setSelectedPaymentId(e.target.value)}
            className={`w-full px-3 py-1.5 rounded-lg border text-xs outline-none ${
              isDark ? 'bg-[#18181b] border-white/15 text-white' : 'bg-white border-black/15 text-black'
            }`}
          >
            {refundablePayments.length > 0 ? (
              refundablePayments.map((p: any) => (
                <option key={p.dodo_payment_id} value={p.dodo_payment_id}>
                  {p.dodo_payment_id} — {((Number(p.amount) || 0) / 100).toFixed(2)} {p.currency || 'USD'}
                </option>
              ))
            ) : (
              <option value="">Most Recent Subscription Charge ({currentPlan.toUpperCase()})</option>
            )}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium opacity-75 mb-1">
            Refund Reason
          </label>
          <select
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
            className={`w-full px-3 py-1.5 rounded-lg border text-xs outline-none ${
              isDark ? 'bg-[#18181b] border-white/15 text-white' : 'bg-white border-black/15 text-black'
            }`}
          >
            <option value="7-Day Money-Back Guarantee — Customer requested full refund">
              7-Day Money-Back Guarantee (Full Refund)
            </option>
            <option value="Cancelled subscription and requesting money back">
              Cancelled subscription and requesting money back
            </option>
            <option value="Accidental purchase or wrong billing interval">
              Accidental purchase or wrong billing interval
            </option>
            <option value="Duplicate subscription charge">Duplicate subscription charge</option>
          </select>
        </div>
      </div>

      {refundBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            refundBanner.type === 'success'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/35 bg-red-500/10 text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {refundBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{refundBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setRefundBanner(null)}
            className="text-[11px] font-semibold opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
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
  const readyToClaimCount = pendingMilestoneTiers.filter(
    (tier) => successfulReferralsCount >= tier.targetReferrals
  ).length;

  const inviteUrl =
    dashboardData?.link || referralStatus?.referralUrl || eightRefState.inviteUrl;
  const referralCode =
    dashboardData?.code || referralStatus?.referralCode || eightRefState.code;

  return (
    <div
      data-testid="account-referrals-rewards-section"
      className={`p-5 sm:p-6 rounded-2xl border space-y-5 transition-all ${
        isDark
          ? 'bg-white/[0.02] border-white/10 text-white'
          : 'bg-white border-black/15 text-[#18181b] shadow-xs'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#FC4C01]/15 border border-[#FC4C01]/35 flex items-center justify-center text-[#FC4C01]">
            <Gift className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold tracking-tight">
                Successful Referrals &amp; Pending Rewards
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#FC4C01]/15 text-[#FC4C01] border border-[#FC4C01]/30">
                Code: {referralCode}
              </span>
            </div>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}>
              View your referred signups, qualification status, and pending milestone rewards.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(inviteUrl).catch(() => {});
              setCopiedLink(true);
              setTimeout(() => setCopiedLink(false), 2000);
            }}
            className="px-3.5 py-2 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Gift className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Copied Invite Link' : 'Copy Invite Link'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadReferralsAndRewards()}
            disabled={loading}
            className={`p-2 rounded-xl border transition-colors cursor-pointer ${
              isDark
                ? 'border-white/15 hover:bg-white/10 text-neutral-300'
                : 'border-black/15 hover:bg-neutral-100 text-neutral-700'
            }`}
            title="Refresh referrals & rewards"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          className={`p-3.5 rounded-xl border ${
            isDark ? 'bg-black/40 border-white/10' : 'bg-neutral-50 border-black/10'
          }`}
        >
          <div className="text-[11px] font-medium text-neutral-400">Successful Referrals</div>
          <div className="text-lg font-bold font-mono text-emerald-400 mt-0.5">
            {successfulReferralsCount}
          </div>
          <div className="text-[10px] text-neutral-500 mt-0.5">
            Verified &amp; qualified signups
          </div>
        </div>

        <div
          className={`p-3.5 rounded-xl border ${
            isDark ? 'bg-black/40 border-white/10' : 'bg-neutral-50 border-black/10'
          }`}
        >
          <div className="text-[11px] font-medium text-neutral-400">Pending Referrals</div>
          <div className="text-lg font-bold font-mono text-amber-400 mt-0.5">
            {pendingReferralsCount}
          </div>
          <div className="text-[10px] text-neutral-500 mt-0.5">
            Awaiting first core action
          </div>
        </div>

        <div
          className={`p-3.5 rounded-xl border ${
            isDark ? 'bg-black/40 border-white/10' : 'bg-neutral-50 border-black/10'
          }`}
        >
          <div className="text-[11px] font-medium text-neutral-400">Pending Rewards</div>
          <div className="text-lg font-bold font-mono text-[#FC4C01] mt-0.5">
            {pendingMilestoneTiers.length}
            {readyToClaimCount > 0 ? ` (${readyToClaimCount} Claimable)` : ''}
          </div>
          <div className="text-[10px] text-neutral-500 mt-0.5">
            {eightRefState.claimedTiers.length} of {REFERRAL_8_REWARD_TIERS.length} tiers claimed
          </div>
        </div>
      </div>

      {claimNotice && (
        <div className="p-3 rounded-xl border border-[#FC4C01]/40 bg-[#FC4C01]/10 text-xs font-medium flex items-center justify-between gap-2">
          <span>{claimNotice}</span>
          <button
            type="button"
            onClick={() => setClaimNotice(null)}
            className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Two-Column / Stacked Breakdown: Successful Referrals List & Pending Rewards List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Column 1: Successful & Pending Referrals List */}
        <div
          className={`p-4 rounded-xl border space-y-3 ${
            isDark ? 'bg-black/30 border-white/10' : 'bg-neutral-50/70 border-black/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold opacity-80">
              Referral Signups ({referralList.length || successfulReferralsCount})
            </h4>
            <span className="text-[11px] text-neutral-400">
              {successfulReferralsCount} qualified
            </span>
          </div>

          {referralList.length > 0 ? (
            <div className="space-y-2 max-h-60 overflow-y-auto slim-scrollbar pr-1">
              {referralList.map((ref) => {
                const isQualified =
                  ref.status === 'qualified' ||
                  ref.status === 'rewarded' ||
                  Boolean(ref.qualifiedAt);
                return (
                  <div
                    key={ref.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                      isDark
                        ? 'bg-white/[0.02] border-white/10'
                        : 'bg-white border-black/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold truncate">
                        User {ref.referredUserId ? ref.referredUserId.slice(0, 12) : ref.id.slice(0, 10)}
                      </div>
                      <div className="text-[11px] text-neutral-400 mt-0.5">
                        Joined{' '}
                        {ref.createdAt
                          ? new Date(ref.createdAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : 'Recently'}
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                        isQualified
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                      }`}
                    >
                      {isQualified ? 'Successful' : 'Pending'}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : successfulReferralsCount > 0 ? (
            <div className="space-y-2">
              {Array.from({ length: Math.min(successfulReferralsCount, 8) }).map((_, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10'
                  }`}
                >
                  <div>
                    <div className="font-semibold">Referred Friend #{idx + 1}</div>
                    <div className="text-[11px] text-neutral-400">
                      Verified invite via code {referralCode}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    Successful
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div
              className={`p-5 rounded-xl border text-center space-y-1.5 ${
                isDark ? 'bg-white/[0.01] border-white/5' : 'bg-white border-black/5'
              }`}
            >
              <div className="text-xs font-semibold">No referrals recorded yet</div>
              <p className="text-[11px] text-neutral-400">
                Share your invite link above to earn bonus prompts, uploads, and study sessions.
              </p>
            </div>
          )}
        </div>

        {/* Column 2: Pending & Claimed Milestone Rewards */}
        <div
          className={`p-4 rounded-xl border space-y-3 ${
            isDark ? 'bg-black/30 border-white/10' : 'bg-neutral-50/70 border-black/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold opacity-80">
              Pending &amp; Claimed Rewards
            </h4>
            <span className="text-[11px] text-neutral-400">
              {pendingMilestoneTiers.length} pending
            </span>
          </div>

          <div className="space-y-2">
            {REFERRAL_8_REWARD_TIERS.map((tier) => {
              const isClaimed = eightRefState.claimedTiers.includes(tier.targetReferrals);
              const isUnlocked = successfulReferralsCount >= tier.targetReferrals;
              const remaining = Math.max(0, tier.targetReferrals - successfulReferralsCount);

              return (
                <div
                  key={tier.targetReferrals}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                    isUnlocked && !isClaimed
                      ? 'border-[#FC4C01]/50 bg-[#FC4C01]/[0.06]'
                      : isDark
                      ? 'bg-white/[0.02] border-white/10'
                      : 'bg-white border-black/10'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">
                        {tier.targetReferrals}{' '}
                        {tier.targetReferrals === 1 ? 'Referral' : 'Referrals'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          isClaimed
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : isUnlocked
                            ? 'bg-[#FC4C01]/20 text-[#FC4C01]'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {isClaimed
                          ? 'Claimed'
                          : isUnlocked
                          ? 'Pending Claim'
                          : `Pending (${remaining} more)`}
                      </span>
                    </div>
                    <div className="text-[11px] text-neutral-400 truncate">
                      +{tier.bonusMessages} Prompts · +{tier.bonusUploads} Uploads · +
                      {tier.bonusQuizzes} Quizzes
                    </div>
                  </div>

                  {isClaimed ? (
                    <span className="text-xs font-semibold text-emerald-400 shrink-0">
                      Claimed ✓
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const res = claimEightReferralTier(tier.targetReferrals);
                        setEightRefState(res.state);
                        setClaimNotice(res.message);
                        setTimeout(() => setClaimNotice(null), 4000);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0 transition-colors ${
                        isUnlocked
                          ? 'bg-[#FC4C01] hover:bg-[#e04300] text-white'
                          : isDark
                          ? 'border border-white/15 bg-white/5 hover:bg-white/10 text-neutral-300'
                          : 'border border-black/15 bg-neutral-100 hover:bg-neutral-200 text-neutral-700'
                      }`}
                    >
                      Claim
                    </button>
                  )}
                </div>
              );
            })}

            {serverRewards.map((rw) => (
              <div
                key={rw.id}
                className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                  isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold truncate">{rw.reason || 'Referral Bonus Credit'}</div>
                  <div className="text-[11px] text-neutral-400">
                    +{rw.days || 7} days bonus access
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                  Credited
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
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
  nsfwMode = false,
  onToggleNsfwMode,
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
    // Load & sync profile + active model + streak reminder settings with backend on mount (signed-in accounts only)
    if (UserAccountStore.isGuest()) {
      return;
    }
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
      if (e.key === 'Escape') {
        onBackToChat();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBackToChat]);

  const triggerSuccessAlert = (msg: string) => {
    setSavedSuccessAlert(msg);
    setTimeout(() => setSavedSuccessAlert(null), 3000);
  };

  const isDark = theme === 'dark';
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
    triggerSuccessAlert(
      `Study & explanation language set to ${matched ? matched.nativeLabel : lang}`
    );
  };

  const isAuthenticatedUser = Boolean(!UserAccountStore.isGuest());

  const navItems: { id: AccountTab; label: string; icon: React.ReactNode }[] = [
    { id: 'profile', label: 'Profile & Account', icon: <User className="w-4 h-4" /> },
    { id: 'models', label: 'Model Settings', icon: <Cpu className="w-4 h-4" /> },
    { id: 'tools', label: 'Free Tools', icon: <Wrench className="w-4 h-4" /> },
    { id: 'billing', label: 'Billing & Refunds', icon: <Receipt className="w-4 h-4" /> },
    { id: 'pricing', label: 'Plans & Pricing ($3 / $9)', icon: <Zap className="w-4 h-4" /> },
    { id: 'preferences', label: 'App Preferences', icon: <SlidersHorizontal className="w-4 h-4" /> },
    { id: 'chats_projects', label: 'Chat History & Export', icon: <FolderOpen className="w-4 h-4" /> },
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
    triggerSuccessAlert('Profile & backend synced');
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
    triggerSuccessAlert('Exported all conversations');
  };

  const currentTabItem = navItems.find((n) => n.id === activeTab) || navItems[0];

  return (
    <div
      className={`h-screen w-full flex flex-col overflow-hidden select-text transition-colors duration-200 ${
        isDark ? 'bg-[#09090b] text-[#f4f4f5]' : 'bg-[#fafafa] text-[#09090b]'
      }`}
    >
      {/* Top Header Navigation Bar */}
      <header className="h-14 px-4 sm:px-6 bg-transparent flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToChat}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
              isDark
                ? 'bg-white/[0.06] hover:bg-white/[0.12] border-white/15 text-white'
                : 'bg-neutral-100 hover:bg-neutral-200 border-black/10 text-black'
            }`}
            title="Return to Chat (Esc)"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Chat</span>
            <kbd
              className={`hidden sm:inline-block text-[10px] px-1 py-0.2 rounded border font-mono ${
                isDark ? 'bg-black/40 border-white/20 text-neutral-400' : 'bg-white border-black/20 text-neutral-600'
              }`}
            >
              Esc
            </kbd>
          </button>

          <div className="h-4 w-px bg-neutral-500/20 hidden sm:block" />

          {/* Breadcrumbs */}
          <nav className="hidden sm:flex items-center gap-2 text-xs font-medium text-neutral-400">
            <span>Settings</span>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className={`font-semibold ${isDark ? 'text-white' : 'text-black'}`}>
              {currentTabItem.label}
            </span>
          </nav>
        </div>

        {/* Right Header Status */}
        <div className="flex items-center gap-3">
          {savedSuccessAlert && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{savedSuccessAlert}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pl-2">
            <div className="w-7 h-7 rounded-full overflow-hidden border border-white/20 shrink-0 bg-neutral-800 flex items-center justify-center font-bold text-xs text-white">
              {profile.avatar ? (
                <img
                  src={profile.avatar}
                  alt={profile.displayName}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <span>{(profile.displayName || 'U').charAt(0).toUpperCase()}</span>
              )}
            </div>
            <div className="hidden sm:block text-xs font-semibold">{profile.displayName || 'User'}</div>
          </div>
        </div>
      </header>

      {/* Main Workspace Body */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {/* Mobile Tab Switcher */}
        <div
          role="tablist"
          aria-label="Account and settings sections"
          className="md:hidden flex items-center gap-1.5 p-3 bg-transparent shrink-0 overflow-x-auto scrollbar-none"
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
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = navItems[(idx + 1) % navItems.length];
                    setActiveTab(next.id);
                    document.getElementById(`account-mobile-tab-${next.id}`)?.focus();
                  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const prev = navItems[(idx - 1 + navItems.length) % navItems.length];
                    setActiveTab(prev.id);
                    document.getElementById(`account-mobile-tab-${prev.id}`)?.focus();
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    setActiveTab(navItems[0].id);
                    document.getElementById(`account-mobile-tab-${navItems[0].id}`)?.focus();
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    const last = navItems[navItems.length - 1];
                    setActiveTab(last.id);
                    document.getElementById(`account-mobile-tab-${last.id}`)?.focus();
                  }
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? isDark
                      ? 'bg-white text-black font-semibold'
                      : 'bg-black text-white font-semibold'
                    : isDark
                    ? 'text-neutral-400 hover:text-white bg-white/5'
                    : 'text-neutral-600 hover:text-black bg-black/5'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Desktop Left Navigation Rail */}
        <aside
          className={`hidden md:flex flex-col w-64 lg:w-72 shrink-0 border-r p-4 justify-between overflow-y-auto slim-scrollbar ${
            isDark ? 'border-white/10 bg-[#0d0d10]' : 'border-black/10 bg-[#f7f7f9]'
          }`}
        >
          <div className="space-y-4">
            <div className="p-3 rounded-xl border flex items-center gap-3">
              <div className="w-10 h-10 rounded-full overflow-hidden border border-white/20 shrink-0 bg-neutral-800 flex items-center justify-center font-bold text-sm text-white">
                {profile.avatar ? (
                  <img
                    src={profile.avatar}
                    alt={profile.displayName}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                ) : (
                  <span>{(profile.displayName || 'U').charAt(0).toUpperCase()}</span>
                )}
              </div>
              <div className="overflow-hidden">
                <div className="text-xs font-bold truncate">{profile.displayName || 'User'}</div>
                <div className="text-[11px] text-neutral-400 truncate">@{profile.username || 'user'}</div>
              </div>
            </div>

            <nav role="tablist" aria-label="Account and settings navigation" className="space-y-1">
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
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        const next = navItems[(idx + 1) % navItems.length];
                        setActiveTab(next.id);
                        document.getElementById(`account-desktop-tab-${next.id}`)?.focus();
                      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        const prev = navItems[(idx - 1 + navItems.length) % navItems.length];
                        setActiveTab(prev.id);
                        document.getElementById(`account-desktop-tab-${prev.id}`)?.focus();
                      } else if (e.key === 'Home') {
                        e.preventDefault();
                        setActiveTab(navItems[0].id);
                        document.getElementById(`account-desktop-tab-${navItems[0].id}`)?.focus();
                      } else if (e.key === 'End') {
                        e.preventDefault();
                        const last = navItems[navItems.length - 1];
                        setActiveTab(last.id);
                        document.getElementById(`account-desktop-tab-${last.id}`)?.focus();
                      }
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                      isActive
                        ? isDark
                          ? 'bg-white text-black font-semibold'
                          : 'bg-black text-white font-semibold'
                        : isDark
                        ? 'text-neutral-300 hover:bg-white/5 hover:text-white'
                        : 'text-neutral-600 hover:bg-black/5 hover:text-black'
                    }`}
                  >
                    <span>{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-4 border-t border-neutral-500/10">
            <button
              onClick={onBackToChat}
              className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                isDark
                  ? 'border-white/10 hover:bg-white/10 text-neutral-300 hover:text-white'
                  : 'border-black/10 hover:bg-black/5 text-neutral-700 hover:text-black'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Back to Chat</span>
            </button>
          </div>
        </aside>

        {/* Right Main Content Canvas */}
        <main
          id={`account-tabpanel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`account-desktop-tab-${activeTab}`}
          className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 lg:p-10 slim-scrollbar"
        >
          <div className={`${activeTab === 'pricing' ? 'max-w-6xl' : 'max-w-3xl xl:max-w-4xl'} mx-auto space-y-6 pb-16`}>
            {/* Tab: Model Settings */}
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

            {/* Tab: Plans & Pricing ($1 Spark / $5 Fire) */}
            {activeTab === 'pricing' && (
              <Suspense fallback={<ModalSkeleton isDark={isDark} />}>
                <PricingModal
                  isOpen={true}
                  onClose={onBackToChat}
                  isDark={isDark}
                  embedded={true}
                />
              </Suspense>
            )}

            {/* Tab: Dedicated Billing, Cancellation & Refunds */}
            {activeTab === 'billing' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                    Billing, Refunds &amp; Subscription Cancellation
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                    Manage your Dodo Payments subscription, request a 7-day refund, cancel your plan, or download past invoices.
                  </p>
                </div>

                {isAuthenticatedUser ? (
                  <>
                    <ReferralsAndRewardsSection isDark={isDark} />
                    <RefundPolicySection isDark={isDark} />
                    <CancelSubscriptionSection isDark={isDark} />
                    <Suspense
                      fallback={
                        <div className="space-y-3">
                          <Skeleton isDark={isDark} className="h-12 w-full rounded-2xl" />
                          <Skeleton isDark={isDark} className="h-32 w-full rounded-2xl" />
                        </div>
                      }
                    >
                      <BillingHistorySection isDark={isDark} />
                    </Suspense>
                  </>
                ) : (
                  <div className="space-y-6">
                    <ReferralsAndRewardsSection isDark={isDark} />
                    <div
                      className={`p-6 rounded-2xl border text-center space-y-3 ${
                        isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                      }`}
                    >
                      <p className="text-sm font-semibold">Sign in to manage billing &amp; subscriptions</p>
                      <p className="text-xs text-neutral-400 max-w-md mx-auto">
                        You are browsing as a Guest. Sign in with Google or Email to subscribe to Spark or Fire, view invoices, or request refunds.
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
                        className="px-4 py-2 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-semibold cursor-pointer transition-colors"
                      >
                        Sign in with Google or Email
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab: Profile, AI Model & Backend */}
            {activeTab === 'profile' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                      Profile & Backend
                    </h2>
                    <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                      Unified profile identity, daily streak reminders, and live backend sync.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      syncWithProfileBackend();
                      triggerSuccessAlert('Synced profile & AI settings to backend');
                    }}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isDark
                        ? 'bg-white/[0.05] hover:bg-white/[0.1] border-white/15 text-white'
                        : 'bg-white hover:bg-neutral-100 border-black/15 text-black'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingBackend ? 'animate-spin' : ''}`} />
                    <span>
                      {syncingBackend
                        ? 'Syncing Backend...'
                        : backendSyncedAt
                        ? `Backend Synced · ${new Date(backendSyncedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`
                        : 'Sync Backend Now'}
                    </span>
                  </button>
                </div>

                {/* Identity Card */}
                <div
                  className={`p-5 rounded-2xl border space-y-4 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1">
                        Display Name
                      </label>
                      <input
                        type="text"
                        value={profile.displayName}
                        onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
                        onBlur={() => handleSaveProfile({ displayName: profile.displayName })}
                        className={`w-full px-3 py-2 rounded-xl border text-sm font-medium outline-none transition-all ${
                          isDark
                            ? 'bg-black/50 border-white/15 focus:border-white text-white'
                            : 'bg-neutral-50 border-black/15 focus:border-black text-black'
                        }`}
                        placeholder="Your name"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1">
                        Username
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-xs text-neutral-500">@</span>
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
                          className={`w-full pl-7 pr-3 py-2 rounded-xl border text-sm font-medium outline-none transition-all ${
                            isDark
                              ? 'bg-black/50 border-white/15 focus:border-white text-white'
                              : 'bg-neutral-50 border-black/15 focus:border-black text-black'
                          }`}
                          placeholder="username"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-neutral-400 mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        value={profile.email}
                        onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                        onBlur={() => handleSaveProfile({ email: profile.email })}
                        className={`w-full px-3 py-2 rounded-xl border text-sm font-medium outline-none transition-all ${
                          isDark
                            ? 'bg-black/50 border-white/15 focus:border-white text-white'
                            : 'bg-neutral-50 border-black/15 focus:border-black text-black'
                        }`}
                      />
                    </div>
                  </div>
                </div>

                {isAuthenticatedUser ? (
                  <div
                    className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                      isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                    }`}
                  >
                    <div className="text-xs font-semibold">
                      Subscription, invoices &amp; refunds
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('pricing')}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                          isDark ? 'border-white/15 hover:bg-white/5 text-white' : 'border-black/15 hover:bg-black/5 text-black'
                        }`}
                      >
                        Plans
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('billing')}
                        className="px-3 py-1.5 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-semibold cursor-pointer"
                      >
                        Billing &amp; Refunds
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`p-5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                      isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-bold">Sign in to sync your Vault &amp; account</div>
                      <div className="text-xs text-neutral-400 mt-0.5">
                        Create a free account with Google or Email to save to the Vault, claim streak bonuses, and manage subscriptions.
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
                      className="px-4 py-2 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      Sign in
                    </button>
                  </div>
                )}

                {/* Successful Referrals & Pending Rewards Section */}
                <ReferralsAndRewardsSection isDark={isDark} />

                {/* Daily Streak & Reminder Notification Settings Card */}
                <div
                  className={`p-5 rounded-2xl border space-y-4 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#FC4C01]/15 border border-[#FC4C01]/40 flex items-center justify-center shrink-0">
                        <Flame className="w-4 h-4 text-[#FC4C01] fill-[#FC4C01]" />
                      </div>
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          <span>Daily Streak & Reminder Notifications</span>
                          <span className="px-2 py-0.5 rounded text-[11px] font-mono tabular-nums bg-[#FC4C01]/15 text-[#FC4C01] border border-[#FC4C01]/30">
                            {streak.currentStreak}d Streak
                          </span>
                        </div>
                        <div className="text-xs text-neutral-400 mt-0.5">
                          Reminds you via toast notification if you haven't completed your daily Kinich interaction by your scheduled time.
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const updated = UserAccountStore.updateStreakReminderSettings({
                          reminderEnabled: !streak.reminderEnabled,
                        });
                        setStreak(updated);
                        triggerSuccessAlert(
                          updated.reminderEnabled
                            ? `Daily reminder enabled (${updated.reminderTime})`
                            : 'Daily reminder paused'
                        );
                      }}
                      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                        streak.reminderEnabled
                          ? 'bg-[#FC4C01]'
                          : isDark
                          ? 'bg-neutral-700'
                          : 'bg-neutral-300'
                      }`}
                    >
                      <span
                        className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                          streak.reminderEnabled ? 'translate-x-5' : ''
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-500/10">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs text-neutral-400 inline-flex items-center gap-1 font-mono">
                        <Clock className="w-3.5 h-3.5 text-[#FC4C01]" />
                        <span>Reminder Time (IST):</span>
                      </span>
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
                              triggerSuccessAlert(`Reminder scheduled for ${t} IST`);
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums cursor-pointer transition-colors ${
                              isAct
                                ? 'bg-[#FC4C01]/15 border-[#FC4C01] text-[#FC4C01] font-semibold'
                                : isDark
                                ? 'border-white/10 hover:border-white/25 text-neutral-300'
                                : 'border-black/10 hover:border-black/25 text-neutral-700'
                            }`}
                          >
                            {t === '19:00' ? '19:00 (7 PM)' : t}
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
                        className={`px-2.5 py-1 rounded-lg border text-xs font-mono outline-none ${
                          isDark
                            ? 'bg-black/50 border-white/15 text-white'
                            : 'bg-neutral-50 border-black/15 text-black'
                        }`}
                      />
                    </div>

                    <div className="text-[11px] text-neutral-400 font-mono">
                      Scheduled daily at {streak.reminderTime || '19:00'} IST (Asia/Kolkata)
                    </div>
                  </div>
                </div>

                {/* Study & Explanation Language Dropdown */}
                <div
                  className={`p-5 rounded-2xl border space-y-3 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                  data-testid="settings-language-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold">Explanation &amp; Study Language</div>
                      <div className="text-xs text-neutral-400 mt-0.5">
                        Preferred language for Study summaries, explanations, and Snap &amp; Solve.
                      </div>
                    </div>
                    <StudyLanguageDropdown
                      value={studyLanguage}
                      isDark={isDark}
                      compact={false}
                      onChange={(lang) => handleSelectStudyLanguage(lang)}
                    />
                  </div>
                </div>

                {/* Location Awareness & Privacy Settings Card */}
                {(() => {
                  const effectiveLoc = getEffectiveLocationPayload();
                  const isDisabled = !locPref.locationEnabled || locPref.mode === 'disabled';
                  const activeCityLabel = isDisabled
                    ? 'Location Disabled'
                    : effectiveLoc?.city
                    ? [effectiveLoc.city, effectiveLoc.region, effectiveLoc.country]
                        .filter(Boolean)
                        .join(', ')
                    : 'Not resolved yet';

                  const methodBadge =
                    locPref.mode === 'disabled' || !locPref.locationEnabled
                      ? 'Disabled'
                      : effectiveLoc?.detectionMethod === 'gps'
                      ? 'Precise GPS'
                      : effectiveLoc?.detectionMethod === 'manual'
                      ? 'Manual City'
                      : effectiveLoc?.detectionMethod === 'ip'
                      ? 'Approximate IP'
                      : locPref.mode === 'precise'
                      ? 'GPS Ready'
                      : 'IP Mode';

                  const handleSwitchMode = async (mode: LocationPreferenceMode) => {
                    setLocStatusMessage(null);
                    if (mode === 'disabled') {
                      setLocationDisabled(true);
                      setLocPref(getStoredLocationPref());
                      triggerSuccessAlert('Location awareness disabled');
                      return;
                    }

                    if (mode === 'precise') {
                      setIsDetectingLoc(true);
                      const result = await requestPreciseLocation({ allowIpFallback: true });
                      setIsDetectingLoc(false);
                      setLocPref(getStoredLocationPref());
                      if (result.location && !result.usedFallback) {
                        setLocStatusMessage(`GPS updated to ${result.location.city}`);
                        triggerSuccessAlert(`Precise location set to ${result.location.city}`);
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
                        setLocStatusMessage(`Approximate IP city: ${ipLoc.city}`);
                        triggerSuccessAlert(`Approximate location updated (${ipLoc.city})`);
                      } else {
                        setLocStatusMessage('Approximate IP city unavailable. You can pick a city manually below.');
                      }
                      return;
                    }

                    setLocationMode('manual');
                    setLocPref(getStoredLocationPref());
                    if (!locPref.manualLocation?.city) {
                      setLocStatusMessage('Search and select a city below to activate Manual mode.');
                    }
                  };

                  return (
                    <div
                      className={`p-5 rounded-2xl border space-y-4 ${
                        isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                      }`}
                      data-testid="settings-location-card"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-[#FC4C01]/15 border border-[#FC4C01]/40 flex items-center justify-center shrink-0 mt-0.5">
                            <MapPin className="w-4 h-4 text-[#FC4C01]" />
                          </div>
                          <div>
                            <div className="text-sm font-bold flex flex-wrap items-center gap-2">
                              <span>Location Awareness &amp; Privacy</span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${
                                  isDisabled
                                    ? 'bg-neutral-500/15 text-neutral-400 border-neutral-500/30'
                                    : 'bg-[#FC4C01]/15 text-[#FC4C01] border-[#FC4C01]/30'
                                }`}
                              >
                                {methodBadge}
                              </span>
                            </div>
                            <div className="text-xs text-neutral-400 mt-0.5">
                              Used only when you ask location-dependent questions (weather, local time, nearby places). Never injected unnecessarily.
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSwitchMode(isDisabled ? 'approximate' : 'disabled')}
                          className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                            !isDisabled ? 'bg-[#FC4C01]' : isDark ? 'bg-neutral-700' : 'bg-neutral-300'
                          }`}
                          aria-label={isDisabled ? 'Enable location awareness' : 'Disable location awareness'}
                          title={isDisabled ? 'Enable location awareness' : 'Disable location awareness'}
                        >
                          <span
                            className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${
                              !isDisabled ? 'translate-x-5' : ''
                            }`}
                          />
                        </button>
                      </div>

                      {/* Current Active Context Summary */}
                      <div
                        className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                          isDark ? 'bg-black/30 border-white/10' : 'bg-neutral-50 border-black/10'
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-semibold truncate flex items-center gap-1.5">
                            {effectiveLoc?.detectionMethod === 'gps' ? (
                              <Navigation className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            ) : (
                              <Globe className="w-3.5 h-3.5 text-[#FC4C01] shrink-0" />
                            )}
                            <span className="truncate">{activeCityLabel}</span>
                          </div>
                          {!isDisabled && (
                            <div className="text-[11px] text-neutral-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              {effectiveLoc?.timezone && <span>TZ: {effectiveLoc.timezone}</span>}
                              {typeof effectiveLoc?.accuracy === 'number' && (
                                <span>Accuracy: ~{Math.round(effectiveLoc.accuracy)}m</span>
                              )}
                              {effectiveLoc?.updatedAt ? (
                                <span>
                                  Updated:{' '}
                                  {new Date(effectiveLoc.updatedAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              ) : null}
                            </div>
                          )}
                        </div>

                        {!isDisabled && (
                          <button
                            type="button"
                            disabled={isDetectingLoc}
                            onClick={() =>
                              handleSwitchMode(
                                locPref.mode === 'precise' ? 'precise' : 'approximate'
                              )
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition disabled:opacity-50 ${
                              isDark
                                ? 'border-white/15 hover:bg-white/10 text-neutral-200'
                                : 'border-black/15 hover:bg-black/5 text-neutral-800'
                            }`}
                          >
                            <RefreshCw className={`w-3 h-3 ${isDetectingLoc ? 'animate-spin' : ''}`} />
                            <span>{isDetectingLoc ? 'Updating...' : 'Refresh'}</span>
                          </button>
                        )}
                      </div>

                      {/* Mode Selector */}
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                          Detection Mode
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {(
                            [
                              { id: 'precise', label: 'Precise GPS', desc: 'Device permission' },
                              { id: 'approximate', label: 'Approximate IP', desc: 'City-level fallback' },
                              { id: 'manual', label: 'Manual City', desc: 'Travel & override' },
                              { id: 'disabled', label: 'Off', desc: 'Never use location' },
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
                                className={`p-2.5 rounded-xl border text-left transition cursor-pointer disabled:opacity-50 ${
                                  selected
                                    ? 'border-[#FC4C01] bg-[#FC4C01]/10'
                                    : isDark
                                    ? 'border-white/10 hover:border-white/25 bg-white/[0.01]'
                                    : 'border-black/10 hover:border-black/25 bg-white'
                                }`}
                              >
                                <div className="text-xs font-semibold flex items-center justify-between">
                                  <span>{opt.label}</span>
                                  {selected && <Check className="w-3.5 h-3.5 text-[#FC4C01]" />}
                                </div>
                                <div className="text-[10px] text-neutral-400 mt-0.5">{opt.desc}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Permission / Error Feedback */}
                      {(locStatusMessage || locPref.lastError || locPref.permissionState === 'denied' || locPref.permissionState === 'insecure') && (
                        <div
                          className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                            locPref.permissionState === 'denied' || locPref.lastError
                              ? isDark
                                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                                : 'bg-amber-50 border-amber-200 text-amber-900'
                              : isDark
                              ? 'bg-white/5 border-white/10 text-neutral-300'
                              : 'bg-neutral-50 border-black/10 text-neutral-700'
                          }`}
                        >
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                          <div className="flex-1 space-y-1">
                            <div>
                              {locStatusMessage ||
                                locPref.lastError ||
                                (locPref.permissionState === 'denied'
                                  ? 'Browser location permission is blocked. Enable location in site settings or select a city manually below.'
                                  : 'Precise location requires an HTTPS connection.')}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Searchable Manual City & Travel Picker */}
                      <div className="pt-3 border-t border-neutral-500/10 space-y-2">
                        <div className="text-xs font-semibold flex items-center justify-between">
                          <span>Search &amp; Set City (Travel / Override)</span>
                          {locPref.mode === 'manual' && locPref.manualLocation?.city && (
                            <span className="text-[10px] text-[#FC4C01] font-mono">
                              Active: {locPref.manualLocation.city}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-neutral-400">
                          Search any city worldwide when travelling or on VPN. Selecting a city switches immediately and aligns weather and time lookups.
                        </div>

                        <div className="relative">
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                type="text"
                                value={citySearchQuery}
                                onChange={(e) => setCitySearchQuery(e.target.value)}
                                placeholder="Search city (e.g. Tokyo, London, Hyderabad)..."
                                id="kinich-home-city-input"
                                className={`w-full pl-8 pr-8 py-2 rounded-xl border text-xs outline-none transition ${
                                  isDark
                                    ? 'bg-[#141418] border-white/15 text-white focus:border-[#FC4C01]'
                                    : 'bg-white border-black/15 text-neutral-900 focus:border-[#FC4C01]'
                                }`}
                              />
                              {citySearchQuery && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCitySearchQuery('');
                                    setCitySearchResults([]);
                                  }}
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-200 cursor-pointer"
                                  aria-label="Clear city search"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {(isSearchingCities || citySearchResults.length > 0) && (
                            <div
                              className={`mt-1.5 rounded-xl border overflow-hidden divide-y ${
                                isDark
                                  ? 'bg-[#141418] border-white/15 divide-white/5'
                                  : 'bg-white border-black/10 divide-black/5 shadow-md'
                              }`}
                            >
                              {isSearchingCities && citySearchResults.length === 0 ? (
                                <div className="px-3 py-2 text-xs text-neutral-400">
                                  Searching cities...
                                </div>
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
                                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                                      isDark ? 'hover:bg-white/5' : 'hover:bg-neutral-50'
                                    }`}
                                  >
                                    <span className="truncate font-medium">{place.displayName}</span>
                                    {place.timezone && (
                                      <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                                        {place.timezone}
                                      </span>
                                    )}
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Privacy Disclosure & Opt-in Precise GPS Persistence */}
                      <div className="pt-3 border-t border-neutral-500/10 space-y-3">
                        <label className="flex items-start gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(locPref.persistPreciseLocation)}
                            onChange={(e) => {
                              setPersistPreciseLocation(e.target.checked);
                              setLocPref(getStoredLocationPref());
                              triggerSuccessAlert(
                                e.target.checked
                                  ? 'Precise coordinates will persist across sessions'
                                  : 'Precise coordinates restricted to current session only'
                              );
                            }}
                            className="mt-0.5 rounded border-neutral-500 accent-[#FC4C01] cursor-pointer"
                          />
                          <div className="text-xs space-y-0.5">
                            <div className="font-semibold flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                              <span>Save precise GPS coordinates across sessions</span>
                            </div>
                            <div className="text-[11px] text-neutral-400">
                              Off by default for privacy: precise GPS coordinates stay in memory for this session only, and raw IP addresses are never stored. Enable only if you want your signed-in account to remember exact GPS coordinates across devices.
                            </div>
                          </div>
                        </label>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-neutral-400">
                            Remove local and synced location data from your account at any time.
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await clearStoredLocationPref({ deleteRemote: true });
                              setLocPref(getStoredLocationPref());
                              setCitySearchQuery('');
                              setCitySearchResults([]);
                              setLocStatusMessage('All saved location data cleared.');
                              triggerSuccessAlert('Saved location data deleted');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-xs font-medium cursor-pointer transition shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Clear Saved Location Data</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Streaks & Achievement Badges Vault Card */}
                <div
                  className={`p-5 rounded-2xl border space-y-4 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#FC4C01]/15 border border-[#FC4C01]/40 flex items-center justify-center shrink-0">
                        <Award className="w-4 h-4 text-[#FC4C01]" />
                      </div>
                      <div>
                        <div className="text-sm font-bold flex items-center gap-2">
                          <span>Streaks & Achievement Badges</span>
                          <span className="px-2 py-0.5 rounded text-[11px] font-mono tabular-nums bg-[#FC4C01]/15 text-[#FC4C01] border border-[#FC4C01]/30">
                            {badges.filter((b) => b.isUnlocked).length}/{badges.length} Unlocked
                          </span>
                        </div>
                        <div className="text-xs text-neutral-400 mt-0.5">
                          Earn badges by maintaining streaks, exploring models, and running study sessions. Claim bonus messages & shields.
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-1 rounded-lg border border-white/10 text-xs font-mono tabular-nums inline-flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-[#FC4C01]" />
                        <span>
                          {streak.streakFreezes}/{streak.maxStreakFreezes || 3} Shields
                        </span>
                      </span>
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
                        className="px-3 py-1.5 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-semibold cursor-pointer transition-colors"
                      >
                        Open Streak & Badges Center
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                    {badges.map((b) => (
                      <div
                        key={b.id}
                        className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${
                          b.isUnlocked
                            ? b.isFeatured
                              ? 'bg-[#FC4C01]/10 border-[#FC4C01]/50'
                              : isDark
                              ? 'bg-white/[0.03] border-white/15'
                              : 'bg-neutral-50 border-black/15'
                            : isDark
                            ? 'bg-black/30 border-white/[0.06] opacity-70'
                            : 'bg-neutral-50/60 border-black/[0.06] opacity-75'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold truncate">{b.title}</span>
                            <span className="text-[10px] font-mono tabular-nums text-[#FC4C01]">
                              {Math.min(b.currentValue, b.targetValue)}/{b.targetValue}
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-400 mt-0.5 line-clamp-2">
                            {b.subtitle}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-neutral-500/10">
                          <span className="inline-flex items-center gap-2 text-[10.5px] font-mono tabular-nums font-medium text-[#FC4C01]">
                            <span
                              className="inline-flex items-center gap-1"
                              title={`+${b.bonusMessages} Messages`}
                            >
                              <MessageSquare className="w-3 h-3 shrink-0" />
                              <span>+{b.bonusMessages}</span>
                            </span>
                            <span className="opacity-30">|</span>
                            <span
                              className="inline-flex items-center gap-1"
                              title={`+${b.bonusUploads} Uploads`}
                            >
                              <Upload className="w-3 h-3 shrink-0" />
                              <span>+{b.bonusUploads}</span>
                            </span>
                            {b.bonusShields ? (
                              <>
                                <span className="opacity-30">|</span>
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={`+${b.bonusShields} Shield`}
                                >
                                  <Shield className="w-3 h-3 shrink-0" />
                                  <span>+{b.bonusShields}</span>
                                </span>
                              </>
                            ) : null}
                          </span>
                          <div className="flex items-center gap-1">
                            {b.isUnlocked && !b.isFeatured && (
                              <button
                                type="button"
                                onClick={() => {
                                  UserAccountStore.setFeaturedBadge(b.id);
                                  setBadges(UserAccountStore.getEvaluatedBadges(threads));
                                  triggerSuccessAlert(`Equipped "${b.title}" badge`);
                                }}
                                className={`px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer ${
                                  isDark
                                    ? 'border-white/15 hover:bg-white/10 text-white'
                                    : 'border-black/15 hover:bg-black/5 text-black'
                                }`}
                              >
                                Equip
                              </button>
                            )}
                            {b.isFeatured && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FC4C01]/20 text-[#FC4C01] text-[9.5px] font-mono font-semibold">
                                Equipped
                              </span>
                            )}
                            {b.isClaimed ? (
                              <span className="text-[10px] font-mono text-neutral-400 inline-flex items-center gap-0.5">
                                <Check className="w-3 h-3 text-[#FC4C01]" /> Claimed
                              </span>
                            ) : b.isUnlocked ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const res = UserAccountStore.claimBadgeReward(b.id);
                                  setBadges(UserAccountStore.getEvaluatedBadges(threads));
                                  setStreak(UserAccountStore.getDailyStreak(threads));
                                  if (res.rewarded) {
                                    triggerSuccessAlert(
                                      `Claimed ${b.title} (+${b.bonusMessages} msgs, +${b.bonusUploads} uploads)`
                                    );
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[#FC4C01] hover:bg-[#e04300] text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Gift className="w-2.5 h-2.5" /> Claim
                              </button>
                            ) : (
                              <span className="text-[10px] font-mono text-neutral-500">
                                {b.progressPct}%
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Data Export (JSON) — Available to all users */}
                <div
                  className={`p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div>
                    <div className="text-sm font-bold">Export My Data (Data Portability)</div>
                    <div className="text-xs text-neutral-400 mt-0.5">
                      Download a complete JSON archive of your profile, settings, streaks, badges, and chat threads.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportAll}
                    className={`px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0 ${
                      isDark
                        ? 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
                        : 'border-black/15 bg-black/5 hover:bg-black/10 text-black'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export My Data</span>
                  </button>
                </div>

                {isAuthenticatedUser ? (
                  <>
                    <div
                      className={`p-5 rounded-2xl border space-y-4 ${
                        isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm font-bold">Account Session</div>
                          <div className="text-xs text-neutral-400 mt-0.5">
                            Signed in via {profile.signinProvider === 'email' ? 'Email & Password' : 'Google OAuth'} ({profile.email})
                          </div>
                        </div>
                        <button
                          onClick={async () => {
                            await UserAccountStore.signOutUser();
                            setProfile(UserAccountStore.getProfile());
                            triggerSuccessAlert('Signed out successfully');
                          }}
                          className="px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 text-xs font-semibold cursor-pointer transition-all"
                        >
                          Sign Out
                        </button>
                      </div>
                    </div>

                    <DeleteAccountButton
                      isDark={isDark}
                      onDeleted={() => {
                        setProfile(UserAccountStore.getProfile());
                        triggerSuccessAlert('Account deleted successfully');
                      }}
                    />
                  </>
                ) : (
                  <div className="space-y-4">
                    <div
                      className={`p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                        isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-bold">Guest Workspace Session</div>
                        <div className="text-xs text-neutral-400 mt-0.5">
                          You are browsing as a guest. Sign in with Google or Email to sync your history across devices.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await UserAccountStore.signOutUser();
                          window.location.href = '/login';
                        }}
                        className="px-4 py-2 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-semibold cursor-pointer transition-all shrink-0"
                      >
                        Sign In / Create Account
                      </button>
                    </div>

                    <div
                      className={`p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                        isDark ? 'bg-red-950/10 border-red-500/20' : 'bg-red-50 border-red-200'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-bold text-red-500">Clear Guest Data</div>
                        <div className="text-xs text-neutral-400 mt-0.5">
                          Wipe all local guest chat history, study sets, and browser storage keys from this device.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClearAllHistory();
                          try {
                            localStorage.removeItem('kinich_threads_v3');
                            localStorage.removeItem('kinich_knowledge_vault_v1');
                            localStorage.removeItem('kinich_user_profile_v1');
                          } catch {}
                          triggerSuccessAlert('Guest data cleared from this browser');
                        }}
                        className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer transition-all shrink-0"
                      >
                        Clear Guest Data
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab: Free Tools (Monid AI) */}
            {activeTab === 'tools' && <MonidFreeToolsPanel isDark={isDark} />}

            {/* Tab: Chats & Projects */}
            {activeTab === 'chats_projects' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Chat History & Export</h2>
                    <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                      Manage and export your conversations.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleExportAll}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isDark ? 'border-white/10 hover:bg-white/10 text-white' : 'border-black/10 hover:bg-black/5 text-black'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" /> Export All (JSON)
                    </button>
                  </div>
                </div>

                <div
                  className={`rounded-2xl border overflow-hidden ${
                    isDark ? 'border-white/10 bg-white/[0.01]' : 'border-black/10 bg-white shadow-xs'
                  }`}
                >
                  <div
                    className={`p-3.5 border-b flex flex-wrap items-center justify-between gap-2 ${
                      isDark ? 'border-white/10 bg-white/[0.02]' : 'border-black/10 bg-neutral-50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      Conversations ({threads.length})
                    </div>
                    {threads.length > 0 && !confirmClearHistory && (
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(true)}
                        className={`text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                          isDark ? 'text-red-400 hover:text-red-300' : 'text-red-600 hover:text-red-700'
                        }`}
                      >
                        <Trash2 className="w-3 h-3" /> Clear History
                      </button>
                    )}
                    {threads.length > 0 && confirmClearHistory && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onClearAllHistory();
                            setConfirmClearHistory(false);
                            triggerSuccessAlert('Chat history cleared');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                        >
                          Confirm Delete ({threads.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearHistory(false)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                            isDark
                              ? 'border-white/15 text-neutral-200 hover:bg-white/10'
                              : 'border-black/15 text-neutral-700 hover:bg-black/5'
                          }`}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  {confirmClearHistory && threads.length > 0 && (
                    <div
                      className={`px-3.5 py-2.5 border-b text-xs flex items-center justify-between gap-3 ${
                        isDark
                          ? 'border-red-500/30 bg-red-500/10 text-red-200'
                          : 'border-red-500/25 bg-red-50 text-red-800'
                      }`}
                    >
                      <span>This will permanently delete all {threads.length} saved conversations from this device and your cloud account.</span>
                    </div>
                  )}

                  <div className="divide-y divide-neutral-500/10">
                    {threads.map((t) => (
                      <div
                        key={t.id}
                        className={`p-3 sm:px-4 flex items-center justify-between gap-3 text-xs ${
                          isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-neutral-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 overflow-hidden flex-1">
                          <MessageSquare className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                          <div className="truncate font-medium">{t.title}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] text-neutral-500 font-mono hidden sm:inline">
                            {new Date(t.createdAt).toLocaleDateString()}
                          </span>
                          {onSelectThread && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectThread(t.id);
                                onBackToChat();
                              }}
                              className={`px-2 py-1 rounded-lg border text-[10px] font-semibold transition-colors cursor-pointer ${
                                isDark
                                  ? 'border-white/10 hover:bg-white/10 text-white'
                                  : 'border-black/10 hover:bg-black/5 text-black'
                              }`}
                            >
                              Open
                            </button>
                          )}
                          {onDeleteThread && (
                            <button
                              type="button"
                              onClick={() => onDeleteThread(t.id)}
                              title="Delete thread"
                              aria-label="Delete thread"
                              className="p-1.5 rounded-lg border border-red-500/20 bg-red-500/10 hover:bg-red-500/20 text-red-500 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}

                    {threads.length === 0 && (
                      <div className="p-8 text-center text-xs text-neutral-500">
                        No conversations yet.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Tab: App Preferences */}
            {activeTab === 'preferences' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">App Preferences</h2>
                  <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                    Theme appearance and search grounding.
                  </p>
                </div>

                {/* Quick Jump to Model Settings */}
                <div
                  className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold">AI Model &amp; System Prompts</div>
                    <div className="text-xs text-neutral-400 mt-0.5">
                      Configure system prompts, temperature, reasoning effort, and default AI models.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('models')}
                    className="px-3.5 py-2 rounded-xl bg-[#FC4C01] hover:bg-[#e04300] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    <span>Open Model Settings</span>
                  </button>
                </div>

                {/* Theme Switcher */}
                <div
                  className={`p-5 rounded-2xl border space-y-4 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    Theme
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => onThemeChange('dark')}
                      className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-semibold transition-all cursor-pointer ${
                        isDark
                          ? 'border-white bg-white/10 text-white font-bold'
                          : 'border-black/10 text-neutral-600 hover:bg-black/5'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Moon className="w-4 h-4 text-amber-400" />
                        <span>Dark Mode</span>
                      </div>
                      {isDark && <Check className="w-4 h-4" />}
                    </button>

                    <button
                      onClick={() => onThemeChange('light')}
                      className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-semibold transition-all cursor-pointer ${
                        !isDark
                          ? 'border-black bg-black/10 text-black font-bold'
                          : 'border-white/10 text-neutral-400 hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Sun className="w-4 h-4 text-amber-500" />
                        <span>Light Mode</span>
                      </div>
                      {!isDark && <Check className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Language Selector in App Preferences */}
                <div
                  className={`p-5 rounded-2xl border space-y-3 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                        Language
                      </div>
                      <p className="text-[11px] text-neutral-400 mt-0.5">
                        Default language for explanations, Study summaries, and Snap &amp; Solve.
                      </p>
                    </div>
                    <StudyLanguageDropdown
                      value={studyLanguage}
                      isDark={isDark}
                      compact={false}
                      onChange={(lang) => handleSelectStudyLanguage(lang)}
                    />
                  </div>
                </div>

                {/* Radiant Background & Model Signature Gradients */}
                <div
                  className={`p-5 rounded-2xl border space-y-4 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                        Ambient Background Glow
                      </div>
                      <p className="text-[11px] text-neutral-400 mt-0.5">
                        Top-centre warm amber (#FC4C01) background glow fading cleanly to near-black.
                      </p>
                    </div>
                    <div
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono ${
                        isDark ? 'border-white/10 bg-white/5' : 'border-black/10 bg-black/[0.03]'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-[#FC4C01]" />
                      <span className="font-semibold">{selectedModel.name}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Option 1: Warm Amber Glow (Default) */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBgGradientMode?.('dynamic-model');
                        setStoredBackgroundGradientMode('dynamic-model');
                        triggerSuccessAlert('Warm amber top-centre glow enabled');
                      }}
                      className={`p-3.5 rounded-xl border text-left flex items-start justify-between gap-2 transition-all cursor-pointer ${
                        bgGradientMode === 'dynamic-model' || bgGradientMode === 'exact-sunset'
                          ? 'border-[#FC4C01] ring-1 ring-[#FC4C01]/50 bg-[#FC4C01]/10'
                          : isDark
                          ? 'border-white/10 hover:border-white/20 bg-white/[0.02]'
                          : 'border-black/10 hover:border-black/20 bg-neutral-50'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="w-3.5 h-3.5 rounded-full bg-[#FC4C01] shrink-0" />
                          <span className="text-xs font-bold">Warm Amber Glow</span>
                        </div>
                        <p className="text-[11px] text-neutral-400">
                          Top-centre #FC4C01 ambient glow fading to near-black.
                        </p>
                      </div>
                      {(bgGradientMode === 'dynamic-model' || bgGradientMode === 'exact-sunset') && (
                        <Check className="w-4 h-4 text-[#FC4C01] shrink-0 mt-0.5" />
                      )}
                    </button>

                    {/* Option 2: Subtle Glow */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBgGradientMode?.('subtle');
                        setStoredBackgroundGradientMode('subtle');
                        triggerSuccessAlert('Subtle background glow enabled');
                      }}
                      className={`p-3.5 rounded-xl border text-left flex items-start justify-between gap-2 transition-all cursor-pointer ${
                        bgGradientMode === 'subtle'
                          ? 'border-[#FC4C01] ring-1 ring-[#FC4C01]/50 bg-[#FC4C01]/10'
                          : isDark
                          ? 'border-white/10 hover:border-white/20 bg-white/[0.02]'
                          : 'border-black/10 hover:border-black/20 bg-neutral-50'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="w-3.5 h-3.5 rounded-full bg-[#FC4C01]/45 border border-[#FC4C01] shrink-0" />
                          <span className="text-xs font-bold">Subtle Glow</span>
                        </div>
                        <p className="text-[11px] text-neutral-400">
                          Softer top-centre ambient lighting for minimal distraction.
                        </p>
                      </div>
                      {bgGradientMode === 'subtle' && (
                        <Check className="w-4 h-4 text-[#FC4C01] shrink-0 mt-0.5" />
                      )}
                    </button>

                    {/* Option 3: Solid Base (Off) */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectBgGradientMode?.('off');
                        setStoredBackgroundGradientMode('off');
                        triggerSuccessAlert('Background glow disabled (solid base)');
                      }}
                      className={`p-3.5 rounded-xl border text-left flex items-start justify-between gap-2 transition-all cursor-pointer ${
                        bgGradientMode === 'off'
                          ? 'border-[#FC4C01] ring-1 ring-[#FC4C01]/50 bg-[#FC4C01]/10'
                          : isDark
                          ? 'border-white/10 hover:border-white/20 bg-white/[0.02]'
                          : 'border-black/10 hover:border-black/20 bg-neutral-50'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-3.5 h-3.5 rounded-full border ${
                              isDark ? 'bg-black border-white/30' : 'bg-white border-black/30'
                            } shrink-0`}
                          />
                          <span className="text-xs font-bold">Solid Base (Off)</span>
                        </div>
                        <p className="text-[11px] text-neutral-400">
                          Pure monochrome backdrop with zero ambient glow.
                        </p>
                      </div>
                      {bgGradientMode === 'off' && (
                        <Check className="w-4 h-4 text-[#FC4C01] shrink-0 mt-0.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Search & Mode Toggles - CONSISTENT STYLING */}
                <div
                  className={`p-5 rounded-2xl border space-y-4 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    Search Grounding
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-neutral-500/10">
                    <div>
                      <div className="text-xs font-semibold">Web Search Grounding</div>
                      <div className="text-[11px] text-neutral-400">
                        Enable real-time web search with Treg engine.
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={webSearchDefault}
                      aria-label="Web Search Grounding"
                      onClick={() => onToggleWebSearchDefault(!webSearchDefault)}
                      className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                        webSearchDefault
                          ? isDark ? 'bg-white' : 'bg-black'
                          : isDark ? 'bg-neutral-700' : 'bg-neutral-300'
                      }`}
                    >
                      <span
                        className={`absolute top-1 left-1 w-4 h-4 rounded-full transition-transform ${
                          webSearchDefault
                            ? isDark ? 'translate-x-5 bg-black' : 'translate-x-5 bg-white'
                            : 'bg-white'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="text-xs font-semibold flex items-center gap-2">
                        <span>Media SafeSearch & Upload Guard</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          Active
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-400 mt-0.5">
                        Explicit image/video pulls and prohibited uploads are automatically filtered across all models.
                      </div>
                    </div>
                    <div className="text-[10px] font-mono text-neutral-400 px-2.5 py-1 rounded-md bg-neutral-800/60 border border-neutral-700/60">
                      Protected
                    </div>
                  </div>
                </div>

                {/* Legal, Trust & Compliance */}
                <div
                  className={`p-5 rounded-2xl border space-y-3 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-white border-black/10 shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      Legal, Trust & Compliance
                    </div>
                    <span className="text-[10px] text-neutral-500 font-mono">DPDP Act 2023 · IT Act 2000</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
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
                          window.dispatchEvent(new CustomEvent('kinich-navigate-route', { detail: { path: item.path } }));
                        }}
                        className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between group cursor-pointer ${
                          isDark
                            ? 'border-white/10 bg-white/[0.02] hover:bg-white/[0.06] hover:border-white/20'
                            : 'border-black/10 bg-neutral-50/70 hover:bg-neutral-100/90 hover:border-black/20'
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-semibold group-hover:text-[#FC4C01] transition-colors">
                            {item.title}
                          </div>
                          <div className="text-[10px] text-neutral-400 truncate">
                            {item.desc}
                          </div>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-neutral-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
                      </button>
                    ))}
                  </div>

                  <div className="pt-2 text-[11px] text-neutral-400 flex items-center justify-between">
                    <span>Contact: <strong className={isDark ? 'text-neutral-300' : 'text-neutral-700'}>kinich.app@kinich.app</strong></span>
                    <button
                      type="button"
                      onClick={() => {
                        window.dispatchEvent(new CustomEvent('kinich-navigate-route', { detail: { path: '/legal' } }));
                      }}
                      className="text-[#FC4C01] hover:underline font-medium cursor-pointer"
                    >
                      Open Legal Hub →
                    </button>
                  </div>
                </div>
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
