import { useAuth } from './AuthContext.jsx';
import Login from './components/Login.jsx';
import Board from './components/Board.jsx';
import { LogoMark } from './components/Icons.jsx';

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="splash">
        <LogoMark size={48} />
        <span className="splash-spinner" />
        <p>Loading your board…</p>
      </div>
    );
  }

  return user ? <Board /> : <Login />;
}
