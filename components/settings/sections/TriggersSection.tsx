import React, { useState, useRef, useCallback } from 'react';
import gsap from 'gsap';
import { 
  Plus, Trash2, Command, Zap, Users, Heart, Star, Gift,
  Type, Bomb, Wind, Eraser, ChevronDown, ChevronUp, Play
} from 'lucide-react';
import { EventTrigger, TriggerType, MaterialType, SandboxAction } from '../../../types';
import { MATERIAL_REGISTRY, getMaterialDisplayName } from '../../../utils/materialRegistry';
import { prefersReducedMotion } from '../../../utils/accessibility';
import { useGsapEffect } from '../../../utils/gsap';
import { SectionHeader, Slider, ToggleSwitch, SettingsInput, SettingsSelect } from '../SettingsControls';
import { SettingsSectionProps } from './types';

const TRIGGER_ICONS: Record<TriggerType, React.ReactNode> = {
  command: <Command size={16} />,
  cheer: <Zap size={16} />,
  raid: <Users size={16} />,
  subscription: <Star size={16} />,
  gift_sub: <Gift size={16} />,
  follow: <Heart size={16} />,
};

const ACTION_ICONS: Record<string, React.ReactNode> = {
  text: <Type size={16} />,
  explosion: <Bomb size={16} />,
  vortex: <Wind size={16} />,
  clear: <Eraser size={16} />,
  breakout: <Play size={16} />,
};

