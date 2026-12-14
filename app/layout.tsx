import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Sage | Learn by reasoning', description: 'A place to think your way to understanding.' };
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
