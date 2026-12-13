'use client';

import React, { useEffect } from 'react';
import { OfflineIndicator } from './OfflineIndicator';

export function PWARuntime() {
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !window.isSecureContext
    ) {
      return;
    }

    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => registration.update().catch(() => {}))
      .catch(() => {
        // Ignore registration errors in unsupported embedded contexts
      });
  }, []);

  return <OfflineIndicator />;
}
