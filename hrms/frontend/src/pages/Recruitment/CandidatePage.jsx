import { Link, Navigate, useParams } from 'react-router-dom';
import Card from '../../components/common/Card.jsx';
import Icon from '../../components/common/Icon.jsx';
import { useCandidate } from '../../components/modals/RecruitModals.jsx';
import { useStore } from '../../store/store.js';

// Recruitment > a candidate: details, interviews, offer and next step as a full page
export default function CandidatePage() {
  const { id } = useParams();
  const { db } = useStore();
  const p = useCandidate(id);
  // after a page refresh the candidates are still loading
  if (!p && !db.recLoaded) return <div className="py-16 text-center text-[12.5px] text-muted" role="status">Loading…</div>;
  if (!p) return <Navigate to="/hr-recruit" replace />;
  return (
    <>
      <Link to="/hr-recruit" className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink mb-3"><Icon name="arrow-left" className="w-4 h-4" />Recruitment</Link>
      <Card className="pt-4">
        <div className="p-1">{p.body}</div>
        {p.footer ? <div className="flex flex-wrap items-center justify-end gap-2 pt-4 mt-5 border-t border-line">{p.footer}</div> : null}
      </Card>
    </>
  );
}
