import type {CustomEmote,EmoteSet} from '../../types';
import {buildCustomEmoteSet} from '../emoteService';

/** Provider assets remain authoritative when a custom code is removed.
 * This never scans the much larger provider emote map on message arrival.
 */
export function createCustomEmoteView(
  initialProviderEmotes:EmoteSet,
  customEmotes:()=>readonly CustomEmote[]|undefined,
) {
  let providerEmotes=initialProviderEmotes;
  let lastKey:string|undefined;
  let currentSet:EmoteSet=initialProviderEmotes;
  let invalidated=true;
  function current():EmoteSet {
    // Capture edits to existing entries as well as immutable array replacements.
    const custom=customEmotes()??[];
    const key=JSON.stringify(custom.map(({code,url})=>[code,url]));
    if(invalidated||key!==lastKey){
      currentSet={...providerEmotes,...buildCustomEmoteSet([...custom])};
      lastKey=key;
      invalidated=false;
    }
    return currentSet;
  }
  return {
    current,
    replaceProviderEmotes(next:EmoteSet){
      providerEmotes=next;
      invalidated=true;
    },
  };
}
