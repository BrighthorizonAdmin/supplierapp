import { useSelector } from 'react-redux';

const ROLE_LABELS = {
  'super-admin': 'Super Admin',
  admin: 'Admin',
  finance: 'Finance',
  'inventory-manager': 'Inventory Manager',
  'onboarding-manager': 'Onboarding Manager',
  support: 'Support',
  'read-only': 'Read Only',
};

const Footer = () => {
  const { user } = useSelector((s) => s.auth);
  const roleLabel = ROLE_LABELS[user?.role] || user?.role || 'Admin';

  return (
    <footer className="bv-foot">
      <span>
        Role - based access &nbsp;•&nbsp; {roleLabel}'s View
      </span>
    </footer>
  );
};

export default Footer;
