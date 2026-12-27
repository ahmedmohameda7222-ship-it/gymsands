"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useTrainTranslation } from "@/lib/i18n/train";
import { addDays, todayIso } from "@/lib/date-utils";
import { PROGRAM_BLOCKS, normalizeProgramPhases, type ProgramBlock } from "@/lib/workouts/program-phases";
import { WORKOUT_WEEKDAYS } from "@/lib/workouts/weekday";
import { mutateWorkoutProgram } from "@/services/workouts/program-phases/client";
import { searchLibraryDomainActivities } from "@/services/activity-catalog/client";
import { toCatalogLocale } from "@/lib/activity-catalog/catalog-locale";
import type { LibraryActivity } from "@/lib/activity-catalog/library-types";
import { getWorkoutPlanById } from "@/services/database/workout-plan-loader";
import { supabase } from "@/lib/supabase/client";
import type { UserWorkoutPlan, WorkoutProgramPhase } from "@/types";

const copy={
 en:{phases:"Training phases",weekly:"Repeating week",name:"Program name",phaseName:"Phase name",dayName:"Training day name",start:"Start date",activate:"Activate immediately",phase:"Phase",weeks:"Weeks",min:"Min. minutes",max:"Max. minutes",rir:"Target RIR",recovery:"Require recovery approval",day:"Training day",weekday:"Weekday",activity:"Activity",addDay:"Add day",addPhase:"Add phase",remove:"Remove",addActivity:"Find activity",search:"Search library",sets:"Sets",reps:"Reps",rest:"Rest (s)",duration:"Duration (s)",save:"Save program",edit:"Edit phase",pending:"Awaiting recovery",approved:"Approved",sessions:"Planned sessions",scheduled:"Scheduled",completed:"Completed",skipped:"Skipped",postpone:"Postpone",approve:"Approve progression",confirm:"I have reviewed recovery and confirm this transition.",noResults:"No matching activities",select:"Select",cancel:"Cancel",saving:"Saving…",nextDate:"New phase start",error:"Could not save. Review the error and retry.",startWorkout:"Start workout",loadError:"Schedule unavailable",fixedWeeks:"Phase duration is fixed after creation.",history:"Started phases cannot be edited.",goal:"Goal",description:"Description",focus:"Focus",notes:"Notes",weight:"Weight",tempo:"Tempo"},
 de:{phases:"Trainingsphasen",weekly:"Wiederkehrende Woche",name:"Programmname",phaseName:"Phasenname",dayName:"Name des Trainingstags",start:"Startdatum",activate:"Sofort aktivieren",phase:"Phase",weeks:"Wochen",min:"Min. Minuten",max:"Max. Minuten",rir:"Ziel-RIR",recovery:"Erholungsfreigabe erforderlich",day:"Trainingstag",weekday:"Wochentag",activity:"Aktivität",addDay:"Tag hinzufügen",addPhase:"Phase hinzufügen",remove:"Entfernen",addActivity:"Aktivität suchen",search:"Bibliothek durchsuchen",sets:"Sätze",reps:"Wdh.",rest:"Pause (s)",duration:"Dauer (s)",save:"Programm speichern",edit:"Phase bearbeiten",pending:"Erholungsfreigabe ausstehend",approved:"Freigegeben",sessions:"Geplante Einheiten",scheduled:"Terminiert",completed:"Abgeschlossen",skipped:"Übersprungen",postpone:"Verschieben",approve:"Fortschritt freigeben",confirm:"Ich habe die Erholung geprüft und bestätige den Wechsel.",noResults:"Keine passenden Aktivitäten",select:"Auswählen",cancel:"Abbrechen",saving:"Speichern…",nextDate:"Neuer Phasenbeginn",error:"Speichern fehlgeschlagen.",startWorkout:"Training starten",loadError:"Zeitplan nicht verfügbar",fixedWeeks:"Die Phasendauer ist nach Erstellung festgelegt.",history:"Begonnene Phasen sind unveränderlich.",goal:"Ziel",description:"Beschreibung",focus:"Fokus",notes:"Notizen",weight:"Gewicht",tempo:"Tempo"},
 ar:{phases:"مراحل التدريب",weekly:"أسبوع متكرر",name:"اسم البرنامج",phaseName:"اسم المرحلة",dayName:"اسم يوم التدريب",start:"تاريخ البداية",activate:"تفعيل فورًا",phase:"مرحلة",weeks:"أسابيع",min:"أقل مدة بالدقائق",max:"أقصى مدة بالدقائق",rir:"التكرارات المتبقية المستهدفة",recovery:"تتطلب موافقة بعد تقييم التعافي",day:"يوم التدريب",weekday:"اليوم",activity:"نشاط",addDay:"إضافة يوم",addPhase:"إضافة مرحلة",remove:"حذف",addActivity:"البحث عن نشاط",search:"البحث في المكتبة",sets:"مجموعات",reps:"تكرارات",rest:"راحة (ث)",duration:"مدة (ث)",save:"حفظ البرنامج",edit:"تعديل المرحلة",pending:"بانتظار تقييم التعافي",approved:"تمت الموافقة",sessions:"الحصص المخططة",scheduled:"المجدولة",completed:"المكتملة",skipped:"المتخطاة",postpone:"تأجيل",approve:"الموافقة على التقدم",confirm:"راجعت التعافي وأوافق على هذا الانتقال.",noResults:"لا توجد أنشطة مطابقة",select:"اختيار",cancel:"إلغاء",saving:"جارٍ الحفظ…",nextDate:"بداية المرحلة الجديدة",error:"تعذر الحفظ. راجع الخطأ وحاول مجددًا.",startWorkout:"ابدأ التمرين",loadError:"الجدول غير متاح",fixedWeeks:"مدة المرحلة ثابتة بعد الإنشاء.",history:"لا يمكن تعديل المراحل التي بدأت.",goal:"الهدف",description:"الوصف",focus:"التركيز",notes:"ملاحظات",weight:"الوزن",tempo:"الإيقاع"}
};
const blocks={en:["Warm-up","Mobility","Strength","Cardio","Cooldown","Stretching"],de:["Aufwärmen","Mobilität","Kraft","Cardio","Abkühlen","Dehnen"],ar:["الإحماء","الحركة والمرونة","القوة","الكارديو","التهدئة","الإطالة"]};
type Activity={exercise_id:string;exercise_name:string;sets:number;reps:string;rest_seconds:number;target_rir?:number;duration_seconds?:number;weight?:string;tempo?:string;notes?:string;block:ProgramBlock};
type Day={id?:string;day_name:string;weekday:string;session_duration_minutes?:number;focus?:string;notes?:string;activities:Activity[]};
type Phase={name:string;duration_weeks:number;min_session_duration_minutes?:number;max_session_duration_minutes?:number;target_rir?:number;requires_recovery_approval:boolean;days:Day[]};
const initialPhase=(later=false):Phase=>({name:"",duration_weeks:2,min_session_duration_minutes:60,max_session_duration_minutes:75,target_rir:4,requires_recovery_approval:later,days:[{day_name:"",weekday:"Monday",activities:[]}]});
function phaseFromPlan(plan:UserWorkoutPlan,p:WorkoutProgramPhase):Phase{
 return {name:p.name,duration_weeks:p.duration_weeks,min_session_duration_minutes:p.min_session_duration_minutes??undefined,max_session_duration_minutes:p.max_session_duration_minutes??undefined,target_rir:p.target_rir??undefined,requires_recovery_approval:p.requires_recovery_approval,days:plan.days.filter(d=>d.program_phase_id===p.id).sort((a,b)=>(a.phase_day_number??a.day_number)-(b.phase_day_number??b.day_number)).map(d=>({id:d.id,day_name:d.day_name,weekday:d.weekday??"Monday",session_duration_minutes:d.session_duration_minutes??undefined,focus:d.focus??undefined,notes:d.notes??undefined,activities:d.exercises.map(e=>({exercise_id:e.source_workout_id??e.workout_id??"",exercise_name:e.exercise_name,sets:e.sets??1,reps:e.reps??"1",rest_seconds:e.rest_seconds??0,target_rir:e.target_rir??undefined,duration_seconds:e.duration_seconds??undefined,notes:e.notes??undefined,weight:(e as typeof e&{weight?:string}).weight??undefined,tempo:(e as typeof e&{tempo?:string}).tempo??undefined,block:((e.activity_kind==="strength"?"exercises":e.activity_kind)??"exercises") as ProgramBlock}))}))};
}
function payloadPhase(p:Phase,i:number){return {name:p.name,duration_weeks:p.duration_weeks,min_session_duration_minutes:p.min_session_duration_minutes,max_session_duration_minutes:p.max_session_duration_minutes,target_rir:p.target_rir,requires_recovery_approval:p.requires_recovery_approval,phase_number:i+1,days:p.days.map((d,j)=>({day_name:d.day_name,weekday:d.weekday,session_duration_minutes:d.session_duration_minutes,focus:d.focus,notes:d.notes,day_number:j+1,...Object.fromEntries(PROGRAM_BLOCKS.map(b=>[b,d.activities.filter(a=>a.block===b).map(({block:_,...a})=>a)]))}))};}

