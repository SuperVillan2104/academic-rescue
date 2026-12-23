import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Cpu,
  FileText,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { backend } from '../lib/backend';

export type NavSectionKey =
  | 'overview'
  | 'assignments'
  | 'rescue_queue'
  | 'drafts'
  | 'research'
  | 'ai_models'
  | 'settings';

interface AppShellProps {
  activeSection?: NavSectionKey;
  onSelectSection?: (section: NavSectionKey) => void;
  userEmail?: string;
  headerActions?: ReactNode;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  key: NavSectionKey;
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: 'overview', label: 'Overview', to: '/dashboard?view=overview', icon: LayoutDashboard },
  { key: 'assignments', label: 'Assignments', to: '/dashboard?view=assignments', icon: Inbox },
  { key: 'rescue_queue', label: 'Rescue Queue', to: '/dashboard?view=rescue_queue', icon: Sparkles },
  { key: 'drafts', label: 'Drafts', to: '/dashboard?view=drafts', icon: FileText },
  { key: 'research', label: 'Research', to: '/dashboard?view=research', icon: BookOpen },
  { key: 'ai_models', label: 'AI Models', to: '/settings#ai-providers', icon: Cpu },
  { key: 'settings', label: 'Settings', to: '/settings', icon: Settings },
];

export function AppShell({
  activeSection = 'overview',
  onSelectSection,
  userEmail,
  headerActions,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  async function handleSignOut() {
    await backend.auth.signOut();
  }

  function renderNavList(onNavigate?: () => void) {
    return (
      <nav aria-label="Workspace navigation" className="space-y-1 px-3 py-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeSection === item.key ||
            (item.key === 'settings' && location.pathname === '/settings' && !location.hash) ||
            (item.key === 'ai_models' && location.pathname === '/settings' && location.hash === '#ai-providers');

          const isDashboardView =
            location.pathname === '/dashboard' &&
            onSelectSection &&
            item.key !== 'settings' &&
            item.key !== 'ai_models';

          const baseClass = `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
            isActive
              ? 'bg-[#D4FF33]/10 text-[#D4FF33]'
              : 'text-zinc-400 hover:bg-white/[0.04] hover:text-[#FAFAFA]'
          }`;

          if (isDashboardView) {
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onSelectSection(item.key);
                  onNavigate?.();
                }}
                className={baseClass}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {item.label}
              </button>
            );
          }

          return (
            <Link
              key={item.key}
              to={item.to}
              onClick={() => onNavigate?.()}
              className={baseClass}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#09090B] text-[#FAFAFA]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-white/[0.08] bg-[#111114] lg:flex">
        <div>
          <div className="flex h-14 items-center gap-2.5 border-b border-white/[0.08] px-5">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D4FF33] text-[#09090B]">
                <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <span className="text-sm font-semibold tracking-tight text-[#FAFAFA]">
                Academic Rescue
              </span>
            </Link>
          </div>
          {renderNavList()}
        </div>

        <div className="border-t border-white/[0.08] p-4">
          {userEmail && (
            <p className="mb-2 truncate font-mono text-[11px] text-zinc-500">{userEmail}</p>
          )}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.05] hover:text-[#FAFAFA]"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col justify-between border-r border-white/[0.08] bg-[#111114]">
            <div>
              <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
                <span className="text-sm font-semibold text-[#FAFAFA]">Academic Rescue</span>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.05]"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              {renderNavList(() => setMobileMenuOpen(false))}
            </div>
            <div className="border-t border-white/[0.08] p-4">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:bg-white/[0.05]"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#09090B]/90 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-2.5 lg:hidden">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-white/[0.08] p-1.5 text-zinc-400 hover:bg-white/[0.05]"
            >
              <Menu className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <span className="text-sm font-semibold text-[#FAFAFA]">Academic Rescue</span>
          </div>

          <div className="hidden lg:block" />

          <div className="flex items-center gap-2.5">{headerActions}</div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
