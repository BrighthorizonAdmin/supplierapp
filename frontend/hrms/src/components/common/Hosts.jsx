import { useEffect } from 'react';
import Icon from './Icon.jsx';
import { useUI, closeModal } from '../../utils/ui.js';

export function ModalHost() {
  const ui = useUI();
  useEffect(() => { const k = e => { if (e.key === 'Escape') closeModal(); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, []);
  return <div id="modal">{ui.modal}</div>;
}
export function ToastHost() {
  const ui = useUI();
  return (
    <div id="toast" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] pointer-events-none">
      {ui.toast ? <div key={ui.toast.id} className="fade-in flex items-center gap-2.5 rounded-[12px] bg-[#1c1c1f] text-white px-4 py-3 text-[12.5px] font-medium shadow-2xl ring-1 ring-white/10"><Icon name="circle-check" className="w-4 h-4 text-emerald-400" />{ui.toast.msg}</div> : null}
    </div>
  );
}