export function PhasedWorkoutProgramEditor({plan,phase,dayId,onSaved}:{plan?:UserWorkoutPlan;phase?:WorkoutProgramPhase;dayId?:string | null;onSaved:()=>void}){
 const {language,dir,locale}=useTrainTranslation(), t=copy[language];
 const [phases,setPhases]=useState<Phase[]>(()=>plan&&phase?[phaseFromPlan(plan,phase)]:[initialPhase()]);
 useEffect(() => {
  if (dayId) document.getElementById(`phase-editor-day-${dayId}`)?.focus();
 }, [dayId]);
 const [name,setName]=useState(plan?.name??"");const [goal,setGoal]=useState(plan?.goal??"");const [description,setDescription]=useState(plan?.description??"");
 const [start,setStart]=useState(phase?.start_date??todayIso());const [activate,setActivate]=useState(false);
 const [picker,setPicker]=useState<{p:number;d:number;block:ProgramBlock}|null>(null);const [query,setQuery]=useState("");const [results,setResults]=useState<LibraryActivity[]>([]);const [searching,setSearching]=useState(false);const [searched,setSearched]=useState(false);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const searchGeneration=useRef(0);const saving=useRef(false);const requestKey=useRef<string|null>(null);
 function change(p:number,mutate:(phase:Phase)=>void){setPhases(current=>{const next=structuredClone(current);mutate(next[p]);return next;});}
 function openPicker(p:number,d:number){searchGeneration.current++;setPicker({p,d,block:"exercises"});setQuery("");setResults([]);setSearched(false);}
 async function search(){if(!picker||!query.trim())return;const generation=++searchGeneration.current;setSearching(true);setError("");try{const domain=picker.block==="exercises"?"strength":picker.block==="cardio"?"cardio_conditioning":"mobility";const result=await searchLibraryDomainActivities({domain,query:query.trim(),locale:toCatalogLocale(language),limit:12});if(generation===searchGeneration.current){setResults(result.data);setSearched(true);}}catch(e){if(generation===searchGeneration.current)setError(e instanceof Error?e.message:t.error);}finally{if(generation===searchGeneration.current)setSearching(false);}}
 async function save(){if(saving.current)return;saving.current=true;setBusy(true);setError("");try{
  const raw={name,goal,description,start_date:start,activate,locale:language,phases:phases.map(payloadPhase)};
  if(plan&&phase){normalizeProgramPhases({...raw,phases:[{...raw.phases[0],requires_recovery_approval:false}]});await mutateWorkoutProgram({operation:"edit",plan_id:plan.id,phase_id:phase.id,expected_updated_at:plan.updated_at,start_date:start,locale:language,phase:raw.phases[0]});}
  else {normalizeProgramPhases(raw);requestKey.current??=crypto.randomUUID();await mutateWorkoutProgram({operation:"create",...raw,idempotency_key:requestKey.current});}onSaved();
 }catch(e){setError(e instanceof Error?e.message:t.error);}finally{setBusy(false);saving.current=false;}}
 const number=(label:string,value:number|undefined,onChange:(n:number|undefined)=>void,min=0,max=1440,disabled=false)=><label className="space-y-1 text-sm">{label}<Input type="number" min={min} max={max} value={value??""} disabled={disabled||busy} onChange={e=>onChange(e.target.value===""?undefined:Number(e.target.value))}/></label>;
 return <div dir={dir} className="space-y-4">
  {!phase&&<Card><CardContent className="grid gap-3 p-4 sm:grid-cols-2"><label className="space-y-1 text-sm">{t.name}<Input value={name} onChange={e=>setName(e.target.value)}/></label><label className="space-y-1 text-sm">{t.start}<Input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="space-y-1 text-sm">{t.goal}<Input value={goal} onChange={e=>setGoal(e.target.value)}/></label><label className="space-y-1 text-sm">{t.description}<Input value={description} onChange={e=>setDescription(e.target.value)}/></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={activate} onChange={e=>setActivate(e.target.checked)}/>{t.activate}</label></CardContent></Card>}
  {phases.map((p,pi)=><Card key={pi}><CardContent className="space-y-4 p-4">
   <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">{t.phase} {phase?.phase_number??pi+1}</h2>{!phase&&phases.length>1&&<Button variant="ghost" onClick={()=>setPhases(old=>old.filter((_,i)=>i!==pi).map((p,i)=>i===0?{...p,requires_recovery_approval:false}:p))}>{t.remove}</Button>}</div>
   <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><label className="col-span-2 space-y-1 text-sm">{t.phaseName}<Input value={p.name} onChange={e=>change(pi,p=>p.name=e.target.value)}/></label>{number(t.weeks,p.duration_weeks,n=>change(pi,p=>p.duration_weeks=n??0),1,104)}{number(t.rir,p.target_rir,n=>change(pi,p=>p.target_rir=n),0,20)}{number(t.min,p.min_session_duration_minutes,n=>change(pi,p=>p.min_session_duration_minutes=n),1)}{number(t.max,p.max_session_duration_minutes,n=>change(pi,p=>p.max_session_duration_minutes=n),1)}</div>

   {!phase&&pi>0&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.requires_recovery_approval} onChange={e=>change(pi,p=>p.requires_recovery_approval=e.target.checked)}/>{t.recovery}</label>}
   {p.days.map((d,di)=><section key={di} id={d.id ? `phase-editor-day-${d.id}` : undefined} tabIndex={d.id ? -1 : undefined} aria-label={d.day_name || `${t.day} ${di+1}`} className="space-y-3 rounded-xl border p-3 focus:ring-2 focus:ring-ring"><div className="flex items-center justify-between"><h3 className="font-semibold">{t.day} {di+1}</h3>{p.days.length>1&&<Button variant="ghost" onClick={()=>change(pi,p=>{p.days.splice(di,1);})}>{t.remove}</Button>}</div>
    <div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-sm">{t.dayName}<Input value={d.day_name} onChange={e=>change(pi,p=>p.days[di].day_name=e.target.value)}/></label><label className="space-y-1 text-sm">{t.weekday}<select className="block min-h-11 w-full rounded-md border bg-background px-2" value={d.weekday} onChange={e=>change(pi,p=>p.days[di].weekday=e.target.value)}>{WORKOUT_WEEKDAYS.map((day,i)=><option key={day} value={day}>{new Intl.DateTimeFormat(locale,{weekday:"long"}).format(new Date(2024,0,7+i))}</option>)}</select></label>{number(t.max,d.session_duration_minutes,n=>change(pi,p=>p.days[di].session_duration_minutes=n),1)}<label className="space-y-1 text-sm">{t.focus}<Input value={d.focus??""} onChange={e=>change(pi,p=>p.days[di].focus=e.target.value)}/></label><label className="col-span-2 space-y-1 text-sm">{t.notes}<Input value={d.notes??""} onChange={e=>change(pi,p=>p.days[di].notes=e.target.value)}/></label></div>
    {d.activities.map((a,ai)=><div key={ai} className="space-y-2 border-t pt-3"><div className="flex justify-between gap-2"><span className="font-medium">{a.exercise_name} <span className="text-xs text-muted-foreground">{blocks[language][PROGRAM_BLOCKS.indexOf(a.block)]}</span></span><Button variant="ghost" onClick={()=>change(pi,p=>{p.days[di].activities.splice(ai,1);})}>{t.remove}</Button></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{number(t.sets,a.sets,n=>change(pi,p=>p.days[di].activities[ai].sets=n??0),1,50)}{a.duration_seconds==null&&<label className="space-y-1 text-sm">{t.reps}<Input value={a.reps} onChange={e=>change(pi,p=>p.days[di].activities[ai].reps=e.target.value)}/></label>}{number(t.rest,a.rest_seconds,n=>change(pi,p=>p.days[di].activities[ai].rest_seconds=n??0),0,86400)}{number(t.rir,a.target_rir,n=>change(pi,p=>p.days[di].activities[ai].target_rir=n),0,20)}{number(t.duration,a.duration_seconds,n=>change(pi,p=>p.days[di].activities[ai].duration_seconds=n),1,86400)}{(["weight","tempo","notes"] as const).map(field=><label key={field} className="space-y-1 text-sm">{t[field]}<Input value={a[field]??""} onChange={e=>change(pi,p=>p.days[di].activities[ai][field]=e.target.value)}/></label>)}</div></div>)}
    <Button variant="outline" type="button" onClick={()=>openPicker(pi,di)}>{t.addActivity}</Button>
    {picker?.p===pi&&picker.d===di&&<div className="space-y-2 rounded-lg bg-muted/40 p-3"><label className="text-sm">{t.activity}<select className="block min-h-11 w-full rounded-md border bg-background" value={picker.block} onChange={e=>{searchGeneration.current++;setPicker({...picker,block:e.target.value as ProgramBlock});setResults([]);setSearched(false);setSearching(false);}}>{PROGRAM_BLOCKS.map((b,i)=><option key={b} value={b}>{blocks[language][i]}</option>)}</select></label><div className="flex gap-2"><Input aria-label={t.search} value={query} onChange={e=>setQuery(e.target.value)}/><Button disabled={searching} onClick={()=>void search()}>{t.search}</Button></div>{results.map(a=><Button className="w-full justify-start whitespace-normal" variant="outline" key={a.id} onClick={()=>{change(pi,p=>{p.days[di].activities.push({exercise_id:a.id,exercise_name:a.name,sets:picker.block==="exercises"?3:1,reps:picker.block==="exercises"?"8–12":"1",rest_seconds:picker.block==="exercises"?75:0,block:picker.block});});setPicker(null);}}>{a.name}</Button>)}{searched&&!results.length&&<p>{t.noResults}</p>}<Button variant="ghost" onClick={()=>{searchGeneration.current++;setPicker(null);setSearching(false);}}>{t.cancel}</Button></div>}
   </section>)}
   {p.days.length<7&&<Button variant="outline" onClick={()=>change(pi,p=>p.days.push({day_name:"",weekday:WORKOUT_WEEKDAYS.find(w=>!p.days.some(d=>d.weekday===w))??"Monday",activities:[]}))}>{t.addDay}</Button>}
  </CardContent></Card>)}
  {!phase&&phases.length<16&&<Button variant="outline" onClick={()=>setPhases(p=>[...p,initialPhase(true)])}>{t.addPhase}</Button>}
  <p className="text-sm text-muted-foreground">{t.sessions}: {phases.reduce((count,p)=>count+p.duration_weeks*p.days.length,0)}</p>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  <Button disabled={busy} onClick={()=>void save()}>{busy?t.saving:t.save}</Button>
 </div>;
}

