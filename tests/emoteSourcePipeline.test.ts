import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { extractNormalizedEmoteSegments } from '../services/chat/emoteSegments';
import { normalizeTwitchMessage } from '../services/chat/twitchMessageAdapter';
import { normalizeKickSocketMessage } from '../services/chat/kickMessageAdapter';
import { clusterSegments } from '../services/chat/clusterSegments';
import { buildCustomEmoteSet } from '../services/emoteService';
import { makeClusterKey } from '../components/hooks/useParticleSpawner';
import type { Emote, EmoteSet, NormalizedChatMessage, QueuedEmoteCluster } from '../types';

function emote(code:string,provider:Emote['provider'],zeroWidth=false):Emote {
  return {code,id:provider+':'+code,url:'https://cdn.example/'+provider+'/'+code+'.png',provider,zeroWidth};
}
const thirdParty: EmoteSet = {
  Seven:emote('Seven','7tv'),
  OVERLAY:emote('OVERLAY','7tv',true),
  Bee:emote('Bee','bttv'),
  Fox:emote('Fox','ffz'),
  SAME:emote('SAME','ffz'),
};
function clusters(message:NormalizedChatMessage, set=thirdParty):QueuedEmoteCluster[] {
  const found:QueuedEmoteCluster[] = [];
  clusterSegments(extractNormalizedEmoteSegments(message,set),
    {current:{...DEFAULT_SETTINGS,maxDuplicateEmotes:2}},
    cluster=>found.push(cluster),undefined,message);
  return found;
}
function kickMessage(text:string,emoteRanges:Record<string,string[]>={}):NormalizedChatMessage {
  const envelope = {
    event:'App\\Events\\ChatMessageEvent',
    data:JSON.stringify({
      id:'message-1',content:text,chatroom_id:99,emote_ranges:emoteRanges,
      sender:{id:42,username:'viewer',identity:{badges:[]}},
    }),
  };
  const normalized=normalizeKickSocketMessage('mychannel',JSON.stringify(envelope));
  if(!normalized)throw new Error('Kick fixture did not normalize');
  return normalized;
}
function twitchMessage(text:string,emoteRanges:Record<string,string[]>={}):NormalizedChatMessage {
  return normalizeTwitchMessage('#mychannel',
    {username:'viewer','display-name':'Viewer',emotes:emoteRanges},text);
}
describe('same emote parsing/clustering pipeline across providers',()=>{
  it.each([['twitch',twitchMessage],['kick',kickMessage]] as const)(
    '%s passes 7TV, BTTV, FFZ, and custom assets through the same cluster contract',
    (_platform,normalized)=>{
      const custom=buildCustomEmoteSet([{code:'Custom',url:'https://cdn.example/custom.png'}]);
      const input=normalized('Seven OVERLAY Bee Fox Custom');
      const seen=clusters(input,{...thirdParty,...custom});
      expect(seen.map(c=>[c.base.provider,c.base.code,c.overlays.map(x=>x.provider)]))
        .toEqual([
          ['7tv','Seven',['7tv']],
          ['bttv','Bee',[]],
          ['ffz','Fox',[]],
          ['custom','Custom',[]],
        ]);
      expect(seen.every(c=>c.source?.platform===_platform)).toBe(true);
      expect(seen.every(c=>c.source?.channel==='mychannel')).toBe(true);
    },
  );
  it('native Twitch and Kick ranges outrank custom/third-party text collisions',()=>{
    const conflicting={...thirdParty,
      ...buildCustomEmoteSet([{code:'SAME',url:'https://cdn.example/custom.png'}])};
    const twitch=clusters(twitchMessage('SAME',{'25':['0-3']}),conflicting);
    const kick=clusters(kickMessage('SAME',{'991':['0-3']}),conflicting);
    expect(twitch[0]?.base).toMatchObject({
      provider:'twitch',id:'25',
      url:'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/3.0',
    });
    expect(kick[0]?.base).toMatchObject({
      provider:'kick',id:'991',url:'https://files.kick.com/emotes/991/fullsize',
    });
    expect(clusters(twitchMessage('SAME'),conflicting)[0]?.base.provider).toBe('custom');
    expect(clusters(kickMessage('SAME'),conflicting)[0]?.base.provider).toBe('custom');
  });
  it('different Kick native IDs with identical displayed codes retain distinct images',()=>{
    const found=clusters(kickMessage('SAME SAME',{'991':['0-3'],'992':['5-8']}));
    expect(found.map(c=>c.base.id)).toEqual(['991','992']);
    expect(found.map(c=>c.base.url)).toEqual([
      'https://files.kick.com/emotes/991/fullsize',
      'https://files.kick.com/emotes/992/fullsize',
    ]);
  });
  it('per-message duplicate caps and zero-width grouping apply equally',()=>{
    for(const normalize of [twitchMessage,kickMessage]) {
      const parsed=clusters(normalize('Seven OVERLAY Seven OVERLAY Seven OVERLAY'));
      expect(parsed).toHaveLength(2);
      expect(parsed[0]?.overlays).toHaveLength(1);
      expect(parsed[1]?.overlays).toHaveLength(1);
      expect(makeClusterKey(parsed[0]!)).toBe(makeClusterKey(parsed[1]!));
    }
  });
  it('does not collapse different emote providers that happen to reuse the same ID',()=>{
    const sameId = (provider:'7tv'|'bttv')=>({
      code:provider, id:'123',url:'https://cdn.example/'+provider+'.png',
      zeroWidth:false,provider,
    });
    const segments=[
      {text:'seven',isEmote:true,emote:sameId('7tv')},
      {text:'bee',isEmote:true,emote:sameId('bttv')},
      {text:'seven',isEmote:true,emote:sameId('7tv')},
    ];
    const result: QueuedEmoteCluster[]=[];
    clusterSegments(segments,{current:{...DEFAULT_SETTINGS,maxDuplicateEmotes:1}},
      item=>result.push(item));
    expect(result.map(c=>c.base.provider)).toEqual(['7tv','bttv']);
  });

  it('provider labels do not change downstream material-cache identity for identical assets',()=>{
    const base = emote('Shared','7tv');
    const a: QueuedEmoteCluster = {id:'one',base,overlays:[]};
    const b: QueuedEmoteCluster = {id:'two',base:{...base,provider:'bttv' as const},overlays:[]};
    // Source-based privileges still contribute to the real processing signature.
    expect(makeClusterKey(a,'settings=same')).toBe(makeClusterKey(b,'settings=same'));
    expect(makeClusterKey(a,'quant=8')).not.toBe(makeClusterKey(b,'quant=16'));
  });
});