const TriggersSection: React.FC<SettingsSectionProps & {
  onPreviewBreakout?: () => void;
  onSandboxAction?: (action: SandboxAction) => boolean;
  onPreviewTrigger?: (trigger: EventTrigger) => boolean;
  sandboxEnabled?: boolean;
}> = ({ localSettings, onChange, onPreviewBreakout, onSandboxAction, onPreviewTrigger, sandboxEnabled = true }) => {
  const [sampleIndex, setSampleIndex] = useState(0);
  const [sampleMaterial, setSampleMaterial] = useState<MaterialType>('water');
  const [previewStatus, setPreviewStatus] = useState('');
  const [triggerPreviewStatus, setTriggerPreviewStatus] = useState<{id: string; message: string} | null>(null);
  const runSandbox = (action: SandboxAction) => {
    if (!sandboxEnabled) return;
    setPreviewStatus(onSandboxAction?.(action) ? 'Preview requested.' : 'Preview unavailable: engine busy, no room, or queue still processing.');
  };
  const [isAdding, setIsOpenAdding] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const addDropdownRef = useRef<HTMLDivElement>(null);
  const detailsRefs = useRef<Map<string, HTMLElement>>(new Map());
  const pendingAnimations = useRef<gsap.core.Tween[]>([]);

  const setDetailsRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) {
      detailsRefs.current.set(id, el);
    } else {
      detailsRefs.current.delete(id);
    }
  }, []);

  useGsapEffect(() => {
    return () => {
      pendingAnimations.current.forEach(t => t.kill());
      pendingAnimations.current = [];
    };
  }, []);

  useGsapEffect(() => {
    if (!addDropdownRef.current) return;

    if (isAdding) {
      gsap.fromTo(
        addDropdownRef.current,
        { autoAlpha: 0, y: -12, scale: 0.95 },
        { autoAlpha: 1, y: 0, scale: 1, duration: 0.3, ease: 'spring(1, 85, 10, 0)' }
      );
      
      const items = addDropdownRef.current.querySelectorAll('button');
      gsap.fromTo(
        items,
        { autoAlpha: 0, x: -12 },
        {
          autoAlpha: 1,
          x: 0,
          duration: 0.25,
          stagger: 0.04,
          ease: 'spring(1, 90, 10, 0)',
          delay: 0.05,
        }
      );
    }
  }, [isAdding]);

  const toggleExpanded = useCallback((id: string) => {
    const newExpandedId = expandedId === id ? null : id;
    
    if (prefersReducedMotion) {
      setExpandedId(newExpandedId);
      return;
    }

    const element = detailsRefs.current.get(id);
    if (element) {
      if (newExpandedId === id) {
        const tween = gsap.fromTo(
          element,
          { height: 0, autoAlpha: 0 },
          { height: 'auto', autoAlpha: 1, duration: 0.35, ease: 'spring(1, 85, 10, 0)' }
        );
        pendingAnimations.current.push(tween);
      } else {
        const tween = gsap.to(element, {
          height: 0,
          autoAlpha: 0,
          duration: 0.25,
          ease: 'power3.in',
        });
        pendingAnimations.current.push(tween);
      }
    }
    setExpandedId(newExpandedId);
  }, [expandedId]);

  const triggers = localSettings.eventTriggers || [];

  const addTrigger = (type: TriggerType, id: string) => {
    const newTrigger: EventTrigger = {
      id,
      enabled: true,
      type,
      action: {
        type: 'text',
        text: type === 'command' ? 'HYPE' : 'NEW ' + type.toUpperCase(),
        textStyle: 'magnetic',
        material: 'nitro',
      }
    };

    if (type === 'command') newTrigger.commandName = '!hype';
    if (type === 'cheer') newTrigger.minBits = 100;
    if (type === 'raid') newTrigger.minViewers = 5;

    onChange('eventTriggers', [...triggers, newTrigger]);
    setIsOpenAdding(false);
    setExpandedId(newTrigger.id);
  };

  const removeTrigger = (id: string) => {
    const nextTriggers = triggers.filter(t => t.id !== id);
    onChange('eventTriggers', nextTriggers);
  };

  const updateTrigger = (id: string, updates: Partial<EventTrigger>) => {
    const nextTriggers = triggers.map(t => t.id === id ? { ...t, ...updates } : t);
    onChange('eventTriggers', nextTriggers);
  };

  const updateAction = (id: string, actionUpdates: Partial<EventTrigger['action']>) => {
    const nextTriggers = triggers.map(t => t.id === id ? { ...t, action: { ...t.action, ...actionUpdates } } : t);
    onChange('eventTriggers', nextTriggers);
  };

  return (
    <section className="settings-card space-y-4">
      {onSandboxAction && (
        <div className="space-y-3 rounded-lg border border-white/10 p-3">
          <SectionHeader>Physics Sandbox</SectionHeader>
          <p className="text-xs text-white/60">{sandboxEnabled
            ? 'Test real material physics on this overlay canvas without connecting to chat.'
            : 'Disconnect both chat platforms to enable local previews.'}</p>
          <fieldset disabled={!sandboxEnabled} className="space-y-3 disabled:opacity-50">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <SettingsSelect aria-label="Sample emote" value={sampleIndex} onChange={e => setSampleIndex(Number(e.target.value))}>
                <option value={0}>Smile</option><option value={1}>Frog</option><option value={2}>Blush</option>
              </SettingsSelect>
              <button type="button" className="settings-chip-btn settings-chip-btn-connect" onClick={() => runSandbox({ type: 'emote', index: sampleIndex })}>Spawn Sample Emote</button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <SettingsSelect aria-label="Sample material" value={sampleMaterial} onChange={e => setSampleMaterial(e.target.value as MaterialType)}>
                {Object.keys(MATERIAL_REGISTRY).map(material => <option key={material} value={material}>{material}</option>)}
              </SettingsSelect>
              <button type="button" className="settings-chip-btn settings-chip-btn-connect" onClick={() => runSandbox({ type: 'material', material: sampleMaterial })}>Drop Material</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="settings-chip-btn" onClick={() => runSandbox({ type: 'explosion' })}>Test Explosion</button>
              <button type="button" className="settings-chip-btn" onClick={() => runSandbox({ type: 'vortex' })}>Test Vortex</button>
              <button type="button" className="settings-chip-btn settings-chip-btn-disconnect" onClick={() => runSandbox({ type: 'clear' })}>Clear Sandbox</button>
            </div>
          </fieldset>
          <p role="status" className="text-xs text-white/60">{previewStatus}</p>
        </div>
      )}
      {onPreviewBreakout && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 p-3">
          <div>
            <div className="text-sm font-medium">Autoplay Breakout</div>
            <p className="text-xs text-white/60">Run a local arcade preview without sending a chat message.</p>
          </div>
          <button type="button" className="settings-chip-btn settings-chip-btn-connect" onClick={onPreviewBreakout} disabled={!sandboxEnabled}>
            <Play size={14} aria-hidden="true" /> Preview Breakout
          </button>
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <SectionHeader>Custom Triggers</SectionHeader>
        <div className="relative">
          <button
            onClick={() => setIsOpenAdding(!isAdding)}
            className="settings-chip-btn settings-chip-btn-connect"
          >
            <Plus size={14} /> Add Trigger
          </button>
          
           {isAdding && (
              <div ref={addDropdownRef} className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-white/10 bg-surface-elevated shadow-2xl shadow-black/30 z-50">
                {(['command', 'cheer', 'raid', 'subscription', 'gift_sub', 'follow'] as TriggerType[]).map(type => (
                 <button
                   key={type}
                   onClick={() => addTrigger(type, Math.random().toString(36).substring(2, 11))}
                   className="w-full flex items-center gap-3 border-b border-white/5 px-4 py-2.5 text-sm text-white/75 capitalize transition-colors last:border-0 hover:bg-white/5 hover:text-white motion-reduce:transition-none"
                 >
                  {TRIGGER_ICONS[type]}
                  {type}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {triggers.length === 0 && (
          <div className="rounded-2xl border border-dashed border-white/10 bg-black/10 p-8 text-center">
            <p className="text-sm italic text-white/45">No custom triggers defined yet.</p>
          </div>
        )}

        {triggers.map(trigger => (
          <div 
            key={trigger.id} 
            className={`overflow-hidden rounded-xl border transition-all motion-reduce:transition-none ${
              expandedId === trigger.id ? 'border-indigo-500/50 ring-1 ring-indigo-500/20 bg-white/[0.03]' : 'border-white/10 bg-black/10'
            }`}
          >
            {/* Trigger Header */}
            <div className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-white/5" onClick={() => toggleExpanded(trigger.id)}>
              <div className={`rounded-lg p-2 ${trigger.enabled ? 'bg-indigo-600/20 text-indigo-300' : 'bg-white/5 text-white/35'}`}>
                {TRIGGER_ICONS[trigger.type]}
              </div>
              
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white/90 capitalize">{trigger.type}</span>
                  {!trigger.enabled && <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] uppercase tracking-wider font-bold text-white/45">Disabled</span>}
                </div>
                <div className="truncate text-xs text-white/50">
                  {trigger.type === 'command' && (trigger.commandName || 'Unnamed Command')}
                  {trigger.type === 'cheer' && (trigger.minBits === undefined ? 'Set a bit threshold' : `${trigger.minBits}+ bits`)}
                  {trigger.type === 'raid' && (trigger.minViewers === undefined ? 'Any raid' : `${trigger.minViewers}+ viewers`)}
                  {trigger.type === 'subscription' && 'Any subscription'}
                  {trigger.type === 'gift_sub' && 'Gift subscriptions'}
                  {trigger.type === 'follow' && 'New follower'}
                  {' → '}
                    <span className="capitalize text-white/70">{trigger.action.type}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button 
                  onClick={(e) => { e.stopPropagation(); removeTrigger(trigger.id); }}
                  className="p-1.5 text-white/40 transition-colors hover:text-red-400 motion-reduce:transition-none"
                >
                  <Trash2 size={14} />
                </button>
                {expandedId === trigger.id ? <ChevronUp size={16} className="text-white/45" /> : <ChevronDown size={16} className="text-white/45" />}
              </div>
            </div>

            {/* Trigger Details */}
            {expandedId === trigger.id && (
              <div 
                className="trigger-details space-y-5 border-t border-white/10 bg-black/10 px-4 py-4"
                ref={(el) => setDetailsRef(trigger.id, el)}
              >
                {/* Trigger Config */}
                <div className="grid grid-cols-2 gap-4">
                  <ToggleSwitch
                    label="Enabled"
                    checked={trigger.enabled}
                    onChange={() => updateTrigger(trigger.id, { enabled: !trigger.enabled })}
                  />

                  {trigger.type === 'command' && (
                    <div>
                      <SettingsInput
                        type="text"
                        name="commandName"
                        autoComplete="off"
                        value={trigger.commandName ?? ''}
                        onChange={(e) => updateTrigger(trigger.id, { commandName: e.target.value })}
                        label="Command Name"
                        className="py-1.5"
                      />
                    </div>
                  )}

                  {trigger.type === 'cheer' && (
                    <div>
                      <SettingsInput
                        type="number"
                        name="minBits"
                        autoComplete="off"
                        value={trigger.minBits ?? ''}
                        min={0}
                        step={1}
                        onChange={(e) => updateTrigger(trigger.id, { minBits: e.target.value === '' ? undefined : Math.max(0, Math.floor(e.target.valueAsNumber || 0)) })}
                        label="Min Bits"
                        className="py-1.5"
                      />
                    </div>
                  )}

                  {trigger.type === 'raid' && (
                    <div>
                      <SettingsInput
                        type="number"
                        name="minViewers"
                        autoComplete="off"
                        value={trigger.minViewers ?? ''}
                        min={0}
                        step={1}
                        onChange={(e) => updateTrigger(trigger.id, { minViewers: e.target.value === '' ? undefined : Math.max(0, Math.floor(e.target.valueAsNumber || 0)) })}
                        label="Min Viewers"
                        className="py-1.5"
                      />
                    </div>
                  )}
                </div>

                <div className="h-px bg-gray-800/50" />

                {/* Action Config */}
                <div className="space-y-4">
                    <div className="flex items-center gap-2 text-indigo-300">
                    <Zap size={14} />
                    <span className="text-[10px] uppercase tracking-[0.2em] font-black">Action Result</span>
                  </div>

                   <div>
                     <label className="mb-2 block text-xs text-white/45">Action Type</label>
                     <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                       {(['text', 'explosion', 'vortex', 'clear', 'breakout'] as const).map(type => (
                         <button
                           key={type}
                           onClick={() => updateAction(trigger.id, { type })}
                           className={`flex flex-col items-center gap-1.5 p-2 rounded-lg border text-[10px] font-bold transition-all motion-reduce:transition-none ${
                             trigger.action.type === type 
                             ? 'border-indigo-500 bg-indigo-600/20 text-white' 
                             : 'border-white/10 bg-white/[0.03] text-white/50 hover:border-white/20'
                           }`}
                         >
                           {ACTION_ICONS[type]}
                           <span className="capitalize">{type.replace('_', ' ')}</span>
                         </button>
                       ))}
                     </div>
                   </div>

                  {trigger.action.type === 'text' && (
                    <div className="space-y-4">
                      <div>
                        <SettingsInput
                          type="text"
                          name="triggerText"
                          autoComplete="off"
                          value={trigger.action.text ?? ''}
                          onChange={(e) => updateAction(trigger.id, { text: e.target.value })}
                          label="Message Content"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="mb-1.5 block text-xs text-white/45">Style</label>
                          <SettingsSelect
                            value={trigger.action.textStyle ?? 'magnetic'}
                            onChange={(e) => updateAction(trigger.id, { textStyle: e.target.value as 'magnetic' | 'volatile' })}
                          >
                            <option value="magnetic">Magnetic (Attract)</option>
                            <option value="volatile">Volatile (Material)</option>
                          </SettingsSelect>
                        </div>
                        {trigger.action.textStyle === 'volatile' && (
                          <div>
                            <label className="mb-1.5 block text-xs text-white/45">Material</label>
                            <SettingsSelect
                              value={trigger.action.material ?? localSettings.textVolatileMaterial}
                              onChange={(e) => updateAction(trigger.id, { material: e.target.value as MaterialType })}
                            >
                              {(Object.keys(MATERIAL_REGISTRY) as MaterialType[]).map(m => (
                                <option key={m} value={m}>{getMaterialDisplayName(m)}</option>
                              ))}
                            </SettingsSelect>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {(trigger.action.type === 'explosion' || trigger.action.type === 'vortex') && (
                    <Slider
                      label="Force Multiplier"
                      value={trigger.action.force || (trigger.action.type === 'explosion' ? localSettings.destructForce : localSettings.physicsDrag * 3)}
                      min={0.5}
                      max={10}
                      step={0.5}
                      onChange={(v) => updateAction(trigger.id, { force: v })}
                    />
                  )}

                  {onPreviewTrigger && (
                    <div className="space-y-2">
                      <button type="button" disabled={!sandboxEnabled} className="settings-chip-btn settings-chip-btn-connect disabled:opacity-50"
                        onClick={() => setTriggerPreviewStatus({id: trigger.id, message: onPreviewTrigger(trigger) ? 'Trigger preview requested.' : 'Trigger preview unavailable.'})}>
                        <Play size={14} aria-hidden="true" /> Preview Trigger
                      </button>
                      {triggerPreviewStatus?.id === trigger.id && <p role="status" className="text-xs text-white/60">{triggerPreviewStatus.message}</p>}
                    </div>
                  )}
                 </div>
               </div>
             )}
           </div>
         ))}
       </div>
     </section>
   );
};

export default TriggersSection;
