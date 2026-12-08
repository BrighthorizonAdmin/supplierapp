import { useLocation } from 'react-router-dom';
import PageHead from '../components/common/PageHead.jsx';
import Card from '../components/common/Card.jsx';
import { TITLES } from '../data/constants.js';

// Shown for Sales CRM / Finance addresses (not part of this app) and for unknown addresses.
export default function NotFoundPage() {
  const id = useLocation().pathname.split('/')[1];
  if (/^(crm|fin)-/.test(id)) return (
    <>
      <PageHead title={id.startsWith('crm') ? 'Sales CRM' : 'Finance & Accounts'} sub="This workspace is not part of the People & HR React app." />
      <Card><p className="text-[12.5px] text-muted pt-4">Only People &amp; HR was moved to React. Sales CRM and Finance still work in the original index.html.</p></Card>
    </>
  );
  return (
    <>
      <PageHead title={TITLES[id] || 'Page not found'} sub="There is no People & HR page at this address." />
      <Card><p className="text-[12.5px] text-muted pt-4">Use the sidebar to open a page.</p></Card>
    </>
  );
}
