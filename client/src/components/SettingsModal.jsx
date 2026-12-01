import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { CloseIcon, DownloadIcon, SettingsIcon } from './Icons.jsx';

export default function SettingsModal({
  onClose,
  onNotify,
  installPrompt,
  onInstall,
  isStandalone,
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [database, setDatabase] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .health()
      .then((data) => {
        if (!cancelled) setDatabase(data.database);
      })
      .catch(() => {
        /* the connection indicator is optional */
      });

    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (newPassword.length < 6) {
      setError('The new password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('Password updated');
    } catch (changeError) {
      setError(changeError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <header className="modal-head">
          <div>
            <span className="eyebrow">Flowboard</span>
            <h2 id="settings-title">Settings</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Close"
            aria-label="Close settings"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="modal-body">
          <section className="settings-section">
            <div className="settings-heading">
              <span className="settings-icon">
                <SettingsIcon width={17} height={17} />
              </span>
              <div>
                <h3>Admin password</h3>
                <p>Change the password you use to sign in.</p>
              </div>
            </div>

            <form className="settings-form" onSubmit={handleSubmit}>
              <label className="field">
                <span>Current password</span>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
              <label className="field">
                <span>New password</span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={6}
                  required
                />
              </label>
              <label className="field">
                <span>Confirm new password</span>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={6}
                  required
                />
              </label>

              {error && (
                <div className="alert error" role="alert">
                  {error}
                </div>
              )}

              <button className="btn primary" type="submit" disabled={saving}>
                {saving ? 'Updating…' : 'Update password'}
              </button>
            </form>

            <p className="settings-note">
              The password used the very first time the app starts is set with
              <code> ADMIN_PASSWORD </code>
              in <code>server/.env</code>. Changing it here updates the account
              in SQL Server.
            </p>
          </section>

          <section className="settings-section">
            <div className="settings-heading">
              <span className="settings-icon">
                <DownloadIcon width={17} height={17} />
              </span>
              <div>
                <h3>Install on your phone</h3>
                <p>Use Flowboard like a native app, with its own icon.</p>
              </div>
            </div>

            {isStandalone ? (
              <p className="settings-note success-note">
                Flowboard is already running as an installed app.
              </p>
            ) : installPrompt ? (
              <button type="button" className="btn primary" onClick={onInstall}>
                <DownloadIcon width={17} height={17} /> Install Flowboard
              </button>
            ) : (
              <p className="settings-note">
                Open <strong>https://flowboard.stackfolio.cloud</strong> on your
                phone, then use your browser menu: <strong>Install app</strong>{' '}
                on Android/Chrome, or <strong>Share → Add to Home Screen</strong>{' '}
                on iPhone/Safari. Installation needs HTTPS.
              </p>
            )}
          </section>

          <section className="settings-section">
            <div className="settings-heading">
              <span className="settings-icon">
                <SettingsIcon width={17} height={17} />
              </span>
              <div>
                <h3>Database</h3>
                <p>Tasks and accounts are stored in your local SQL Server.</p>
              </div>
            </div>

            <dl className="settings-facts">
              <div>
                <dt>Provider</dt>
                <dd>Microsoft SQL Server</dd>
              </div>
              <div>
                <dt>Database</dt>
                <dd>{database?.name || 'Flowboard'}</dd>
              </div>
              <div>
                <dt>Server</dt>
                <dd>{database?.server || 'localhost:1433'}</dd>
              </div>
            </dl>

            <p className="settings-note">
              The schema and the seed admin account are created automatically
              when the server starts. Uploaded images and recordings are stored
              as files in <code>server/uploads</code>.
            </p>
          </section>
        </div>

        <footer className="modal-foot">
          <button type="button" className="btn ghost" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
