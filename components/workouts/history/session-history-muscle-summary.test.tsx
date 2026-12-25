// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { it,expect,vi } from 'vitest';
import { calculateAdvancedExposure } from '@/lib/train/muscle-intelligence/advanced-exposure';
const api=vi.hoisted(()=>({getWorkoutHistoryTrainingFocus:vi.fn()}));
vi.mock('@/services/workouts/history/training-focus-client',()=>api);
vi.mock('@/lib/i18n/train',()=>({useTrainTranslation:()=>({language:'en',tr:(key:string)=>key})}));
vi.mock('@/components/train/muscle-heat-map/muscle-heat-map',()=>({MuscleHeatMap:({state}:{state:string})=><div data-state={state}/> }));
import { SessionHistoryMuscleSummary } from './session-history-muscle-summary';
it('shows a real fetch failure and restores completed heat after retry, without exposing a prior session',async()=>{
 (globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 const analysis=calculateAdvancedExposure({scope:'single_session',items:[{itemId:'row',qualifyingSets:3,mapping:{targetType:'global_exercise',targetId:'exercise',mappingSetId:'set',mappingVersion:1,schemaVersion:'exercise_muscle_mapping_v2',checksum:'a'.repeat(64),entries:[{muscleId:'latissimus.middle',role:'primary',contribution:1,sideScope:'bilateral',sortOrder:1}]}}]});
 api.getWorkoutHistoryTrainingFocus.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({snapshotSchemaVersion:'workout_session_muscle_snapshot_v2',effectiveCompleteness:'complete',analysis});
 const host=document.createElement('div');document.body.appendChild(host);const root=createRoot(host);
 try{await act(async()=>root.render(<SessionHistoryMuscleSummary sessionId='session' accessToken='token'/>));const retry=Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Retry muscle analysis');expect(retry).toBeTruthy();await act(async()=>retry!.click());expect(host.querySelector('[data-state=ready]')).toBeTruthy();expect(api.getWorkoutHistoryTrainingFocus).toHaveBeenLastCalledWith('session',expect.objectContaining({accessToken:'token'}));}finally{await act(async()=>root.unmount());host.remove();}
});
