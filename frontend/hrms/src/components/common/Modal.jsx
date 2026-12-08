import { useEffect } from 'react';
import Icon from './Icon.jsx';
import { closeModal, toast } from '../../utils/ui.js';

// Popup frame, same markup as drawModal() in the original.
// onSubmit(data, form) gets the form values; return false to keep the popup open, a string to show it as a toast.
export default function Modal({ title, sub, wide, submit, danger, onSubmit, footer, extraFooter, children }) {
  useEffect(() => { const first = document.querySelector('#modalForm input:not([type=hidden]), #modalForm select, #modalForm textarea'); if (first) first.focus(); }, []);
  const handle = e => {
    e.preventDefault();
    if (!onSubmit) { closeModal(); return; }
    const d = Object.fromEntries(new FormData(e.target).entries());
    const res = onSubmit(d, e.target);
    if (res === false) return;
    closeModal(); if (res) toast(res);
  };
  const foot = footer !== undefined ? footer : submit ? <>{extraFooter}<button type="button" className="btn btn-s" data-close="" onClick={closeModal}>Cancel</button><button type="submit" className={`btn btn-p ${danger ? '!bg-[rgb(var(--bad))] !text-white' : ''}`}>{submit}</button></> : null;
  return (
    <div className="fixed inset-0 z-[70] flex items-start sm:items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div className="fixed inset-0 bg-black/45" data-close="" onClick={closeModal} />
      <form id="modalForm" className={`relative w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} panel !rounded-[14px] !shadow-2xl fade-in my-8`} onSubmit={handle} noValidate={false}>
        <header className="flex items-start gap-3 px-5 pt-4 pb-3 border-b border-line"><div className="flex-1"><h2 id="modalTitle" className="font-display text-[15px] font-semibold">{title}</h2>{sub ? <p className="text-[12px] text-muted mt-0.5">{sub}</p> : null}</div><button type="button" className="icon-btn !shadow-none" data-close="" aria-label="Close" onClick={closeModal}><Icon name="x" /></button></header>
        <div className="px-5 py-4 max-h-[65vh] overflow-y-auto scroll-thin">{children}</div>
        {foot ? <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-line">{foot}</footer> : null}
      </form>
    </div>
  );
}
// standard two-column field grid used by form popups
export function FieldGrid({ children }) { return <div className="grid sm:grid-cols-2 gap-3">{children}</div>; }
