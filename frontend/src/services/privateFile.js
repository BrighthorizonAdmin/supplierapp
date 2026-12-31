import toast from 'react-hot-toast';
import api from './api';

// Dealer KYC files need a login, which a plain link cannot send. Fetch the file with
// the signed-in user's token and show it in a new tab.
export const openPrivateFile = async (url) => {
  // Opened before the request: browsers block tabs opened after a wait.
  const tab = window.open('', '_blank');
  try {
    const { data } = await api.get(url, {
      baseURL: (api.defaults.baseURL || '').replace(/\/api\/?$/, ''),
      responseType: 'blob',
    });
    const blobUrl = URL.createObjectURL(data);
    if (tab) tab.location.href = blobUrl;
    else window.location.href = blobUrl;
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } catch {
    tab?.close();
    toast.error('Could not open this document.');
  }
};
