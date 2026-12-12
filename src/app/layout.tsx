import type { Metadata, Viewport } from 'next';
import React from 'react';
import { PWARuntime } from '../components/PWARuntime';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#0f172a',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'سامانه برآورد و مدیریت هزینه‌های ساخت',
  description:
    'سامانه مدیریت هزینه‌های ساخت، ثبت دستی و اکسل، دسته‌بندی منعطف و نسخه‌گذاری قیمت روز پروژه‌های ساختمانی',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'مدیریت ساخت',
  },
  other: {
    'mobile-web-app-capable': 'yes',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  openGraph: {
    title: 'سامانه برآورد و مدیریت هزینه‌های ساخت',
    description:
      'سامانه مدیریت هزینه‌های ساخت، ثبت دستی و اکسل، دسته‌بندی منعطف و نسخه‌گذاری قیمت روز پروژه‌های ساختمانی',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-slate-50 text-slate-900 antialiased selection:bg-sky-100 selection:text-sky-950">
        {children}
        <PWARuntime />
      </body>
    </html>
  );
}
