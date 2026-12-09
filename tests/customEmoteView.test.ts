import {describe,expect,it} from 'vitest';
import {createCustomEmoteView} from '../services/chat/customEmoteView';
import type {CustomEmote,EmoteSet} from '../types';

const base:EmoteSet={
  Same:{code:'Same',id:'provider',provider:'7tv',url:'https://example.com/provider.webp',zeroWidth:false},
  Other:{code:'Other',id:'native',provider:'ffz',url:'https://example.com/other.webp',zeroWidth:false},
};

describe('custom emote overlay view',()=>{
  it('keeps the same object for unchanged settings, and updates only when custom codes or URLs change',()=>{
    const custom:CustomEmote[]=[{code:'Mine',url:'https://example.com/mine.webp'}];
    const view=createCustomEmoteView(base,()=>custom);
    const first=view.current();
    expect(first.Mine).toMatchObject({provider:'custom'});
    expect(view.current()).toBe(first);
    expect(first.Other).toBe(base.Other);
    custom[0]!.url='https://example.com/updated.webp';
    const next=view.current();
    expect(next).not.toBe(first);
    expect(next.Mine.url).toBe('https://example.com/updated.webp');
    expect(view.current()).toBe(next);
  });
  it('restores provider collisions after custom removal and retains the new provider on refresh',()=>{
    let custom:CustomEmote[]=[{code:'Same',url:'https://example.com/override.webp'}];
    const view=createCustomEmoteView(base,()=>custom);
    expect(view.current().Same.provider).toBe('custom');
    custom=[];
    expect(view.current().Same).toBe(base.Same);
    const newer:EmoteSet={Same:{...base.Same,id:'provider-new'}};
    view.replaceProviderEmotes(newer);
    expect(view.current().Same).toBe(newer.Same);
    custom=[{code:'New',url:'https://example.com/new.webp'}];
    expect(view.current().New.provider).toBe('custom');
    expect(view.current().Same).toBe(newer.Same);
  });
});
