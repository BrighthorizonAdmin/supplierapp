// Buvvas CRM — Team → Targets (moved here from Masters on request). Monthly targets per salesperson.
// Same screen as before; changing a target still needs the Masters "write" permission.
import { Head, useToast } from '../ui/kit';
import { TargetsMaster } from '../ui/AutoMasters';
import { useCrm } from '../store/CrmStore';
import { useCrmPage } from '../layout/CrmLayout';
import { useCrmAccess } from '../crmAccess';

const CrmTargetsPage = () => {
  useCrmPage('Targets', '');
  const { users, masters } = useCrm();
  const toast = useToast();
  const acc = useCrmAccess();
  return (
    <div>
      <Head icon="target" t="Targets" sub="Monthly targets for each salesperson, and how much of each target is done." />
      <TargetsMaster users={users} teams={masters.salespersonTeams || {}} canWrite={acc.can('masters', 'write')} toast={toast} />
    </div>
  );
};

export default CrmTargetsPage;
