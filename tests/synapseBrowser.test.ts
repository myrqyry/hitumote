// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';
import {bindSynapseLight,parseSynapseBrowserFrame,SYNAPSE_BROWSER_EVENT} from '../utils/synapseBrowser';
const sample=(timestamp=10000)=>({version:1,timestamp,audience:{timestamp:timestamp-100,level:.75,participants:12},music:{timestamp:timestamp-10,levels:[1,0,0,0,0,0,0,0]}});
describe('native browser link',()=>{
 afterEach(()=>{vi.useRealTimers();document.body.replaceChildren();});
 it('rejects unbounded, malformed and future data',()=>{
  const frame=sample();
  expect(parseSynapseBrowserFrame(frame,10000)).toEqual(frame);
  for(const bad of [{...frame,version:2},{...frame,timestamp:10001},{...frame,audience:{...frame.audience,level:2}},{...frame,music:{...frame.music,levels:[1]}},{...frame,music:{...frame.music,levels:[1,0,0,0,0,0,NaN,0]}},{...frame,audience:{...frame.audience,participants:257}}])
   expect(parseSynapseBrowserFrame(bad,10000)).toBeNull();
 });
 it('uses independent original ages, ignores late packets and expires to unchanged presentation',()=>{
  vi.useFakeTimers();vi.setSystemTime(10000);
  const root=document.createElement('div');document.body.append(root);
  const statuses:string[]=[];
  const dispose=bindSynapseLight(root,window,state=>statuses.push(state));
  const send=(detail:unknown)=>window.dispatchEvent(new CustomEvent(SYNAPSE_BROWSER_EVENT,{detail}));
  expect(root.dataset.synapseStatus).toBe('waiting');
  send(sample());
  expect(root.dataset.synapseStatus).toBe('live');
  const complete=root.style.getPropertyValue('--synapse-light');
  expect(complete).toContain('drop-shadow');
  vi.advanceTimersByTime(91);
  expect(root.style.getPropertyValue('--synapse-light')).not.toBe(complete);
  send(sample(9999)); // out of order cannot refresh either lane
  vi.advanceTimersByTime(560);
  expect(root.dataset.synapseStatus).toBe('linked');
  expect(root.style.getPropertyValue('--synapse-light')).toBe('');
  vi.advanceTimersByTime(349);
  expect(root.dataset.synapseStatus).toBe('waiting');
  send(sample(Date.now()));
  expect(root.dataset.synapseStatus).toBe('live');
  dispose();
  expect(root.dataset.synapseStatus).toBeUndefined();
  expect(root.style.getPropertyValue('--synapse-light')).toBe('');
  send(sample(Date.now()));
  expect(root.dataset.synapseStatus).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  expect(statuses).toContain('linked');
 });
 it('accepts idle zero levels without a visual effect',()=>{
  vi.useFakeTimers();vi.setSystemTime(10000);
  const root=document.createElement('div');
  const dispose=bindSynapseLight(root,window);
  const frame=sample();frame.audience.level=0;frame.music.levels.fill(0);
  window.dispatchEvent(new CustomEvent(SYNAPSE_BROWSER_EVENT,{detail:frame}));
  expect(root.dataset.synapseStatus).toBe('live');
  expect(root.dataset.synapseEffect).toBeUndefined();
  dispose();
 });
});
