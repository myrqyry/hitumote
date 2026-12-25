import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Settings, X, Save, RefreshCcw } from 'lucide-react';
import EmojiRegular from '@mingcute/react/core-regular/emoji';
import WindRegular from '@mingcute/react/core-regular/wind';
import PaletteRegular from '@mingcute/react/core-regular/palette';
import ShieldRegular from '@mingcute/react/core-regular/shield';
import FlashRegular from '@mingcute/react/core-regular/flash';
import GridRegular from '@mingcute/react/core-regular/grid';
import { AppSettings, ChatPlatform, ConnectionStatus, SandboxAction, EventTrigger } from '../types';
import Toast from './Toast';
import { canUseSandbox } from '../utils/sandbox';
import ConnectionStrip from './settings/ConnectionStrip';
import type { SynapseStatus } from '../utils/synapseBrowser';
import {
  TriggersSection,
  AccessSection,
  EmotesSection,
  PhysicsSection,
  AppearanceSection,
  TimingSection,
  AdvancedSection,
  FadeCurvesSection,
  MaterialsSection,
} from './settings/sections';
import { 
  useSettingsPanelState 
} from './settings/hooks/useSettingsPanelState';
import { EFFECT_OPTIONS, MATERIAL_OPTIONS } from './settings/hooks/useSettingsPanelState';

