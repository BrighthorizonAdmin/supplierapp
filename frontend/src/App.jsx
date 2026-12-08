import { RouterProvider } from 'react-router-dom';
import { router } from './router.jsx';
import { ModalHost, ToastHost } from './components/common/Hosts.jsx';

// Same four containers as the original <body>: page, call widget, popup, toast.
export default function App() {
  return (
    <>
      <div id="root" className="h-full"><RouterProvider router={router} future={{ v7_startTransition: true }} /></div>
      <div id="callWidget" />
      <ModalHost />
      <ToastHost />
    </>
  );
}
