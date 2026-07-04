import { Link } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { FundSearchBox } from '../components/FundSearchBox';
import { useTitle } from '../hooks/useTitle';

export default function NotFound() {
  const navigate = useNavigate();
  useTitle('Page not found');
  return (
    <div className="page" style={{ maxWidth: 560, textAlign: 'center', paddingTop: 80 }}>
      <div
        className="mono"
        style={{ fontSize: 13, color: 'var(--marigold-ink)', letterSpacing: '0.12em', marginBottom: 10 }}
      >
        404
      </div>
      <h1 style={{ fontSize: 28, marginBottom: 10 }}>This page doesn’t exist</h1>
      <p className="muted" style={{ marginBottom: 22 }}>
        The link may be old, or the fund code mistyped. Search below, or head back to your desk.
      </p>
      <FundSearchBox onSelect={(code) => navigate(`/fund/${code}`)} placeholder="Search any fund…" />
      <div style={{ marginTop: 18 }}>
        <Link to="/" className="btn btn-primary">
          Back to my desk
        </Link>
      </div>
    </div>
  );
}
