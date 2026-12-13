import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export default function PwaUpdateNotice() {
  const [available, setAvailable] = useState(false);
  const registration = useRef(null);
  const checkForUpdate = () => {
    if (document.visibilityState === 'visible') registration.current?.update().catch(() => {});
  };

  useRegisterSW({
    immediate: true,
    onNeedReload() { setAvailable(true); },
    onRegisteredSW(_url, worker) {
      registration.current = worker;
      checkForUpdate();
    },
  });

  useEffect(() => {
    window.addEventListener('focus', checkForUpdate);
    document.addEventListener('visibilitychange', checkForUpdate);
    return () => {
      window.removeEventListener('focus', checkForUpdate);
      document.removeEventListener('visibilitychange', checkForUpdate);
    };
  }, []);

  if (!available) return null;
  return <div className="app-update-notice" role="status">
    <span>New version available</span>
    <button className="linkbtn" onClick={() => window.location.reload()}>Update App</button>
  </div>;
}
