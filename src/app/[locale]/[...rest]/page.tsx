import { notFound } from 'next/navigation';

// Catch-all so unknown paths under a valid locale render the localized
// [locale]/not-found.tsx (inside the locale layout) instead of the bare default 404.
export default function CatchAllNotFound() {
  notFound();
}
