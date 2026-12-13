import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { MoreHorizontal, RefreshCw, ChevronDown } from 'lucide-react';

function isTabActive(tab, activeTab) {
  if (Array.isArray(tab.children) && tab.children.length > 0) {
    return tab.children.some((c) => c.id === activeTab);
  }
  return tab.id === activeTab;
}

function getTabBadge(tab) {
  if (Array.isArray(tab.children) && tab.children.length > 0) {
    return tab.children.reduce((sum, c) => sum + (c.badge || 0), 0);
  }
  return tab.badge || 0;
}

/**
 * Single-row admin tab bar that supports grouped dropdown menus and
 * automatically overflows tabs that don't fit into an overflow menu.
 *
 * @param {{
 *   tabs: Array<{
 *     id: string,
 *     label: string,
 *     mobileLabel?: string,
 *     icon?: React.ComponentType<any>,
 *     badge?: number,
 *     children?: Array<{ id: string, label: string, icon?: React.ComponentType<any>, badge?: number }>,
 *   }>,
 *   activeTab: string,
 *   onSelectTab: (id: string) => void,
 *   onRefresh?: () => void,
 *   refreshing?: boolean,
 * }} props
 */
export default function AdminTabBar({
  tabs = [],
  activeTab,
  onSelectTab,
  onRefresh,
  refreshing = false,
}) {
  const containerRef = useRef(null);
  const measureRefs = useRef([]);
  const refreshMeasureRef = useRef(null);
  const menuRef = useRef(null);
  const groupRefs = useRef({});

  const [visibleCount, setVisibleCount] = useState(tabs.length);
  const [refreshInMenu, setRefreshInMenu] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openGroupId, setOpenGroupId] = useState(null);

  const recompute = () => {
    const container = containerRef.current;
    if (!container) return;
    const available = container.clientWidth;
    if (available <= 0) return;

    const gap = 8; // gap-2
    const overflowBtnWidth = 42; // MoreHorizontal button width
    const refreshWidth = onRefresh
      ? (refreshMeasureRef.current?.offsetWidth || 38) + gap
      : 0;

    const widths = tabs.map((_, idx) => measureRefs.current[idx]?.offsetWidth || 0);
    const totalTabsWidth =
      widths.reduce((sum, w) => sum + w, 0) + Math.max(0, widths.length - 1) * gap;

    // Everything fits on one row without needing an overflow menu
    if (totalTabsWidth + refreshWidth <= available) {
      setVisibleCount(tabs.length);
      setRefreshInMenu(false);
      return;
    }

    // Otherwise reserve space for the overflow menu button and place Refresh inside the menu
    const budget = available - overflowBtnWidth - gap;
    let used = 0;
    let count = 0;
    for (let i = 0; i < widths.length; i++) {
      const nextCost = widths[i] + (count > 0 ? gap : 0);
      if (used + nextCost <= budget) {
        used += nextCost;
        count++;
      } else {
        break;
      }
    }

    // Always keep at least 1 tab visible if tabs exist
    setVisibleCount(Math.max(1, count));
    setRefreshInMenu(Boolean(onRefresh));
  };

  useLayoutEffect(() => {
    recompute();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => recompute());
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs.length, Boolean(onRefresh)]);

  useEffect(() => {
    if (!menuOpen && !openGroupId) return undefined;
    const onPointerDown = (e) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
      if (openGroupId) {
        const grpEl = groupRefs.current[openGroupId];
        if (!grpEl || !grpEl.contains(e.target)) {
          setOpenGroupId(null);
        }
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setOpenGroupId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, openGroupId]);

  const visibleTabs = tabs.slice(0, visibleCount);
  const overflowTabs = tabs.slice(visibleCount);
  const hasOverflow = overflowTabs.length > 0 || refreshInMenu;
  const activeInOverflow = overflowTabs.some((t) => isTabActive(t, activeTab));
  const overflowBadgeTotal = overflowTabs.reduce((sum, t) => sum + getTabBadge(t), 0);

  return (
    <div
      ref={containerRef}
      className="relative flex items-center justify-between gap-2 border-b border-slate-800 py-2.5 sm:py-4"
    >
      {/* Hidden measurement row clipped to container so it never causes horizontal page overflow */}
      <div
        aria-hidden="true"
        className="pointer-events-none invisible absolute inset-0 overflow-hidden"
      >
        <div className="inline-flex items-center gap-2 whitespace-nowrap">
          {tabs.map((tab, idx) => {
            const Icon = tab.icon;
            const hasChildren = Array.isArray(tab.children) && tab.children.length > 0;
            const badge = getTabBadge(tab);
            return (
              <span
                key={tab.id}
                ref={(el) => {
                  measureRefs.current[idx] = el;
                }}
                className="inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-semibold"
              >
                {Icon && <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />}
                <span className="sm:hidden">{tab.mobileLabel || tab.label}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                {badge > 0 && (
                  <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none">
                    {badge}
                  </span>
                )}
                {hasChildren && <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
              </span>
            );
          })}
          {onRefresh && (
            <span
              ref={refreshMeasureRef}
              className="inline-flex items-center justify-center rounded-lg border p-2"
            >
              <RefreshCw className="w-4 h-4" />
            </span>
          )}
        </div>
      </div>

      {/* Visible Tabs */}
      <div className="flex items-center gap-2 min-w-0">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const hasChildren = Array.isArray(tab.children) && tab.children.length > 0;
          const isActive = isTabActive(tab, activeTab);
          const badge = getTabBadge(tab);
          const isOpen = openGroupId === tab.id;

          if (hasChildren) {
            return (
              <div
                key={tab.id}
                ref={(el) => {
                  groupRefs.current[tab.id] = el;
                }}
                className="relative shrink-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setOpenGroupId((prev) => (prev === tab.id ? null : tab.id));
                  }}
                  aria-expanded={isOpen}
                  aria-haspopup="menu"
                  className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-xl px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition ${
                    isActive || isOpen
                      ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                      : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />}
                  <span className="sm:hidden">{tab.mobileLabel || tab.label}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                  {badge > 0 && (
                    <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 leading-none">
                      {badge}
                    </span>
                  )}
                  <ChevronDown
                    className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 mt-2 w-56 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl z-40 space-y-1"
                  >
                    {tab.children.map((child) => {
                      const ChildIcon = child.icon;
                      const childActive = activeTab === child.id;
                      return (
                        <button
                          key={child.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onSelectTab(child.id);
                            setOpenGroupId(null);
                          }}
                          className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs sm:text-sm font-semibold transition ${
                            childActive
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'text-slate-200 hover:bg-slate-800'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            {ChildIcon && <ChildIcon className="w-4 h-4 shrink-0" />}
                            <span className="truncate">{child.label}</span>
                          </span>
                          {child.badge > 0 && (
                            <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 leading-none shrink-0">
                              {child.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setOpenGroupId(null);
                onSelectTab(tab.id);
              }}
              className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-xl px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition ${
                isActive
                  ? 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />}
              <span className="sm:hidden">{tab.mobileLabel || tab.label}</span>
              <span className="hidden sm:inline">{tab.label}</span>
              {badge > 0 && (
                <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 leading-none">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Right Side: Standalone Refresh OR Overflow Menu */}
      {hasOverflow ? (
        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setOpenGroupId(null);
              setMenuOpen((o) => !o);
            }}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            title="More tabs & actions"
            className={`relative inline-flex items-center justify-center rounded-xl border p-2 transition ${
              activeInOverflow || menuOpen
                ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
            {overflowBadgeTotal > 0 && (
              <span className="absolute -top-1 -right-1 rounded-full bg-amber-400 px-1 text-[9px] font-bold text-slate-950 leading-tight">
                {overflowBadgeTotal}
              </span>
            )}
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl z-40 space-y-1"
            >
              {overflowTabs.map((tab) => {
                if (Array.isArray(tab.children) && tab.children.length > 0) {
                  return (
                    <div key={tab.id} className="pt-1 first:pt-0 space-y-0.5">
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {tab.label}
                      </div>
                      {tab.children.map((child) => {
                        const ChildIcon = child.icon;
                        const childActive = activeTab === child.id;
                        return (
                          <button
                            key={child.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              onSelectTab(child.id);
                              setMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs sm:text-sm font-semibold transition ${
                              childActive
                                ? 'bg-cyan-500/20 text-cyan-200'
                                : 'text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              {ChildIcon && <ChildIcon className="w-4 h-4 shrink-0" />}
                              <span className="truncate">{child.label}</span>
                            </span>
                            {child.badge > 0 && (
                              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 leading-none shrink-0">
                                {child.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                }

                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectTab(tab.id);
                      setMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs sm:text-sm font-semibold transition ${
                      isActive
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      {Icon && <Icon className="w-4 h-4 shrink-0" />}
                      <span className="truncate">{tab.label}</span>
                    </span>
                    {tab.badge > 0 && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 leading-none shrink-0">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              {refreshInMenu && onRefresh && (
                <>
                  {overflowTabs.length > 0 && (
                    <div className="border-t border-slate-800 my-1" />
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onRefresh();
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs sm:text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
                  >
                    <RefreshCw
                      className={`w-4 h-4 shrink-0 ${refreshing ? 'animate-spin' : ''}`}
                    />
                    <span>Refresh Dashboard</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      ) : onRefresh ? (
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 transition shrink-0"
          title="Refresh dashboard"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      ) : null}
    </div>
  );
}
