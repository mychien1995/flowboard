import { useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { CheckIcon, LogoMark } from './Icons.jsx';

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
    } catch (loginError) {
      setError(loginError.message);
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-brand">
          <LogoMark size={34} />
          <span>Flowboard</span>
        </div>

        <h1>
          Keep every task
          <br />
          moving forward.
        </h1>
        <p className="login-lead">
          A focused kanban board for planning, tracking and finishing work —
          with rich notes and screenshots attached to every card.
        </p>

        <ul className="login-features">
          <li>
            <CheckIcon /> Drag &amp; drop kanban columns
          </li>
          <li>
            <CheckIcon /> Rich text task descriptions
          </li>
          <li>
            <CheckIcon /> Images and voice notes stored on disk
          </li>
        </ul>

        <div className="hero-orbs" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </section>

      <section className="login-panel">
        <form className="login-card" onSubmit={handleSubmit}>
          <div className="login-card-head">
            <LogoMark size={44} />
            <h2>Welcome back</h2>
            <p>Sign in to open your board.</p>
          </div>

          <label className="field">
            <span>Username</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              placeholder="Your username"
              autoFocus
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="••••••"
            />
          </label>

          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}

          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="login-foot">Local-first · your data stays on this machine</p>
      </section>
    </div>
  );
}
