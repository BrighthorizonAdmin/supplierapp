// Buvvas CRM — CRM menu pages that are still being built (Dashboard, Opportunities, Pipeline, ...).
import { useParams } from 'react-router-dom';
import { Head, Card, Note } from '../ui/kit';
import { useCrmPage, NAVIC, NAVT } from '../layout/CrmLayout';

const CrmNextPage = () => {
  const { page } = useParams();
  const t = NAVT[page] || 'CRM';
  useCrmPage(t, '');
  return (
    <div>
      <Head icon={NAVIC[page]} t={t} sub="This CRM screen is being built next, exactly as in the CRM mockup." />
      <Card><Note tone="info" ic="clock">{t} is coming in the next part of the CRM. Leads and Masters are live now.</Note></Card>
    </div>
  );
};

export default CrmNextPage;