type ScheduledRow={id:string;program_phase_id:string;plan_day_id:string;scheduled_date:string;status:string};
export function PhasedWorkoutProgramDetail({plan,onUpdated}:{plan:UserWorkoutPlan;onUpdated:(plan:UserWorkoutPlan)=>void}){
 const {language,dir,locale,tr}=useTrainTranslation(),t=copy[language];
 const today = todayIso();
 const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "long" });
 const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
 const [rows,setRows]=useState<ScheduledRow[]|null>(null);const [error,setError]=useState("");const [selected,setSelected]=useState<string|null>(null);const [date,setDate]=useState("");const [confirmed,setConfirmed]=useState(false);const [busy,setBusy]=useState(false);
 useEffect(()=>{let alive=true;if(!supabase)return;void supabase.from("user_workout_sessions").select("id,program_phase_id,plan_day_id,scheduled_date,status").eq("user_workout_plan_id",plan.id).eq("user_id",plan.user_id).then(({data,error})=>{if(alive)setRows(error?null:data as ScheduledRow[]);});return()=>{alive=false;};},[plan.id,plan.user_id,plan.updated_at]);
 async function transition(p:WorkoutProgramPhase,action:"approve"|"postpone"){if(busy||!confirmed)return;setBusy(true);setError("");try{await mutateWorkoutProgram({operation:"transition",plan_id:plan.id,phase_id:p.id,action,start_date:date,expected_updated_at:plan.updated_at,confirm:true});const fresh=await getWorkoutPlanById(plan.user_id,plan.id);if(!fresh)throw Error(t.loadError);onUpdated(fresh);setSelected(null);setConfirmed(false);}catch(e){setError(e instanceof Error?e.message:t.error);}finally{setBusy(false);}}
 return <section className="space-y-4" dir={dir}><h2 className="text-xl font-semibold">{t.phases}</h2>{plan.program_phases?.map(p=>{
 const days = plan.days.filter(day => day.program_phase_id === p.id)
  .sort((left, right) => (left.phase_day_number ?? left.day_number) - (right.phase_day_number ?? right.day_number));
 const schedule = rows?.filter(row => row.program_phase_id === p.id);
 const historical = schedule?.some(row => row.status !== "scheduled");
 const canEdit = !plan.archived_at && Boolean(schedule) && !historical;
 const isCurrentPhase = p.state === "approved" && (
  (p.start_date <= today && today < addDays(p.start_date, p.duration_weeks * 7))
  || (p.phase_number === 1 && today < p.start_date)
 );
 return <Card key={p.id}><CardContent className="space-y-3 p-4"><div className="flex flex-wrap justify-between gap-2"><h3 className="text-lg font-semibold">{p.phase_number}. {p.name}</h3><span className="text-sm text-muted-foreground">{p.state==="approved"?t.approved:t.pending}</span></div><p className="text-sm">{t.weeks}: {p.start_week}–{p.start_week+p.duration_weeks-1} · {p.start_date} · {p.min_session_duration_minutes??"—"}–{p.max_session_duration_minutes??"—"} {language==="ar"?"د":"min"} · RIR {p.target_rir??"—"}</p><p className="text-sm">{t.sessions}: {p.duration_weeks*days.length} · {schedule? t.scheduled+": "+schedule.length+" · "+t.completed+": "+schedule.filter(r=>r.status==="completed").length+" · "+t.skipped+": "+schedule.filter(r=>r.status==="skipped").length:t.loadError}</p>
 {days.map(day => {
  const started = schedule?.find(row => row.plan_day_id === day.id && row.status === "started");
  const next = plan.is_active && isCurrentPhase
   ? schedule?.filter(row => row.plan_day_id === day.id && row.status === "scheduled" && row.scheduled_date >= today)
    .sort((left, right) => left.scheduled_date.localeCompare(right.scheduled_date))[0]
   : undefined;
  const occurrence = started ?? next;
  return (
   <details key={day.id} className="rounded-xl border">
    <summary className="min-h-12 cursor-pointer content-center break-words px-3 py-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
     {day.day_name}
     <span className="ms-2 text-sm font-normal text-muted-foreground">{day.weekday ? weekdayFormat.format(new Date(2024, 0, 7 + WORKOUT_WEEKDAYS.indexOf(day.weekday))) : tr("unscheduled")} · {tr("exercises", { count: day.exercises.length })}</span>
    </summary>
    <div className="space-y-3 border-t p-3">
     {day.notes ? <p className="text-sm text-muted-foreground">{day.notes}</p> : null}
     <ul className="divide-y">
      {day.exercises.map(exercise => (
       <li key={exercise.id} className="flex flex-wrap justify-between gap-1 py-2 text-sm">
        <span>{exercise.exercise_name}</span>
        <span className="text-muted-foreground">{blocks[language][PROGRAM_BLOCKS.indexOf((exercise.activity_kind === "strength" ? "exercises" : exercise.activity_kind ?? "exercises") as ProgramBlock)]} · {exercise.sets} × {exercise.duration_seconds != null ? `${exercise.duration_seconds}s` : exercise.reps} · {exercise.rest_seconds}s{exercise.target_rir != null ? ` · RIR ${exercise.target_rir}` : ""}</span>
       </li>
      ))}
     </ul>
     {occurrence && !plan.archived_at && day.exercises.length ? (
      <div className="flex flex-wrap items-center gap-2">
       <Button asChild><Link href={`/workouts/session/day/${day.id}?scheduledSession=${occurrence.id}`}>{started ? tr("resumeWorkout") : tr("startDay")}</Link></Button>
       <span className="text-sm text-muted-foreground">{t.scheduled} · {dateFormat.format(new Date(`${occurrence.scheduled_date}T12:00:00`))}</span>
      </div>
     ) : null}
     {canEdit ? <Button variant="outline" asChild><Link href={`/my-workout/plans/${plan.id}/edit?phase=${p.id}&day=${day.id}`}>{tr("editDay")}</Link></Button> : null}
    </div>
   </details>
  );
 })}
 {!days.length ? <p className="text-sm text-muted-foreground">{tr("noPlanDays")}</p> : null}
 {historical && !plan.archived_at ? <p className="text-sm text-muted-foreground">{t.history}</p> : null}
 {!plan.archived_at&&schedule&&!historical&&<div className="flex flex-wrap gap-2"><Button variant="outline" asChild><Link href={`/my-workout/plans/${plan.id}/edit?phase=${p.id}`}>{t.edit}</Link></Button>{p.phase_number>1&&<Button variant="outline" onClick={()=>{setSelected(p.id);setDate(p.start_date);setConfirmed(false);}}>{t.approve} / {t.postpone}</Button>}</div>}
 {selected===p.id&&<div className="space-y-2 border-t pt-3"><label className="text-sm">{t.nextDate}<Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{t.confirm}</label><div className="flex gap-2"><Button disabled={!confirmed||busy} onClick={()=>void transition(p,"approve")}>{t.approve}</Button><Button disabled={!confirmed||busy} variant="outline" onClick={()=>void transition(p,"postpone")}>{t.postpone}</Button></div></div>}
 </CardContent></Card>;
 })}{error&&<p role="alert" className="text-destructive">{error}</p>}</section>;
}
export function WorkoutProgramModeSwitch({mode,onChange}:{mode:boolean;onChange:(value:boolean)=>void}){const {language}=useTrainTranslation();const t=copy[language];return <div className="flex flex-wrap gap-2"><Button variant={!mode?"default":"outline"} onClick={()=>onChange(false)}>{t.weekly}</Button><Button variant={mode?"default":"outline"} onClick={()=>onChange(true)}>{t.phases}</Button></div>;}
