import { useShallow } from "zustand/react/shallow";
import {
  BarChart3,
  Database,
  Keyboard,
  KeyRound,
  LogOut,
  Maximize2,
  SunMoon,
  UserRound,
} from "lucide-react";

import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { openShellDialog } from "../../../lib/shellDialogs";
import { signOutOfWorkspace } from "../../../lib/signOut";
import { pathForView } from "../../../lib/softNavigation";
import { isDemoMode } from "../../../lib/supabase";
import { useAppStore } from "../../../store/appStore";
import { Menu, MenuCheckbox, MenuItem, MenuLink, MenuRadioGroup, MenuSeparator, MenuSub } from "../../ui/Menu";
import { apiAccessEnabled } from "./apiAccess";
import { insightsItem } from "./navigation";
import { shortcut } from "./platform";

const THEMES = [
  { value: "auto", label: "Match system" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

/** Everything about the person and the app rather than the research. A row in the sidebar, an initial on phones. */
export function AccountMenu({ compact = false, recoveringRoute = false }: { compact?: boolean; recoveringRoute?: boolean }) {
  const { user, theme, setTheme, panelOpen, setPanelOpen, setZenMode } = useAppStore(
    useShallow((state) => ({
      user: state.user,
      theme: state.theme,
      setTheme: state.setTheme,
      panelOpen: state.isRightSidebarOpen,
      setPanelOpen: state.setIsRightSidebarOpen,
      setZenMode: state.setZenMode,
    })),
  );
  const hasRoomForPanel = useMediaQuery("(min-width: 1280px)");
  const name = user?.username || "Account";

  return (
    <Menu
      align={compact ? "end" : "start"}
      side={compact ? "bottom" : "top"}
      label="Account"
      trigger={compact ? (
        <button type="button" aria-label="Account" className="control-square inline-flex items-center justify-center rounded-control hover:bg-bg-elevated">
          <span aria-hidden="true" className="inline-flex size-7 items-center justify-center rounded-full bg-primary-500 text-caption font-semibold text-bg-base">
            {name.charAt(0).toUpperCase()}
          </span>
        </button>
      ) : (
        <button type="button" className="flex min-h-8 w-full items-center gap-2 rounded-control px-2.5 text-left hover:bg-bg-elevated data-[state=open]:bg-bg-elevated">
          <span className="min-w-0 flex-1 truncate">{name}<span className="sr-only">, account</span></span>
          {isDemoMode && <span className="text-caption text-text-secondary">Demo</span>}
        </button>
      )}
    >
      <MenuItem icon={<UserRound />} onSelect={() => openShellDialog("profile")}>Profile</MenuItem>
      <MenuLink icon={<BarChart3 />} href={pathForView(insightsItem.id)}>{insightsItem.label}</MenuLink>
      <MenuSeparator />
      <MenuSub icon={<SunMoon />} label="Theme">
        <MenuRadioGroup label="Theme" value={theme} onChange={setTheme} options={THEMES} />
      </MenuSub>
      {!recoveringRoute && (
        <>
          <MenuItem icon={<Maximize2 />} shortcut={shortcut("F", { shift: true })} onSelect={() => setZenMode(true)}>Zen mode</MenuItem>
          {hasRoomForPanel && (
            <MenuCheckbox checked={panelOpen} shortcut={shortcut(".")} onChange={setPanelOpen}>Context panel</MenuCheckbox>
          )}
        </>
      )}
      <MenuItem icon={<Keyboard />} shortcut="?" onSelect={() => document.dispatchEvent(new CustomEvent("open-shortcuts-help"))}>
        Keyboard shortcuts
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<Database />} onSelect={() => openShellDialog("data")}>Data and backup</MenuItem>
      {apiAccessEnabled && !isDemoMode && user && (
        <MenuItem icon={<KeyRound />} onSelect={() => openShellDialog("api")}>API access</MenuItem>
      )}
      <MenuSeparator />
      {isDemoMode ? (
        <MenuItem icon={<LogOut />} onSelect={() => openShellDialog("demo-exit")}>Exit demo</MenuItem>
      ) : (
        <MenuItem icon={<LogOut />} onSelect={() => void signOutOfWorkspace(user?.id)}>Sign out</MenuItem>
      )}
    </Menu>
  );
}
