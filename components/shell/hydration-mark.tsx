'use client';
import { useEffect } from 'react';

/**
 * Marks <html data-hydrated> once React has hydrated the page. End-to-end tests wait for it before
 * typing or clicking (on a fast production server a click can otherwise land before the handlers
 * are attached). Harmless for people.
 */
export function HydrationMark() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = '1';
  }, []);
  return null;
}
