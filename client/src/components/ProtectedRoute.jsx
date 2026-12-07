import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ children }) {
  const { isAuthenticated, loading, expiresAt } = useAuth();

  if (loading) {
    return (
      <div className="page-center">
        <div className="card auth-card">
          <p className="muted">Verifying session...</p>
        </div>
      </div>
    );
  }

  if (expiresAt && Date.now() >= expiresAt) {
    return <Navigate to="/login?expired=1" replace />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
}
