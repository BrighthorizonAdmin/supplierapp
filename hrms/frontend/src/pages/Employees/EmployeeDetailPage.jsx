import { Link, Navigate, useParams } from 'react-router-dom';
import Card from '../../components/common/Card.jsx';
import Icon from '../../components/common/Icon.jsx';
import { useEmployeeProfile } from '../../components/modals/EmployeeProfileModal.jsx';
import { inScope } from '../../utils/hr.js';
import { useStore } from '../../store/store.js';

// Employees > an employee: the whole profile as a page instead of a popup (Admin, HR, managers for their team)
export default function EmployeeDetailPage() {
  const { id } = useParams();
  const { db, loading } = useStore();
  const p = useEmployeeProfile(id);
  // after a page refresh the directory is still loading: wait for it instead of sending the user back to the list
  if (!p && (loading || !db.emp.length)) return <div className="py-16 text-center text-[12.5px] text-muted" role="status">Loading…</div>;
  if (!p || !inScope(p.e.name)) return <Navigate to="/hr-employees" replace />;
  return (
    <>
      <Link to="/hr-employees" className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink mb-3"><Icon name="arrow-left" className="w-4 h-4" />All employees</Link>
      <Card className="pt-4">
        <div className="p-1">{p.body}</div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-4 mt-5 border-t border-line">{p.footer}</div>
      </Card>
    </>
  );
}
