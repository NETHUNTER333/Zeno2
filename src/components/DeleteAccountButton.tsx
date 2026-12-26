import React, { useState } from 'react';
import { UserAccountStore } from '../lib/userAccountStore';
import { auth, getAuthHeaders } from '../lib/firebase';

interface DeleteAccountButtonProps {
  isDark?: boolean;
  onDeleted?: () => void;
}

export const DeleteAccountButton: React.FC<DeleteAccountButtonProps> = ({ isDark = true, onDeleted }) => {
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const border = isDark ? 'border-neutral-800' : 'border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const btn = isDark
    ? 'border border-neutral-700 text-neutral-100 hover:bg-neutral-900'
    : 'border border-neutral-300 text-neutral-900 hover:bg-neutral-100';
  const solidBtn = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-neutral-300'
    : 'bg-neutral-900 text-white hover:bg-neutral-700';

  const handleDelete = async () => {
    if (confirmText.trim() !== 'DELETE') {
      setError('Type DELETE in uppercase to confirm.');
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const currentUid = auth.currentUser?.uid;
      try {
        const headers = await getAuthHeaders();
        await fetch('/api/account/delete', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({
            confirmation: 'DELETE',
            uid: currentUid,
          }),
        });
      } catch {}

      await UserAccountStore.deleteAccount();
      setShowConfirm(false);
      setConfirmText('');
      if (onDeleted) onDeleted();
    } catch (err: any) {
      console.error('Delete account failed:', err);
      setError(err?.message || 'Failed to delete account. Re-authenticate and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className={`pt-5 border-t ${border} space-y-2`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium">Delete Account</div>
            <div className={`text-xs mt-0.5 ${muted}`}>
              Permanently deletes your account, chats, study sets, and personal data.
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmText('');
              setError(null);
              setShowConfirm(true);
            }}
            className={`px-3.5 py-2 text-xs cursor-pointer transition-colors shrink-0 ${btn}`}
          >
            Delete Account
          </button>
        </div>
        {error && <div className={`text-xs ${muted}`}>{error}</div>}
      </div>

      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div
            className={`w-full max-w-md p-6 border space-y-4 ${
              isDark ? 'bg-[#09090b] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
            }`}
          >
            <h3 className="text-sm font-medium">Confirm Account Deletion</h3>
            <p className={`text-xs leading-relaxed ${muted}`}>
              This action is irreversible. Your profile, chat history, study sets, and referral records will be deleted immediately and purged within 30 days.
            </p>
            <div className="space-y-1.5">
              <label className="block text-xs">Type DELETE to confirm</label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                className={`w-full px-3 py-2 border text-xs outline-none ${
                  isDark
                    ? 'bg-transparent border-neutral-700 text-neutral-100 focus:border-neutral-400'
                    : 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-700'
                }`}
              />
            </div>
            {error && <div className={`text-xs ${muted}`}>{error}</div>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                disabled={loading}
                className={`px-3.5 py-2 text-xs cursor-pointer ${btn}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={loading || confirmText.trim() !== 'DELETE'}
                className={`px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${solidBtn}`}
              >
                {loading ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
