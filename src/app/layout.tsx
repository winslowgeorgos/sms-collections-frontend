// app/layout.tsx
import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { RouteProvider } from "@/providers/route-provider";
import { ThemeProvider } from "@/providers/theme-provider";
import './globals.css';
import { AuthProvider } from '@/context/auth-context';
import { ClientLayoutWrapper } from './client-layout-wrapper';
import { PermissionProvider } from '@/context/permission-context'; // Add this import
import { RouteGuard } from '@/components/auth/route-guard';
import { TelephonyProvider } from '@/components/telephony/TelephonyProvider';

const inter = Inter({
    subsets: ["latin"],
    display: "swap",
    variable: "--font-inter",
});

export const metadata: Metadata = {
  title: 'SMS Collections Console',
  description: 'Collections SMS Reminder Management System',
};

export const viewport: Viewport = {
    colorScheme: "light",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={inter.className} suppressHydrationWarning>
        <RouteProvider>
          <ThemeProvider>
            <AuthProvider>
              
              <PermissionProvider>
                <RouteGuard>
                <TelephonyProvider>
                <ClientLayoutWrapper>
                  {children}
                </ClientLayoutWrapper>
                </TelephonyProvider>
                 </RouteGuard>
              </PermissionProvider>
             
            </AuthProvider>
          </ThemeProvider>
        </RouteProvider>
      </body>
    </html>
  );
}