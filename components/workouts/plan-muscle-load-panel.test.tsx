// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe,it,expect,vi,beforeEach } from 'vitest';
const api=vi.hoisted(()=>({getLibraryPlanMappings:vi.fn()}));
vi.mock('@/services/activity-catalog/client',()=>api);
vi.mock('@/components/train/muscle-heat-map/muscle-heat-map',()=>({MuscleHeatMap:({state,analysis}:{state:string;analysis?:{coverage?:{includedItemCount:number}}})=><div data-state={state} data-included={analysis?.coverage?.includedItemCount}/> }));
import { PlanMuscleLoadPanel } from './plan-muscle-load-panel';
const id='11111111-1111-4111-a111-111111111111',timed='22222222-2222-4222-a222-222222222222';
const day={id:'day',dayName:'Mixed',exercises:[{source_workout_id:id,sets:3,reps:'10',activity_kind:'strength'},{source_workout_id:timed,sets:1,duration_seconds:60,activity_kind:'mobility'}]};
const mapping={targetId:id,targetType:'custom_exercise',mappingSetId:'mapping',mappingVersion:1,schemaVersion:'exercise_muscle_mapping_v2',checksum:'a'.repeat(64),entries:[{muscleId:'deltoid.lateral',role:'primary',contribution:1,sideScope:'bilateral',sortOrder:1}]};
describe('planned muscle load recovery and duration separation',()=>{
 beforeEach(()=>{(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;api.getLibraryPlanMappings.mockReset();});
 it('requests only resistance IDs, exposes retry after failure, restores exact mapping',async()=>{
 api.getLibraryPlanMappings.mockRejectedValueOnce(new Error('temporary catalog error')).mockResolvedValueOnce({mappings:{[id]:mapping}});
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 try{await act(async()=>root.render(<PlanMuscleLoadPanel days={[day]} defaultScope='entire_plan' variant='review' language='en'/>));
 expect(api.getLibraryPlanMappings).toHaveBeenLastCalledWith([id],expect.objectContaining({signal:expect.any(AbortSignal)}));
 expect(host.querySelector('[data-state=unavailable]')).toBeTruthy();
 const retry=Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Retry muscle analysis');expect(retry).toBeTruthy();
 await act(async()=>retry!.click());
 expect(host.querySelector('[data-state=ready][data-included="1"]')).toBeTruthy();
 expect(host.textContent).toContain('1 of 1 exercises mapped');
 }finally{await act(async()=>root.unmount());host.remove();}
 });
});
