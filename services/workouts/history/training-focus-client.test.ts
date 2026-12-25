import { beforeEach,afterEach,describe,it,expect,vi } from 'vitest';
const auth=vi.hoisted(()=>({getSession:vi.fn()}));
vi.mock('@/lib/supabase/client',()=>({supabase:{auth:{getSession:auth.getSession}}}));
vi.mock('@/lib/env',()=>({env:{useMockAuth:false}}));
import { getWorkoutHistoryTrainingFocus } from './training-focus-client';
describe('history heatmap authenticated transport',()=>{
 beforeEach(()=>{ vi.stubGlobal('fetch',vi.fn());auth.getSession.mockReset(); });
 afterEach(()=>vi.unstubAllGlobals());
 it('never sends an anonymous request and supports a refreshed session',async()=>{
  auth.getSession.mockResolvedValueOnce({data:{session:null},error:null});
  await expect(getWorkoutHistoryTrainingFocus('history-1')).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  auth.getSession.mockResolvedValueOnce({data:{session:{access_token:'fresh-token'}},error:null});
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({snapshotId:'s',effectiveCompleteness:'complete',analysis:null}),{status:200}));
  await expect(getWorkoutHistoryTrainingFocus('history-1')).resolves.toMatchObject({snapshotId:'s'});
  expect(fetch).toHaveBeenCalledWith('/api/workouts/sessions/history-1/muscle-analysis?mode=completed',expect.objectContaining({headers:expect.objectContaining({Authorization:'Bearer fresh-token'})}));
 });
});
