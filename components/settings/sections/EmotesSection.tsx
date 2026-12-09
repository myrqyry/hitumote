import React, { useRef, useState } from 'react';
import { SectionHeader, Slider, ToggleSwitch, SettingsInput } from '../SettingsControls';
import { SettingsSectionProps } from './types';
import { isValidEmoteUrl } from '../../../utils/sanitize';

const EmotesSection: React.FC<SettingsSectionProps> = ({ localSettings, onChange }) => {
  const [draftCode, setDraftCode] = useState('');
  const [draftUrl, setDraftUrl] = useState('');
  const [draftError, setDraftError] = useState('');
  const [customEditorOpen, setCustomEditorOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const customEmotes = localSettings.customEmotes ?? [];

  const addCustomEmote = (rawUrl: string) => {
    const code = draftCode.trim();
    const url = rawUrl.trim();
    if (!code || code.length > 64) {
      setDraftError('Enter an emote code of 1–64 characters.');
      return;
    }
    if (url.length > 20000) {
      setDraftError('Image is too large for saved custom emotes (20,000-character URL limit).');
      return;
    }
    if (!isValidEmoteUrl(url)) {
      setDraftError('Use a supported HTTPS image URL, local image path, or PNG/JPEG/GIF/WebP upload.');
      return;
    }
    setDraftError('');
    onChange('customEmotes', [...customEmotes, { code, url }]);
    setDraftCode('');
    setDraftUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeCustomEmote = (index: number) => {
    onChange('customEmotes', customEmotes.filter((_, i) => i !== index));
  };

  const onFilePicked = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setDraftError('Select an image file.');
      return;
    }
    if (file.size > 15000) {
      setDraftError('Image is too large for saved custom emotes. Try a smaller image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') addCustomEmote(reader.result);
    };
    reader.onerror = () => setDraftError('Could not read the selected image.');
    reader.readAsDataURL(file);
  };

  return (
    <section className="space-y-4">
      <div className="settings-card space-y-3">
        <SectionHeader>Emote Detail</SectionHeader>

        <div className="space-y-3">
          <Slider
            label="Emote Height"
            value={localSettings.emoteHeight}
            display={localSettings.emoteHeight === 0 ? 'Native' : `${localSettings.emoteHeight}px`}
            min={0}
            max={128}
            step={1}
            onChange={(v) => onChange('emoteHeight', v)}
            hint="Processed height in internal pixels. 0 = native emote size"
          />

          <Slider
            label="Screen Pixel Scale"
            value={localSettings.screenPixelScale}
            display={`${localSettings.screenPixelScale}×`}
            min={1}
            max={8}
            step={1}
            onChange={(v) => onChange('screenPixelScale', v)}
            hint="Screen pixels per internal simulation pixel. Lower = finer detail and more processing; higher = chunkier and faster"
          />

          <Slider
            label="Max Copies per Message"
            value={localSettings.maxDuplicateEmotes}
            display={`${localSettings.maxDuplicateEmotes}`}
            min={1}
            max={20}
            step={1}
            onChange={(v) => onChange('maxDuplicateEmotes', v)}
            hint="Caps repeated emotes from a single chat message"
          />

          <Slider
            label="Global Duplicate Limit"
            value={localSettings.maxTotalDuplicateEmotes}
            display={`${localSettings.maxTotalDuplicateEmotes}`}
            min={1}
            max={50}
            step={1}
            onChange={(v) => onChange('maxTotalDuplicateEmotes', v)}
            hint="Caps total active copies of the same emote across all users"
          />


        </div>
      </div>


      <div className="settings-card space-y-3">
        <SectionHeader>Mechanics</SectionHeader>
        <ToggleSwitch
          label="Duplicate Physics 'Charge'"
          checked={localSettings.duplicateChargeEnabled}
          onChange={() => onChange('duplicateChargeEnabled', !localSettings.duplicateChargeEnabled)}
          hint="Duplicate emotes from different users stay charged longer, break harder, and gain a visible bloom"
        />
      </div>
      <div className="settings-card space-y-3">
        <div className="flex items-center justify-between gap-3">
          <SectionHeader>Custom Emotes</SectionHeader>
          <button
            type="button"
            className="settings-chip-btn settings-chip-btn-connect"
            onClick={() => setCustomEditorOpen((open) => !open)}
            aria-expanded={customEditorOpen}
          >
            {customEditorOpen ? 'Close Editor' : 'Add Custom Emote'}
          </button>
        </div>
        <p className="text-[11px] text-white/40">
          Custom codes override external emotes with the same name.
        </p>

        {customEditorOpen && (
          <div className="space-y-2">
            <SettingsInput
              value={draftCode}
              onChange={(e) => setDraftCode(e.target.value)}
              aria-label="Emote code"
              label="Code"
              className="w-full"
            />
            <SettingsInput
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              aria-label="Emote image URL"
              label="Image URL"
              className="w-full"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => onFilePicked(e.target.files?.[0])}
            />
            {draftError && <p role="alert" className="text-xs text-red-400">{draftError}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                className="flex-1 rounded bg-white/10 px-3 py-1.5 text-[12px] text-white hover:bg-white/20"
                onClick={() => fileInputRef.current?.click()}
              >
                Upload Image
              </button>
              <button
                type="button"
                className="flex-1 rounded bg-purple-600 px-3 py-1.5 text-[12px] text-white hover:bg-purple-500 disabled:opacity-40"
                disabled={!draftCode.trim() || !draftUrl.trim()}
                onClick={() => addCustomEmote(draftUrl)}
              >
                Add Emote
              </button>
            </div>
          </div>
        )}

        {customEmotes.length > 0 && (
          <ul className="space-y-2">
            {customEmotes.map((emote, i) => (
              <li key={`${emote.code}-${i}`} className="flex items-center gap-2 rounded bg-black/20 px-2 py-1">
                <img src={emote.url} alt="" className="h-6 w-6 object-contain" />
                <span className="flex-1 truncate text-[12px] text-white/80">{emote.code}</span>
                <button
                  type="button"
                  aria-label={`Remove ${emote.code}`}
                  className="rounded px-2 py-0.5 text-[12px] text-red-400 hover:bg-red-400/10"
                  onClick={() => removeCustomEmote(i)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

export default EmotesSection;