interface Props {
  settings: AppSettings;
  synapseStatus?: SynapseStatus;
  onSave: (s: AppSettings) => void;
  onPreviewBreakout?: () => void;
  onSandboxAction?: (action: SandboxAction) => boolean;
  onPreviewTrigger?: (trigger: EventTrigger) => boolean;
  onConnect: (settings: AppSettings) => void;
  onDisconnect: () => void;
  onConnectPlatform: (platform: ChatPlatform, channel: string, drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => void;
  onDisconnectPlatform: (platform: ChatPlatform, drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => void;
  isConnected: boolean;
  isReconnecting: boolean;
  connectionStatuses: Record<ChatPlatform, ConnectionStatus>;
  connectionErrors: Record<ChatPlatform, string | null>;
  initialOpen: boolean;
  isLoading: boolean;
  showTrigger?: boolean;
  hidden?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const CATEGORIES = [
  { id: 'emotes', label: 'Emotes', description: 'Pixels & animation', Icon: EmojiRegular },
  { id: 'physics', label: 'Physics', description: 'Motion & timing', Icon: WindRegular },
  { id: 'visuals', label: 'Visuals', description: 'Palette & effects', Icon: PaletteRegular },
  { id: 'access', label: 'Access', description: 'Roles & boosts', Icon: ShieldRegular },
  { id: 'triggers', label: 'Triggers', description: 'Chat events', Icon: FlashRegular },
  { id: 'advanced', label: 'Advanced', description: 'Engine & materials', Icon: GridRegular },
] as const;
type TabId = typeof CATEGORIES[number]['id'];

interface SettingsCategoryPageProps {
  id: TabId;
  icon: React.ReactNode;
  label: string;
  isOpen: boolean;
  isClosing: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

// Only the selected page mounts. Its controls still use the live settings flow.
function SettingsCategoryPage({ id, icon, label, isOpen, isClosing, onToggle, children }: SettingsCategoryPageProps) {
  if (!isOpen) return null;
  const category = CATEGORIES.find(option => option.id === id);
  const TileIcon = category?.Icon;
  return (
    <section className={'settings-detail settings-detail--' + id} data-settings-detail-expanded aria-labelledby={'settings-detail-title-' + id}>
      <header className="settings-detail__header">
        <span className="settings-detail__icon" aria-hidden="true">{icon}</span>
        <h3 id={'settings-detail-title-' + id} tabIndex={-1} data-settings-detail-heading>{label}</h3>
        <button type="button"
          onClick={onToggle}
          className="settings-detail__back"
          aria-label="Close category"
          title="Back to categories"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="settings-detail__body">{children}</div>
      {isClosing && (
        <div className="settings-detail__collapse-face" aria-hidden="true">
          <span className="settings-home__icon">
            {TileIcon && <TileIcon size={26} />}
          </span>
          <span className="settings-home__label">{label}</span>
          <span className="settings-home__description">{category?.description}</span>
        </div>
      )}
    </section>
  );
}

const SettingsPanel: React.FC<Props> = ({
  settings,
  synapseStatus = 'waiting',
  onSave,
  onPreviewBreakout,
  onSandboxAction,
  onPreviewTrigger,
  onConnectPlatform,
  onDisconnectPlatform,
  connectionStatuses,
  connectionErrors,
  initialOpen,
  showTrigger = true,
  hidden = false,
  onOpenChange,
}) => {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [openSection, setOpenSection] = useState<TabId | null>(null);
  const [isCollapsing, setIsCollapsing] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const previouslyOpenCategoryRef = useRef<TabId | null>(null);
  const {
    localSettings,
    showToast,
    toastMessage,
    toastType,
    setShowToast,
    handleChange,
    handleToggle,
    handleSave,
    handleResetToDefaults,
    isSaving,
    needsRestart,
    isCustomizationDirty,
    handleApplyCustomizations,
    selectedMaterial,
    reactionSource,
    reactionTarget,
    reactionElem1,
    reactionElem2,
    reactionEffect1,
    reactionEffect2,
    selectedMaterialCustomization,
    materialCustomizations,
    setSelectedMaterial,
    setReactionSource,
    setReactionTarget,
    setReactionElem1,
    setReactionElem2,
    setReactionEffect1,
    setReactionEffect2,
    setSelectedMaterialCustomization,
    saveReactionOverride,
    clearReactionOverride,
    handleExportCustomizations,
    handleImportCustomizations,
  } = useSettingsPanelState({
    settings,
    isOpen,
    onSave,
  });

  const customizationFileInputRef = useRef<HTMLInputElement | null>(null);

  const [previousInitialOpen, setPreviousInitialOpen] = useState(initialOpen);
  if (previousInitialOpen !== initialOpen) {
    setPreviousInitialOpen(initialOpen);
    if (initialOpen) setIsOpen(true);
  }
  const closePanel = useCallback(() => {
    setIsOpen(false);
    setOpenSection(null);
    setIsCollapsing(false);
  }, []);

  // Let the preview reserve sidebar space without changing physics coordinates.
  useEffect(() => {
    onOpenChange?.(isOpen && !hidden);
  }, [isOpen, hidden, onOpenChange]);

  const closeToast = useCallback(() => setShowToast(false), [setShowToast]);

  const onChannelChange = useCallback(
    (platform: ChatPlatform, channel: string) =>
      handleChange(platform === 'twitch' ? 'twitchChannel' : 'kickChannel', channel),
    [handleChange]
  );

  useEffect(() => {
    if (!isOpen || hidden) {
      previouslyOpenCategoryRef.current = null;
      return;
    }

    if (mainRef.current) mainRef.current.scrollTop = 0;
    const previousCategory = previouslyOpenCategoryRef.current;
    // Focus follows a user-initiated category transition, not the initial
    // render. Autocussing a decorative home heading on refresh drew an outline.
    if (openSection && previousCategory !== openSection) {
      mainRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close category"]')
        ?.focus({ preventScroll: true });
    } else if (!openSection && previousCategory) {
      mainRef.current?.querySelector<HTMLButtonElement>(
        '[data-settings-category="' + previousCategory + '"]'
      )?.focus({ preventScroll: true });
    }
    previouslyOpenCategoryRef.current = openSection;
  }, [openSection, isOpen, hidden]);

  // Keep the detail mounted while its surface returns to its originating tile.
  // Only unmount once the CSS reverse transition has actually finished.
  const finishCategoryCollapse = useCallback(() => {
    setIsCollapsing(false);
    setOpenSection(null);
  }, []);

  const closeCategory = useCallback(() => {
    if (!openSection) return;
    if (isCollapsing ||
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)) {
      finishCategoryCollapse();
      return;
    }
    if (mainRef.current) mainRef.current.scrollTop = 0;
    setIsCollapsing(true);
  }, [openSection, isCollapsing, finishCategoryCollapse]);

  useEffect(() => {
    if (!isOpen || hidden) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      if (openSection) closeCategory();
      else closePanel();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [openSection, isOpen, hidden, closeCategory, closePanel]);

  const onTabSelect = useCallback((id: TabId) => {
    const main = mainRef.current;
    const tile = main?.querySelector<HTMLElement>('[data-settings-category="' + id + '"]');
    if (main && tile) {
      const parent = main.getBoundingClientRect();
      const from = tile.getBoundingClientRect();
      main.style.setProperty('--settings-expand-x', (from.left - parent.left) + 'px');
      main.style.setProperty('--settings-expand-y', (from.top - parent.top) + 'px');
      main.style.setProperty('--settings-expand-scale-x', String(from.width / parent.width));
      main.style.setProperty('--settings-expand-scale-y', String(from.height / Math.max(parent.height, 1)));
      // Invert the surface scale on its returning icon/label, so they land
      // at the same visual size as the original home tile.
      main.style.setProperty('--settings-return-content-scale-x', String(parent.width / Math.max(from.width, 1)));
      main.style.setProperty('--settings-return-content-scale-y', String(parent.height / Math.max(from.height, 1)));
    }
    setIsCollapsing(false);
    setOpenSection(id);
  }, []);

  return (
    <div style={{ display: hidden ? 'none' : undefined }}>
      {/* Trigger Button — auto-hides when cursor leaves the page for OBS streaming */}
      {!isOpen && showTrigger && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="settings-open-btn"
          aria-label="Open settings"
        >
          <Settings size={24} aria-hidden="true" />
        </button>
      )}

      <div
        className={`settings-shell ${isOpen ? 'settings-shell--open' : ''}`}
        aria-hidden={!isOpen}
        inert={!isOpen}
      >
          <div className="settings-shell__panel flex flex-col overflow-hidden">
            <ConnectionStrip
              twitchChannel={localSettings.twitchChannel}
              kickChannel={localSettings.kickChannel}
              statuses={connectionStatuses}
              errors={connectionErrors}
              onChannel={onChannelChange}
              onConnect={(platform, channel) => onConnectPlatform(platform, channel, {
                twitchChannel: localSettings.twitchChannel,
                kickChannel: localSettings.kickChannel,
              })}
              onDisconnect={platform => onDisconnectPlatform(platform, {
                twitchChannel: localSettings.twitchChannel,
                kickChannel: localSettings.kickChannel,
              })}
              onClose={closePanel}
              showClose={!openSection}
            />

            <div className="px-3 py-1 text-xs text-white/65" role="status" aria-live="polite">
              Synapse: {synapseStatus === 'live' ? 'Live native signals' : synapseStatus === 'linked' ? 'Linked · waiting for audience or music' : 'Waiting for OBS link'}
              {synapseStatus === 'waiting' && <div className="text-[10px]">In OBS, open Tools → Synapse Browser Link and select this source.</div>}
            </div>

             {/* Category navigation and focused settings share the non-obscuring sidebar. */}
              <main ref={mainRef} id="settings-panel-main" tabIndex={-1} className="flex-1 overflow-y-auto custom-scrollbar">
                {!openSection && (
                  <div className="settings-home" data-settings-home>
                    <nav aria-label="Settings categories" className="settings-home__grid">
                      {CATEGORIES.map(({ id, label, description, Icon }) => (
                        <button
                          type="button"
                          key={id}
                          data-settings-category={id}
                          className={'settings-home__tile settings-home__tile--' + id}
                          onClick={() => onTabSelect(id)}
                        >
                          <span className="settings-home__icon" aria-hidden="true"><Icon size={26} /></span>
                          <span className="settings-home__label">{label}</span>
                          <span className="settings-home__description">{description}</span>
                        </button>
                      ))}
                    </nav>
                  </div>
                )}
                {openSection && (
                <div
                  className={'settings-view' + (isCollapsing ? ' settings-view--closing' : '')}
                  onAnimationEnd={event => {
                    if (isCollapsing && event.animationName === 'settings-tile-collapse' &&
                        event.target instanceof Element &&
                        event.target.matches('.settings-detail')) {
                      finishCategoryCollapse();
                    }
                  }}
                >
                  <SettingsCategoryPage
                    id="emotes"
                    icon={<EmojiRegular size={18} />}
                    label="Emotes"
                    isOpen={openSection === 'emotes'}
                    isClosing={isCollapsing}
                    onToggle={closeCategory}
                  >
                    <EmotesSection
                      localSettings={localSettings}
                      onChange={handleChange}
                      onToggle={handleToggle}
                    />
                  </SettingsCategoryPage>

                  <SettingsCategoryPage
                    id="physics"
                    icon={<WindRegular size={18} />}
                    label="Physics"
                    isOpen={openSection === 'physics'}
                    isClosing={isCollapsing}
                    onToggle={closeCategory}
                  >
                    <PhysicsSection
                      localSettings={localSettings}
                      onChange={handleChange}
                    />
                    <TimingSection
                      localSettings={localSettings}
                      onChange={handleChange}
                    />
                  </SettingsCategoryPage>

                  <SettingsCategoryPage
                    id="visuals"
                    icon={<PaletteRegular size={18} />}
                    label="Visuals"
                    isOpen={openSection === 'visuals'}
                    isClosing={isCollapsing}
                    onToggle={closeCategory}
                  >
                    <AppearanceSection
                      localSettings={localSettings}
                      onChange={handleChange}
                      onToggle={handleToggle}
                    />
                  </SettingsCategoryPage>

                  <SettingsCategoryPage
                    id="access"
                    icon={<ShieldRegular size={18} />}
                    label="Access"
                    isOpen={openSection === 'access'}
                    isClosing={isCollapsing}
                    onToggle={closeCategory}
                  >
                    <AccessSection
                      localSettings={localSettings}
                      onChange={handleChange}
                    />
                  </SettingsCategoryPage>

                  <SettingsCategoryPage
                    id="triggers"
                    icon={<FlashRegular size={18} />}
                    label="Triggers"
                    isOpen={openSection === 'triggers'}
                    isClosing={isCollapsing}
                    onToggle={closeCategory}
                  >
                    <TriggersSection
                      onPreviewBreakout={onPreviewBreakout}
                      onSandboxAction={onSandboxAction}
                      onPreviewTrigger={onPreviewTrigger}
                      sandboxEnabled={canUseSandbox(connectionStatuses)}
                      localSettings={localSettings}
                      onChange={handleChange}
                    />
                  </SettingsCategoryPage>

                  <SettingsCategoryPage
                    id="advanced"
                    icon={<GridRegular size={18} />}
                    label="Advanced"
                    isOpen={openSection === 'advanced'}
                    isClosing={isCollapsing}
                    onToggle={closeCategory}
                  >
                    <AdvancedSection
                      localSettings={localSettings}
                      onChange={handleChange}
                      onToggle={handleToggle}
                    />
                    <div className="settings-advanced-actions">
                      {isSaving && <span className="settings-hint" role="status">Saving…</span>}
                      {needsRestart && (
                        <button type="button" className="btn-filled btn-filled-warning" onClick={handleSave}>
                          <Save size={15} aria-hidden="true" /> Restart Engine
                        </button>
                      )}
                      <button type="button" onClick={handleResetToDefaults} className="btn-outlined">
                        <RefreshCcw size={15} aria-hidden="true" /> Reset
                      </button>
                    </div>

                    <details className="settings-card mt-4">
                      <summary className="cursor-pointer text-sm font-medium text-white/70">
                        Remain Curves
                      </summary>
                      <div className="pt-3">
                        <FadeCurvesSection
                          localSettings={localSettings}
                          onChange={handleChange}
                        />
                      </div>
                    </details>

                    <details className="settings-card mt-4">
                      <summary className="cursor-pointer text-sm font-medium text-white/70">
                        Material & Reaction Overrides
                      </summary>
                      <div className="pt-3">
                        <MaterialsSection
                          materialOptions={MATERIAL_OPTIONS}
                          effectOptions={EFFECT_OPTIONS}
                          selectedMaterial={selectedMaterial}
                          selectedMaterialCustomization={selectedMaterialCustomization}
                          materialCustomizations={materialCustomizations}
                          reactionSource={reactionSource}
                          reactionTarget={reactionTarget}
                          reactionElem1={reactionElem1}
                          reactionElem2={reactionElem2}
                          reactionEffect1={reactionEffect1}
                          reactionEffect2={reactionEffect2}
                          customizationFileInputRef={customizationFileInputRef}
                          onSelectedMaterialChange={setSelectedMaterial}
                          onSelectedMaterialCustomizationChange={setSelectedMaterialCustomization}
                          onExport={handleExportCustomizations}
                          onImportClick={() => customizationFileInputRef.current?.click()}
                          onImport={handleImportCustomizations}
                          onReactionSourceChange={setReactionSource}
                          onReactionTargetChange={setReactionTarget}
                          onReactionElem1Change={setReactionElem1}
                          onReactionElem2Change={setReactionElem2}
                          onReactionEffect1Change={setReactionEffect1}
                          onReactionEffect2Change={setReactionEffect2}
                          onSaveReactionOverride={saveReactionOverride}
                          onClearReactionOverride={clearReactionOverride}
                          hasPendingOverrides={isCustomizationDirty}
                          onApplyOverrides={handleApplyCustomizations}
                        />
                      </div>
                    </details>
                  </SettingsCategoryPage>
                </div>
                )}
              </main>
          </div>

          {showToast && (
            <Toast
              message={toastMessage}
              type={toastType}
              onClose={closeToast}
            />
          )}
        </div>
    </div>
  );
};

export default SettingsPanel;
